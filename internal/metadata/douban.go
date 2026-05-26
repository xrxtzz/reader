package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Douban struct {
	client    *http.Client
	baseURL   string
	rateLimit time.Duration
	mu        sync.Mutex
	lastReq   time.Time
}

func NewDouban(rateLimit time.Duration) *Douban {
	if rateLimit <= 0 {
		rateLimit = 2 * time.Second
	}
	return &Douban{
		client: &http.Client{
			Timeout: 15 * time.Second,
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				if len(via) >= 3 {
					return fmt.Errorf("too many redirects")
				}
				return nil
			},
		},
		baseURL:   "https://book.douban.com",
		rateLimit: rateLimit,
	}
}

func (d *Douban) Name() string { return "douban" }

func (d *Douban) FetchByISBN(ctx context.Context, isbn string) (*BookMetadata, error) {
	if strings.TrimSpace(isbn) == "" {
		return nil, nil
	}

	u := fmt.Sprintf("%s/isbn/%s/", strings.TrimRight(d.baseURL, "/"), url.PathEscape(strings.TrimSpace(isbn)))
	html, err := d.fetchHTML(ctx, u)
	if err != nil {
		return nil, err
	}
	return d.parseHTML(html, isbn), nil
}

func (d *Douban) SearchByTitle(ctx context.Context, title string) (*BookMetadata, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		return nil, nil
	}

	if collection, ok := parseDoubanCollectionTitle(title); ok {
		meta, err := d.searchCollectionByTitle(ctx, collection)
		if err != nil || meta != nil {
			return meta, err
		}
	}

	for _, query := range doubanSearchQueries(title) {
		searchURL := fmt.Sprintf("%s/subject_search?search_text=%s&cat=1001", strings.TrimRight(d.baseURL, "/"), url.QueryEscape(query))
		body, err := d.fetchHTML(ctx, searchURL)
		if err != nil {
			return nil, err
		}

		subjectURL := d.bestSubjectURL(body, query)
		if subjectURL == "" {
			continue
		}

		body, err = d.fetchHTML(ctx, subjectURL)
		if err != nil {
			return nil, err
		}
		meta := d.parseHTML(body, "")
		if meta != nil {
			return meta, nil
		}
	}
	return nil, nil
}

func (d *Douban) searchCollectionByTitle(ctx context.Context, collection doubanCollectionQuery) (*BookMetadata, error) {
	searchURL := fmt.Sprintf("%s/subject_search?search_text=%s&cat=1001", strings.TrimRight(d.baseURL, "/"), url.QueryEscape(collection.BaseTitle))
	body, err := d.fetchHTML(ctx, searchURL)
	if err != nil {
		return nil, err
	}

	items := d.collectionSubjectURLs(body, collection)
	if len(items) == 0 {
		return nil, nil
	}

	metas := make([]*BookMetadata, 0, len(items))
	for _, item := range items {
		body, err := d.fetchHTML(ctx, item.URL)
		if err != nil {
			return nil, err
		}
		meta := d.parseHTML(body, "")
		if meta != nil {
			metas = append(metas, meta)
		}
	}
	if len(metas) == 0 {
		return nil, nil
	}
	return aggregateDoubanCollectionMetadata(collection, metas), nil
}

