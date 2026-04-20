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

type GoogleBooks struct {
	client *http.Client
}

func NewGoogleBooks() *GoogleBooks {
	return &GoogleBooks{
		client: &http.Client{Timeout: 10 * time.Second},
	}
}

func (g *GoogleBooks) Name() string { return "google_books" }

func (g *GoogleBooks) FetchByISBN(ctx context.Context, isbn string) (*BookMetadata, error) {
	return g.search(ctx, "isbn:"+isbn)
}

func (g *GoogleBooks) SearchByTitle(ctx context.Context, title string) (*BookMetadata, error) {
	return g.search(ctx, "intitle:"+title)
}

func (g *GoogleBooks) search(ctx context.Context, query string) (*BookMetadata, error) {
	u := fmt.Sprintf("https://www.googleapis.com/books/v1/volumes?q=%s&maxResults=1&printType=books", url.QueryEscape(query))
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}

	resp, err := g.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("google books: status %d", resp.StatusCode)
	}

	var result struct {
		TotalItems int `json:"totalItems"`
		Items      []struct {
			VolumeInfo struct {
				Title               string   `json:"title"`
				Authors             []string `json:"authors"`
				Publisher           string   `json:"publisher"`
				PublishedDate       string   `json:"publishedDate"`
				Description         string   `json:"description"`
				PageCount           int      `json:"pageCount"`
				Language            string   `json:"language"`
				IndustryIdentifiers []struct {
					Type       string `json:"type"`
					Identifier string `json:"identifier"`
				} `json:"industryIdentifiers"`
				ImageLinks struct {
					Thumbnail string `json:"thumbnail"`
				} `json:"imageLinks"`
			} `json:"volumeInfo"`
		} `json:"items"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	if result.TotalItems == 0 || len(result.Items) == 0 {
		return nil, nil
	}

	vol := result.Items[0].VolumeInfo
	meta := &BookMetadata{
		Title:       vol.Title,
		Author:      strings.Join(vol.Authors, ", "),
		Publisher:   vol.Publisher,
		Description: vol.Description,
		Language:    vol.Language,
		PublishDate: vol.PublishedDate,
		PageCount:   vol.PageCount,
	}

	for _, id := range vol.IndustryIdentifiers {
		if id.Type == "ISBN_13" {
			meta.ISBN = id.Identifier
			break
		}
		if id.Type == "ISBN_10" && meta.ISBN == "" {
			meta.ISBN = id.Identifier
		}
	}

	if vol.ImageLinks.Thumbnail != "" {
		meta.CoverURL = strings.Replace(vol.ImageLinks.Thumbnail, "http://", "https://", 1)
	}

	return meta, nil
}
