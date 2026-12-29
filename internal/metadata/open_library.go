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

type OpenLibrary struct {
	client *http.Client
}

func NewOpenLibrary() *OpenLibrary {
	return &OpenLibrary{
		client: &http.Client{Timeout: 10 * time.Second},
	}
}

func (o *OpenLibrary) Name() string { return "open_library" }

func (o *OpenLibrary) FetchByISBN(ctx context.Context, isbn string) (*BookMetadata, error) {
	u := fmt.Sprintf("https://openlibrary.org/isbn/%s.json", isbn)
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}

	resp, err := o.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("open library: status %d", resp.StatusCode)
	}

	var result struct {
		Title         string   `json:"title"`
		Publishers    []string `json:"publishers"`
		PublishDate   string   `json:"publish_date"`
		NumberOfPages int      `json:"number_of_pages"`
		Covers        []int    `json:"covers"`
		Authors       []struct {
			Key string `json:"key"`
		} `json:"authors"`
		Description interface{} `json:"description"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}

	meta := &BookMetadata{
		Title:       result.Title,
		ISBN:        isbn,
		PublishDate: result.PublishDate,
		PageCount:   result.NumberOfPages,
	}

	if len(result.Publishers) > 0 {
		meta.Publisher = result.Publishers[0]
	}

	switch d := result.Description.(type) {
	case string:
		meta.Description = d
	case map[string]interface{}:
		if v, ok := d["value"].(string); ok {
			meta.Description = v
		}
	}

	if len(result.Covers) > 0 {
		meta.CoverURL = fmt.Sprintf("https://covers.openlibrary.org/b/id/%d-L.jpg", result.Covers[0])
	}

	var authorNames []string
	for _, a := range result.Authors {
		if name := o.resolveAuthor(ctx, a.Key); name != "" {
			authorNames = append(authorNames, name)
		}
	}
	if len(authorNames) > 0 {
		meta.Author = strings.Join(authorNames, ", ")
	}

	return meta, nil
}

func (o *OpenLibrary) SearchByTitle(ctx context.Context, title string) (*BookMetadata, error) {
	u := fmt.Sprintf("https://openlibrary.org/search.json?title=%s&limit=1", url.QueryEscape(title))
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}

	resp, err := o.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("open library search: status %d", resp.StatusCode)
	}

	var result struct {
		NumFound int `json:"numFound"`
		Docs     []struct {
			Title            string   `json:"title"`
			AuthorName       []string `json:"author_name"`
			Publisher        []string `json:"publisher"`
			FirstPublishYear int      `json:"first_publish_year"`
			ISBN             []string `json:"isbn"`
			CoverI           int      `json:"cover_i"`
			NumberOfPages    int      `json:"number_of_pages_median"`
		} `json:"docs"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	if result.NumFound == 0 || len(result.Docs) == 0 {
		return nil, nil
	}

	doc := result.Docs[0]
	meta := &BookMetadata{
		Title:     doc.Title,
		PageCount: doc.NumberOfPages,
	}
	if len(doc.AuthorName) > 0 {
		meta.Author = strings.Join(doc.AuthorName, ", ")
	}
	if len(doc.Publisher) > 0 {
		meta.Publisher = doc.Publisher[0]
	}
	if len(doc.ISBN) > 0 {
		meta.ISBN = doc.ISBN[0]
	}
	if doc.FirstPublishYear > 0 {
		meta.PublishDate = fmt.Sprintf("%d", doc.FirstPublishYear)
	}
	if doc.CoverI > 0 {
		meta.CoverURL = fmt.Sprintf("https://covers.openlibrary.org/b/id/%d-L.jpg", doc.CoverI)
	}

	return meta, nil
}

func (o *OpenLibrary) resolveAuthor(ctx context.Context, key string) string {
	if key == "" {
		return ""
	}
	u := fmt.Sprintf("https://openlibrary.org%s.json", key)
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return ""
	}
	resp, err := o.client.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var a struct {
		Name string `json:"name"`
	}
	json.NewDecoder(resp.Body).Decode(&a)
	return a.Name
}