func (d *Douban) fetchHTML(ctx context.Context, u string) (string, error) {
	d.throttle()
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.7")

	resp, err := d.client.Do(req)
	if err != nil {
		return "", NewProviderError(d.Name(), ErrorCodeProviderUnavailable, "豆瓣连接失败", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return "", nil
	}
	if resp.StatusCode != 200 {
		code := ErrorCodeProviderUnavailable
		message := fmt.Sprintf("豆瓣返回 HTTP %d", resp.StatusCode)
		if resp.StatusCode == http.StatusTooManyRequests {
			code = ErrorCodeProviderRateLimited
			message = "豆瓣请求过快或被限流"
		} else if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusTeapot {
			code = ErrorCodeProviderBlocked
			message = "豆瓣拒绝了本次请求"
		}
		return "", NewProviderError(d.Name(), code, message, fmt.Errorf("status %d", resp.StatusCode))
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", NewProviderError(d.Name(), ErrorCodeProviderUnavailable, "读取豆瓣响应失败", err)
	}
	return string(body), nil
}

var (
	doubanTitleRe       = regexp.MustCompile(`<span[^>]*property=["']v:itemreviewed["'][^>]*>\s*([\s\S]*?)\s*</span>`)
	doubanDescRe        = regexp.MustCompile(`<div class="intro">\s*<p>([\s\S]*?)</p>`)
	doubanMetaDescRe    = regexp.MustCompile(`<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']`)
	doubanCoverRe       = regexp.MustCompile(`<img[^>]*src="(https://img\d+\.doubanio\.com/view/subject/[^"]+)"`)
	doubanMetaCoverRe   = regexp.MustCompile(`<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']`)
	doubanSubjectRe     = regexp.MustCompile(`https?://book\.douban\.com/subject/\d+/?|/subject/\d+/?`)
	doubanSubjectIDRe   = regexp.MustCompile(`/subject/(\d+)/?`)
	doubanSearchDataRe  = regexp.MustCompile(`window\.__DATA__\s*=\s*(\{[\s\S]*?\});`)
	doubanJSONLDRe      = regexp.MustCompile(`<script[^>]+type=["']application/ld\+json["'][^>]*>([\s\S]*?)</script>`)
	doubanRatingRe      = regexp.MustCompile(`<strong[^>]*property=["']v:average["'][^>]*>\s*([0-9.]+)\s*</strong>`)
	doubanVotesRe       = regexp.MustCompile(`<span[^>]*property=["']v:votes["'][^>]*>\s*(\d+)\s*</span>`)
	doubanVolumeRangeRe = regexp.MustCompile(`(?i)(\d+)\s*[-~－至]\s*(\d+)`)
	doubanVolumeRe      = regexp.MustCompile(`\d+`)
)

func (d *Douban) parseHTML(html, isbn string) *BookMetadata {
	meta := &BookMetadata{ISBN: isbn}
	d.applyJSONLD(html, meta)

	if m := doubanTitleRe.FindStringSubmatch(html); len(m) > 1 {
		meta.Title = cleanDoubanText(m[1])
	}
	if value := doubanInfoValue(html, "作者"); value != "" {
		meta.Author = value
	}
	if value := doubanInfoValue(html, "出版社"); value != "" {
		meta.Publisher = value
	}
	if value := doubanInfoValue(html, "出版年"); value != "" {
		meta.PublishDate = value
	}
	if value := doubanInfoValue(html, "页数"); value != "" {
		fmt.Sscanf(value, "%d", &meta.PageCount)
	}
	if value := doubanInfoValue(html, "ISBN"); value != "" && meta.ISBN == "" {
		meta.ISBN = value
	}
	if m := doubanDescRe.FindStringSubmatch(html); len(m) > 1 {
		meta.Description = cleanDoubanText(m[1])
	} else if m := doubanMetaDescRe.FindStringSubmatch(html); len(m) > 1 {
		meta.Description = cleanDoubanText(m[1])
	}
	if m := doubanCoverRe.FindStringSubmatch(html); len(m) > 1 {
		meta.CoverURL = m[1]
	} else if m := doubanMetaCoverRe.FindStringSubmatch(html); len(m) > 1 {
		meta.CoverURL = m[1]
	}
	if m := doubanRatingRe.FindStringSubmatch(html); len(m) > 1 {
		meta.RatingAverage, _ = strconv.ParseFloat(m[1], 64)
	}
	if m := doubanVotesRe.FindStringSubmatch(html); len(m) > 1 {
		meta.RatingCount, _ = strconv.Atoi(m[1])
	}
	if m := doubanSubjectIDRe.FindStringSubmatch(html); len(m) > 1 {
		meta.ExternalID = m[1]
	}
	meta.Language = "zh"

	if meta.Title == "" {
		return nil
	}
	return meta
}

func (d *Douban) bestSubjectURL(body, query string) string {
	if url := d.subjectURLFromSearchData(body, query); url != "" {
		return url
	}
	match := doubanSubjectRe.FindString(body)
	if match == "" {
		return ""
	}
	return d.absoluteSubjectURL(match)
}

type doubanSearchData struct {
	Items []doubanSearchItem `json:"items"`
}

type doubanSearchItem struct {
	Title   string `json:"title"`
	URL     string `json:"url"`
	TplName string `json:"tpl_name"`
}

type doubanCollectionQuery struct {
	BaseTitle string
	Start     int
	End       int
}

type doubanCollectionSubject struct {
	Volume int
	URL    string
}

func (d *Douban) subjectURLFromSearchData(body, query string) string {
	m := doubanSearchDataRe.FindStringSubmatch(body)
	if len(m) < 2 {
		return ""
	}
	var data doubanSearchData
	if err := json.Unmarshal([]byte(m[1]), &data); err != nil {
		return ""
	}

	bestURL := ""
	bestScore := -1
	normalizedQuery := normalizeDoubanSearchText(query)
	for _, item := range data.Items {
		if item.TplName != "search_subject" || item.URL == "" {
			continue
		}
		if !doubanSubjectRe.MatchString(item.URL) {
			continue
		}
		score := doubanSearchScore(normalizedQuery, item.Title)
		if score > bestScore {
			bestScore = score
			bestURL = item.URL
		}
	}
	if bestURL == "" {
		return ""
	}
	return d.absoluteSubjectURL(bestURL)
}

func (d *Douban) collectionSubjectURLs(body string, collection doubanCollectionQuery) []doubanCollectionSubject {
	m := doubanSearchDataRe.FindStringSubmatch(body)
	if len(m) < 2 {
		return nil
	}
	var data doubanSearchData
	if err := json.Unmarshal([]byte(m[1]), &data); err != nil {
		return nil
	}

	byVolume := make(map[int]string)
	subjectIndex := 0
	for _, item := range data.Items {
		if item.TplName != "search_subject" || item.URL == "" || !doubanSubjectRe.MatchString(item.URL) {
			continue
		}
		volume, ok := doubanVolumeNumber(collection.BaseTitle, item.Title, subjectIndex)
		subjectIndex++
		if !ok || volume < collection.Start || volume > collection.End {
			continue
		}
		if _, exists := byVolume[volume]; !exists {
			byVolume[volume] = d.absoluteSubjectURL(item.URL)
		}
	}

	out := make([]doubanCollectionSubject, 0, len(byVolume))
	for volume, url := range byVolume {
		out = append(out, doubanCollectionSubject{Volume: volume, URL: url})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Volume < out[j].Volume })
	return out
}

