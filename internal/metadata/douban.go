package metadata

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

type Douban struct {
	client    *http.Client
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
		rateLimit: rateLimit,
	}
}

func (d *Douban) Name() string { return "douban" }

func (d *Douban) FetchByISBN(ctx context.Context, isbn string) (*BookMetadata, error) {
	d.throttle()

	u := fmt.Sprintf("https://book.douban.com/isbn/%s/", isbn)
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")

	resp, err := d.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("douban: status %d", resp.StatusCode)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	html := string(body)
	return d.parseHTML(html, isbn), nil
}

func (d *Douban) SearchByTitle(ctx context.Context, title string) (*BookMetadata, error) {
	return nil, nil
}

var (
	doubanTitleRe  = regexp.MustCompile(`<span property="v:itemreviewed">\s*(.*?)\s*</span>`)
	doubanAuthorRe = regexp.MustCompile(`<span>\s*作者</span>[\s\S]*?<a[^>]*>\s*(.*?)\s*</a>`)
	doubanPubRe    = regexp.MustCompile(`<span>\s*出版社</span>[\s\S]*?<a[^>]*>\s*(.*?)\s*</a>`)
	doubanDescRe   = regexp.MustCompile(`<div class="intro">\s*<p>([\s\S]*?)</p>`)
	doubanCoverRe  = regexp.MustCompile(`<img[^>]*src="(https://img\d+\.doubanio\.com/view/subject/[^"]+)"`)
	doubanDateRe   = regexp.MustCompile(`<span>\s*出版年</span>:\s*([^<\n]+)`)
	doubanPageRe   = regexp.MustCompile(`<span>\s*页数</span>:\s*(\d+)`)
)

func (d *Douban) parseHTML(html, isbn string) *BookMetadata {
	meta := &BookMetadata{ISBN: isbn}

	if m := doubanTitleRe.FindStringSubmatch(html); len(m) > 1 {
		meta.Title = strings.TrimSpace(m[1])
	}
	if m := doubanAuthorRe.FindStringSubmatch(html); len(m) > 1 {
		meta.Author = strings.TrimSpace(m[1])
	}
	if m := doubanPubRe.FindStringSubmatch(html); len(m) > 1 {
		meta.Publisher = strings.TrimSpace(m[1])
	}
	if m := doubanDescRe.FindStringSubmatch(html); len(m) > 1 {
		desc := strings.TrimSpace(m[1])
		desc = regexp.MustCompile(`<[^>]+>`).ReplaceAllString(desc, "")
		meta.Description = strings.TrimSpace(desc)
	}
	if m := doubanCoverRe.FindStringSubmatch(html); len(m) > 1 {
		meta.CoverURL = m[1]
	}
	if m := doubanDateRe.FindStringSubmatch(html); len(m) > 1 {
		meta.PublishDate = strings.TrimSpace(m[1])
	}
	if m := doubanPageRe.FindStringSubmatch(html); len(m) > 1 {
		fmt.Sscanf(m[1], "%d", &meta.PageCount)
	}
	meta.Language = "zh"

	if meta.Title == "" {
		return nil
	}
	return meta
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
