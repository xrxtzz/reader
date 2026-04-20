package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type CrossRef struct {
	client *http.Client
}

func NewCrossRef() *CrossRef {
	return &CrossRef{
		client: &http.Client{Timeout: 15 * time.Second},
	}
}

func (c *CrossRef) Name() string { return "crossref" }

func (c *CrossRef) FetchByDOI(ctx context.Context, doi string) (*PaperMetadata, error) {
	u := fmt.Sprintf("https://api.crossref.org/works/%s", url.PathEscape(doi))
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "XReader/1.0 (mailto:dev@example.com)")

	resp, err := c.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("crossref: status %d", resp.StatusCode)
	}

	var result struct {
		Message struct {
			Title          []string `json:"title"`
			Abstract       string   `json:"abstract"`
			DOI            string   `json:"DOI"`
			ContainerTitle []string `json:"container-title"`
			Author         []struct {
				Given       string `json:"given"`
				Family      string `json:"family"`
				Affiliation []struct {
					Name string `json:"name"`
				} `json:"affiliation"`
			} `json:"author"`
			Published struct {
				DateParts [][]int `json:"date-parts"`
			} `json:"published"`
		} `json:"message"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}

	msg := result.Message
	meta := &PaperMetadata{
		DOI:      msg.DOI,
		Abstract: stripHTMLTags(msg.Abstract),
	}

	if len(msg.Title) > 0 {
		meta.Title = msg.Title[0]
	}
	if len(msg.ContainerTitle) > 0 {
		meta.Venue = msg.ContainerTitle[0]
	}
	if len(msg.Published.DateParts) > 0 && len(msg.Published.DateParts[0]) > 0 {
		meta.Year = msg.Published.DateParts[0][0]
	}

	for _, a := range msg.Author {
		author := PaperAuthorMeta{
			Name: strings.TrimSpace(a.Given + " " + a.Family),
		}
		if len(a.Affiliation) > 0 {
			author.Affiliation = a.Affiliation[0].Name
		}
		meta.Authors = append(meta.Authors, author)
	}

	return meta, nil
}

func (c *CrossRef) SearchByTitle(ctx context.Context, title string) (*PaperMetadata, error) {
	u := fmt.Sprintf("https://api.crossref.org/works?query.title=%s&rows=1&select=DOI,title,author,container-title,published,abstract", url.QueryEscape(title))
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "XReader/1.0 (mailto:dev@example.com)")

	resp, err := c.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("crossref search: status %d", resp.StatusCode)
	}

	var result struct {
		Message struct {
			Items []struct {
				Title          []string `json:"title"`
				Abstract       string   `json:"abstract"`
				DOI            string   `json:"DOI"`
				ContainerTitle []string `json:"container-title"`
				Author         []struct {
					Given       string `json:"given"`
					Family      string `json:"family"`
					Affiliation []struct {
						Name string `json:"name"`
					} `json:"affiliation"`
				} `json:"author"`
				Published struct {
					DateParts [][]int `json:"date-parts"`
				} `json:"published"`
			} `json:"items"`
		} `json:"message"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	if len(result.Message.Items) == 0 {
		return nil, nil
	}

	item := result.Message.Items[0]
	meta := &PaperMetadata{
		DOI:      item.DOI,
		Abstract: stripHTMLTags(item.Abstract),
	}
	if len(item.Title) > 0 {
		meta.Title = item.Title[0]
	}
	if len(item.ContainerTitle) > 0 {
		meta.Venue = item.ContainerTitle[0]
	}
	if len(item.Published.DateParts) > 0 && len(item.Published.DateParts[0]) > 0 {
		meta.Year = item.Published.DateParts[0][0]
	}
	for _, a := range item.Author {
		meta.Authors = append(meta.Authors, PaperAuthorMeta{
			Name: strings.TrimSpace(a.Given + " " + a.Family),
		})
	}

	return meta, nil
}

func stripHTMLTags(s string) string {
	// Simple HTML tag remover
	result := strings.Builder{}
	inTag := false
	for _, r := range s {
		if r == '<' {
			inTag = true
			continue
		}
		if r == '>' {
			inTag = false
			continue
		}
		if !inTag {
			result.WriteRune(r)
		}
	}
	return strings.TrimSpace(result.String())
}