func (d *Douban) absoluteSubjectURL(match string) string {
	if strings.HasPrefix(match, "http://") || strings.HasPrefix(match, "https://") {
		return match
	}
	return strings.TrimRight(d.baseURL, "/") + match
}

func doubanSearchScore(query, title string) int {
	normalizedTitle := normalizeDoubanSearchText(title)
	switch {
	case normalizedTitle == query:
		return 100
	case strings.Contains(normalizedTitle, query):
		return 80 + min(len(query), 19)
	case strings.Contains(query, normalizedTitle):
		return 60 + min(len(normalizedTitle), 19)
	default:
		score := 0
		for _, part := range strings.Fields(query) {
			if part != "" && strings.Contains(normalizedTitle, part) {
				score += len(part)
			}
		}
		return score
	}
}

func doubanSearchQueries(title string) []string {
	candidates := []string{cleanDoubanText(title)}
	if prefix := titleBeforeBracket(title); prefix != "" {
		candidates = append(candidates, prefix)
	}
	candidates = append(candidates, stripDoubanBracketText(title))
	candidates = append(candidates, stripDoubanVolumeRange(stripDoubanBracketText(title)))
	for _, candidate := range append([]string(nil), candidates...) {
		for _, sep := range []string{" - ", " — ", " | ", "｜"} {
			if idx := strings.Index(candidate, sep); idx > 0 {
				candidates = append(candidates, candidate[:idx])
			}
		}
	}

	out := make([]string, 0, len(candidates))
	seen := make(map[string]struct{}, len(candidates))
	for _, candidate := range candidates {
		candidate = cleanDoubanText(candidate)
		candidate = strings.Trim(candidate, "-_ .")
		if candidate == "" {
			continue
		}
		if _, ok := seen[candidate]; ok {
			continue
		}
		seen[candidate] = struct{}{}
		out = append(out, candidate)
	}
	return out
}

