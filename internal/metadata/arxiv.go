package metadata

import (
	"context"
	"encoding/xml"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type ArXiv struct {
	client *http.Client
}

func NewArXiv() *ArXiv {
	return &ArXiv{
		client: &http.Client{Timeout: 15 * time.Second},
	}
}

func (a *ArXiv) Name() string { return "arxiv" }

func (a *ArXiv) FetchByDOI(ctx context.Context, doi string) (*PaperMetadata, error) {
	// arXiv doesn't support DOI directly, skip
	return nil, nil
}

func (a *ArXiv) SearchByTitle(ctx context.Context, title string) (*PaperMetadata, error) {
	u := fmt.Sprintf("https://export.arxiv.org/api/query?search_query=ti:%s&start=0&max_results=1", url.QueryEscape(title))
	return a.fetch(ctx, u)
}

func (a *ArXiv) FetchByArxivID(ctx context.Context, arxivID string) (*PaperMetadata, error) {
	u := fmt.Sprintf("https://export.arxiv.org/api/query?id_list=%s", url.QueryEscape(arxivID))
	return a.fetch(ctx, u)
}

type arxivFeed struct {
	XMLName xml.Name     `xml:"feed"`
	Entries []arxivEntry `xml:"entry"`
}

type arxivEntry struct {
	Title     string `xml:"title"`
	Summary   string `xml:"summary"`
	Published string `xml:"published"`
	ID        string `xml:"id"`
	Authors   []struct {
		Name        string `xml:"name"`
		Affiliation string `xml:"affiliation"`
	} `xml:"author"`
	DOI      string `xml:"doi"`
	Category []struct {
		Term string `xml:"term,attr"`
	} `xml:"category"`
}

func (a *ArXiv) fetch(ctx context.Context, u string) (*PaperMetadata, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}

	resp, err := a.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("arxiv: status %d", resp.StatusCode)
	}

	var feed arxivFeed
	if err := xml.NewDecoder(resp.Body).Decode(&feed); err != nil {
		return nil, err
	}
	if len(feed.Entries) == 0 {
		return nil, nil
	}

	entry := feed.Entries[0]

	// Extract arXiv ID from URL
	arxivID := ""
	if strings.Contains(entry.ID, "arxiv.org/abs/") {
		parts := strings.Split(entry.ID, "/abs/")
		if len(parts) > 1 {
			arxivID = parts[1]
		}
	}

	// Extract year from published date
	year := 0
	if len(entry.Published) >= 4 {
		fmt.Sscanf(entry.Published[:4], "%d", &year)
	}

	meta := &PaperMetadata{
		Title:    strings.TrimSpace(strings.ReplaceAll(entry.Title, "\n", " ")),
		Abstract: strings.TrimSpace(strings.ReplaceAll(entry.Summary, "\n", " ")),
		ArxivID:  arxivID,
		DOI:      entry.DOI,
		Year:     year,
	}

	for _, a := range entry.Authors {
		meta.Authors = append(meta.Authors, PaperAuthorMeta{
			Name:        strings.TrimSpace(a.Name),
			Affiliation: a.Affiliation,
		})
	}

	return meta, nil
}
