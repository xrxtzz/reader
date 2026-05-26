package metadata

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
)

func TestDoubanSearchByTitleFollowsFirstSubjectResult(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/subject_search":
			if r.URL.Query().Get("search_text") != "活着" || r.URL.Query().Get("cat") != "1001" {
				t.Fatalf("unexpected search query: %s", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(`<script>window.__DATA__ = {"items":[{"tpl_name":"search_subject","title":"活着","url":"/subject/4913064/"}]};</script>`))
		case "/subject/4913064/":
			_, _ = w.Write([]byte(`
				<link rel="canonical" href="https://book.douban.com/subject/4913064/">
				<span property="v:itemreviewed"> 活着 </span>
				<span class="pl"> 作者</span>: <a>余华</a><br/>
				<span class="pl">出版社:</span> <a>作家出版社</a><br/>
				<div class="intro"><p>一本关于生命的小说。</p></div>
				<img src="https://img1.doubanio.com/view/subject/l/public/s29053580.jpg">
				<span class="pl">出版年:</span> 2012-8<br/>
				<span class="pl">页数:</span> 191<br/>
				<strong property="v:average">9.4</strong>
				<span property="v:votes">500000</span>
			`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	douban := &Douban{
		client:  server.Client(),
		baseURL: server.URL,
	}

	meta, err := douban.SearchByTitle(context.Background(), "活着")
	if err != nil {
		t.Fatalf("SearchByTitle: %v", err)
	}
	if meta == nil {
		t.Fatal("expected metadata result")
	}
	if meta.Title != "活着" || meta.Author != "余华" || meta.Publisher != "作家出版社" || meta.PageCount != 191 || meta.Source != "" {
		t.Fatalf("unexpected metadata: %+v", meta)
	}
	if meta.CoverURL == "" || meta.PublishDate != "2012-8" || meta.Language != "zh" {
		t.Fatalf("unexpected metadata details: %+v", meta)
	}
	if meta.ExternalID != "4913064" || meta.RatingAverage != 9.4 || meta.RatingCount != 500000 {
		t.Fatalf("unexpected rating metadata: %+v", meta)
	}
}

func TestDoubanSearchByTitleFallsBackFromNoisyFilename(t *testing.T) {
	searches := make([]string, 0, 3)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/subject_search":
			query := r.URL.Query().Get("search_text")
			searches = append(searches, query)
			if query != "碟形世界" {
				_, _ = w.Write([]byte(`window.__DATA__ = {"items":[]};`))
				return
			}
			_, _ = w.Write([]byte(`window.__DATA__ = {"items":[{"tpl_name":"search_subject","title":"碟形世界：猫和少年魔笛手","url":"/subject/27059884/"}]};`))
		case "/subject/27059884/":
			_, _ = w.Write([]byte(`
				<script type="application/ld+json">{
					"@type":"Book",
					"name":"碟形世界：猫和少年魔笛手",
					"isbn":"9787549621132",
					"author":[{"name":"[英] 特里·普拉切特"}]
				}</script>
				<meta property="og:description" content="在碟形世界里，谁都知道魔笛手的故事。">
				<meta property="og:image" content="https://img1.doubanio.com/view/subject/l/public/s29530748.jpg">
				<span class="pl">出版社:</span> <a>文汇出版社</a><br/>
				<span class="pl">出版年:</span> 2017-6-30<br/>
				<span class="pl">页数:</span> 264<br/>
			`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	douban := &Douban{
		client:  server.Client(),
		baseURL: server.URL,
	}

	meta, err := douban.SearchByTitle(context.Background(), "碟形世界（读客熊猫君出品 - 特里·普拉切特 (Terry Pratchett)")
	if err != nil {
		t.Fatalf("SearchByTitle: %v", err)
	}
	if meta == nil {
		t.Fatal("expected metadata result")
	}
	if meta.Title != "碟形世界：猫和少年魔笛手" || meta.ISBN != "9787549621132" || meta.Author != "[英] 特里·普拉切特" {
		t.Fatalf("unexpected metadata: %+v", meta)
	}
	if meta.Publisher != "文汇出版社" || meta.PublishDate != "2017-6-30" || meta.PageCount != 264 || meta.CoverURL == "" {
		t.Fatalf("unexpected metadata details: %+v", meta)
	}
	if len(searches) < 2 || searches[len(searches)-1] != "碟形世界" {
		t.Fatalf("expected noisy title fallback to simplified query, got %#v", searches)
	}
}

func TestDoubanSearchByTitleAggregatesCollectionVolumes(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/subject_search":
			if r.URL.Query().Get("search_text") != "碟形世界" {
				t.Fatalf("unexpected search query: %s", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(`window.__DATA__ = {"items":[
				{"tpl_name":"search_simple","title":"[丛书] 碟形世界","url":"https://book.douban.com/series/16559"},
				{"tpl_name":"search_subject","title":"碟形世界：猫和少年魔笛手","url":"/subject/27059884/"},
				{"tpl_name":"search_subject","title":"碟形世界2：实习女巫和小小自由人","url":"/subject/27059885/"},
				{"tpl_name":"search_subject","title":"碟形世界·零魔法巫师3：废柴巫师","url":"/subject/30396704/"},
				{"tpl_name":"search_subject","title":"第五元象 : 碟形世界特警队 3","url":"/subject/25809996/"},
				{"tpl_name":"search_subject","title":"碟形世界3：实习女巫和空帽子","url":"/subject/27073911/"},
				{"tpl_name":"search_subject","title":"碟形世界7：卫兵！卫兵！","url":"/subject/27000007/"}
			]};`))
		case "/subject/27059884/":
			_, _ = w.Write([]byte(doubanSubjectFixture("27059884", "碟形世界：猫和少年魔笛手", "2017-6", 264, "8.6", "1000")))
		case "/subject/27059885/":
			_, _ = w.Write([]byte(doubanSubjectFixture("27059885", "碟形世界2：实习女巫和小小自由人", "2017-7", 300, "8.8", "2000")))
		case "/subject/27073911/":
			_, _ = w.Write([]byte(doubanSubjectFixture("27073911", "碟形世界3：实习女巫和空帽子", "2017-8", 320, "9.0", "3000")))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	douban := &Douban{
		client:  server.Client(),
		baseURL: server.URL,
	}

	meta, err := douban.SearchByTitle(context.Background(), "碟形世界(1-3)（读客熊猫君出品 - 特里·普拉切特）")
	if err != nil {
		t.Fatalf("SearchByTitle: %v", err)
	}
	if meta == nil {
		t.Fatal("expected metadata result")
	}
	if meta.Title != "碟形世界 1-3" || meta.PageCount != 884 || meta.ExternalID != "27059884,27059885,27073911" {
		t.Fatalf("unexpected collection metadata: %+v", meta)
	}
	if meta.RatingCount != 6000 || meta.RatingAverage < 8.86 || meta.RatingAverage > 8.87 {
		t.Fatalf("unexpected collection rating: average=%v count=%d", meta.RatingAverage, meta.RatingCount)
	}
	if meta.PublishDate != "2017-6 - 2017-8" || meta.Author != "[英] 特里·普拉切特" || meta.CoverURL == "" {
		t.Fatalf("unexpected collection details: %+v", meta)
	}
}

func doubanSubjectFixture(id, title, publishDate string, pages int, rating, votes string) string {
	return `
		<link rel="canonical" href="https://book.douban.com/subject/` + id + `/">
		<span property="v:itemreviewed">` + title + `</span>
		<span class="pl"> 作者</span>: <a>[英] 特里·普拉切特</a><br/>
		<span class="pl">出版社:</span> <a>文汇出版社</a><br/>
		<span class="pl">出版年:</span> ` + publishDate + `<br/>
		<span class="pl">页数:</span> ` + strconv.Itoa(pages) + `<br/>
		<img src="https://img1.doubanio.com/view/subject/l/public/s29530748.jpg">
		<strong property="v:average">` + rating + `</strong>
		<span property="v:votes">` + votes + `</span>
	`
}

func TestDoubanReturnsStructuredRateLimitError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "too many requests", http.StatusTooManyRequests)
	}))
	defer server.Close()

	douban := &Douban{
		client:  server.Client(),
		baseURL: server.URL,
	}

	_, err := douban.SearchByTitle(context.Background(), "活着")
	if err == nil {
		t.Fatal("expected error")
	}

	var providerErr *ProviderError
	if !errors.As(err, &providerErr) {
		t.Fatalf("expected ProviderError, got %T %[1]v", err)
	}
	if providerErr.Code() != ErrorCodeProviderRateLimited {
		t.Fatalf("error code = %q, want %q", providerErr.Code(), ErrorCodeProviderRateLimited)
	}
}