func parseDoubanCollectionTitle(title string) (doubanCollectionQuery, bool) {
	m := doubanVolumeRangeRe.FindStringSubmatch(title)
	if len(m) < 3 {
		return doubanCollectionQuery{}, false
	}
	start, _ := strconv.Atoi(m[1])
	end, _ := strconv.Atoi(m[2])
	if start <= 0 || end < start || end-start > 30 {
		return doubanCollectionQuery{}, false
	}

	base := titleBeforeBracket(title)
	if base == "" {
		base = stripDoubanBracketText(title)
	}
	base = stripDoubanVolumeRange(base)
	for _, sep := range []string{" - ", " — ", " | ", "｜"} {
		if idx := strings.Index(base, sep); idx > 0 {
			base = base[:idx]
		}
	}
	base = strings.Trim(cleanDoubanText(base), "-_ .")
	if base == "" {
		return doubanCollectionQuery{}, false
	}
	return doubanCollectionQuery{BaseTitle: base, Start: start, End: end}, true
}

func doubanVolumeNumber(baseTitle, subjectTitle string, resultIndex int) (int, bool) {
	normalizedBase := normalizeDoubanSearchText(baseTitle)
	normalizedSubject := normalizeDoubanSearchText(subjectTitle)
	if normalizedBase == "" || !strings.HasPrefix(normalizedSubject, normalizedBase) {
		return 0, false
	}
	rest := strings.TrimPrefix(normalizedSubject, normalizedBase)
	match := doubanVolumeRe.FindString(rest)
	if match != "" && strings.HasPrefix(rest, match) {
		value, _ := strconv.Atoi(match)
		if value > 0 && value < 100 {
			return value, true
		}
	}
	if resultIndex == 0 {
		return 1, true
	}
	return 0, false
}

func aggregateDoubanCollectionMetadata(collection doubanCollectionQuery, metas []*BookMetadata) *BookMetadata {
	out := &BookMetadata{
		Title:    fmt.Sprintf("%s %d-%d", collection.BaseTitle, collection.Start, collection.End),
		Source:   "douban",
		Language: "zh",
	}
	titles := make([]string, 0, len(metas))
	externalIDs := make([]string, 0, len(metas))
	publishDates := make([]string, 0, len(metas))
	weightedRating := 0.0
	for _, meta := range metas {
		if meta == nil {
			continue
		}
		if out.Author == "" {
			out.Author = meta.Author
		}
		if out.Publisher == "" {
			out.Publisher = meta.Publisher
		}
		if out.ISBN == "" {
			out.ISBN = meta.ISBN
		}
		if out.CoverURL == "" {
			out.CoverURL = meta.CoverURL
		}
		out.PageCount += meta.PageCount
		if meta.Title != "" {
			titles = append(titles, meta.Title)
		}
		if meta.ExternalID != "" {
			externalIDs = append(externalIDs, meta.ExternalID)
		}
		if meta.PublishDate != "" {
			publishDates = append(publishDates, meta.PublishDate)
		}
		if meta.RatingAverage > 0 && meta.RatingCount > 0 {
			weightedRating += meta.RatingAverage * float64(meta.RatingCount)
			out.RatingCount += meta.RatingCount
		}
	}
	if len(titles) > 0 {
		out.Description = "合集匹配豆瓣条目：" + strings.Join(titles, "；")
	}
	if len(externalIDs) > 0 {
		out.ExternalID = strings.Join(externalIDs, ",")
	}
	if len(publishDates) > 0 {
		out.PublishDate = publishDates[0]
		if publishDates[len(publishDates)-1] != out.PublishDate {
			out.PublishDate += " - " + publishDates[len(publishDates)-1]
		}
	}
	if out.RatingCount > 0 {
		out.RatingAverage = weightedRating / float64(out.RatingCount)
	}
	return out
}

