package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"time"
)

type SemanticScholar struct {
	client *http.Client
}

func NewSemanticScholar() *SemanticScholar {
	return &SemanticScholar{
		client: &http.Client{Timeout: 15 * time.Second},
	}
}

func (s *SemanticScholar) Name() string { return "semantic_scholar" }

func (s *SemanticScholar) FetchByDOI(ctx context.Context, doi string) (*PaperMetadata, error) {
	u := fmt.Sprintf("https://api.semanticscholar.org/graph/v1/paper/%s?fields=title,abstract,year,venue,authors,externalIds", url.PathEscape(doi))
	return s.fetchPaper(ctx, u)
}

func (s *SemanticScholar) SearchByTitle(ctx context.Context, title string) (*PaperMetadata, error) {
	searchURL := fmt.Sprintf("https://api.semanticscholar.org/graph/v1/paper/search?query=%s&limit=1&fields=title,abstract,year,venue,authors,externalIds", url.QueryEscape(title))

	req, err := http.NewRequestWithContext(ctx, "GET", searchURL, nil)
	if err != nil {
		return nil, err
	}

	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("semantic scholar search: status %d", resp.StatusCode)
	}

	var searchResult struct {
		Data []s2Paper `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&searchResult); err != nil {
		return nil, err
	}
	if len(searchResult.Data) == 0 {
		return nil, nil
	}

	return s.toPaperMetadata(&searchResult.Data[0]), nil
}

type s2Paper struct {
	Title       string `json:"title"`
	Abstract    string `json:"abstract"`
	Year        int    `json:"year"`
	Venue       string `json:"venue"`
	ExternalIds struct {
		DOI   string `json:"DOI"`
		ArXiv string `json:"ArXiv"`
	} `json:"externalIds"`
	Authors []struct {
		Name string `json:"name"`
	} `json:"authors"`
}

func (s *SemanticScholar) fetchPaper(ctx context.Context, u string) (*PaperMetadata, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}

	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 404 {
		return nil, nil
	}
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("semantic scholar: status %d", resp.StatusCode)
	}

	var paper s2Paper
	if err := json.NewDecoder(resp.Body).Decode(&paper); err != nil {
		return nil, err
	}

	return s.toPaperMetadata(&paper), nil
}

func (s *SemanticScholar) toPaperMetadata(paper *s2Paper) *PaperMetadata {
	meta := &PaperMetadata{
		Title:    paper.Title,
		Abstract: paper.Abstract,
		Year:     paper.Year,
		Venue:    paper.Venue,
		DOI:      paper.ExternalIds.DOI,
		ArxivID:  paper.ExternalIds.ArXiv,
	}
	for _, a := range paper.Authors {
		meta.Authors = append(meta.Authors, PaperAuthorMeta{Name: a.Name})
	}
	return meta
}