func titleBeforeBracket(value string) string {
	index := -1
	for _, token := range []string{"（", "("} {
		if idx := strings.Index(value, token); idx >= 0 && (index == -1 || idx < index) {
			index = idx
		}
	}
	if index <= 0 {
		return ""
	}
	return value[:index]
}

func stripDoubanBracketText(value string) string {
	value = regexp.MustCompile(`（[^）]*）`).ReplaceAllString(value, "")
	value = regexp.MustCompile(`\([^)]*\)`).ReplaceAllString(value, "")
	return value
}

func stripDoubanVolumeRange(value string) string {
	value = regexp.MustCompile(`(?i)\b\d+\s*[-~－至]\s*\d+\b`).ReplaceAllString(value, "")
	return value
}

func normalizeDoubanSearchText(value string) string {
	value = cleanDoubanText(value)
	value = strings.ToLower(value)
	value = regexp.MustCompile(`[\s\p{P}\p{S}]+`).ReplaceAllString(value, "")
	return value
}

func doubanInfoValue(body, label string) string {
	pattern := fmt.Sprintf(`<span[^>]*class=["']pl["'][^>]*>\s*%s\s*:?\s*</span>\s*:?\s*([\s\S]*?)(?:<br\s*/?>|</div>)`, regexp.QuoteMeta(label))
	re := regexp.MustCompile(pattern)
	if m := re.FindStringSubmatch(body); len(m) > 1 {
		return cleanDoubanText(m[1])
	}
	return ""
}

func (d *Douban) applyJSONLD(body string, meta *BookMetadata) {
	m := doubanJSONLDRe.FindStringSubmatch(body)
	if len(m) < 2 {
		return
	}
	var payload struct {
		Name   string `json:"name"`
		ISBN   string `json:"isbn"`
		Author []struct {
			Name string `json:"name"`
		} `json:"author"`
	}
	if err := json.Unmarshal([]byte(cleanDoubanText(m[1])), &payload); err != nil {
		return
	}
	if payload.Name != "" {
		meta.Title = payload.Name
	}
	if payload.ISBN != "" && meta.ISBN == "" {
		meta.ISBN = payload.ISBN
	}
	if len(payload.Author) > 0 && payload.Author[0].Name != "" {
		meta.Author = payload.Author[0].Name
	}
}

func cleanDoubanText(value string) string {
	value = regexp.MustCompile(`<[^>]+>`).ReplaceAllString(value, "")
	value = html.UnescapeString(value)
	value = strings.ReplaceAll(value, "\u00a0", " ")
	return strings.Join(strings.Fields(value), " ")
}

func (d *Douban) throttle() {
	d.mu.Lock()
	defer d.mu.Unlock()
	elapsed := time.Since(d.lastReq)
	if elapsed < d.rateLimit {
		time.Sleep(d.rateLimit - elapsed)
	}
	d.lastReq = time.Now()
}
