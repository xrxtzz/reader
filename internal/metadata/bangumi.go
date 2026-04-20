package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"time"
)

type Bangumi struct {
	client *http.Client
}

func NewBangumi() *Bangumi {
	return &Bangumi{
		client: &http.Client{Timeout: 10 * time.Second},
	}
}

func (b *Bangumi) Name() string { return "bangumi" }

func (b *Bangumi) FetchByID(ctx context.Context, id string) (*MangaMetadata, error) {
	u := fmt.Sprintf("https://api.bgm.tv/v0/subjects/%s", id)
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "XReader/1.0")

	resp, err := b.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 404 {
		return nil, nil
	}
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("bangumi: status %d", resp.StatusCode)
	}

	var subject bangumiSubject
	if err := json.NewDecoder(resp.Body).Decode(&subject); err != nil {
		return nil, err
	}

	return b.toMetadata(&subject), nil
}

func (b *Bangumi) SearchByTitle(ctx context.Context, title string) (*MangaMetadata, error) {
	u := fmt.Sprintf("https://api.bgm.tv/search/subject/%s?type=1&responseGroup=large&max_results=1", url.QueryEscape(title))
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "XReader/1.0")

	resp, err := b.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("bangumi search: status %d", resp.StatusCode)
	}

	var result struct {
		Results int              `json:"results"`
		List    []bangumiSubject `json:"list"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	if result.Results == 0 || len(result.List) == 0 {
		return nil, nil
	}

	return b.toMetadata(&result.List[0]), nil
}

type bangumiSubject struct {
	ID      int    `json:"id"`
	Name    string `json:"name"`
	NameCN  string `json:"name_cn"`
	Summary string `json:"summary"`
	Images  struct {
		Large  string `json:"large"`
		Common string `json:"common"`
		Medium string `json:"medium"`
	} `json:"images"`
	Infobox []struct {
		Key   string      `json:"key"`
		Value interface{} `json:"value"`
	} `json:"infobox"`
	Tags []struct {
		Name  string `json:"name"`
		Count int    `json:"count"`
	} `json:"tags"`
}

func (b *Bangumi) toMetadata(s *bangumiSubject) *MangaMetadata {
	meta := &MangaMetadata{
		TitleOriginal: s.Name,
		Description:   s.Summary,
	}

	if s.NameCN != "" {
		meta.Title = s.NameCN
	} else {
		meta.Title = s.Name
	}

	if s.Images.Large != "" {
		meta.CoverURL = s.Images.Large
	} else if s.Images.Common != "" {
		meta.CoverURL = s.Images.Common
	}

	for _, info := range s.Infobox {
		switch info.Key {
		case "作者":
			if v, ok := info.Value.(string); ok {
				meta.Author = v
			}
		case "作画":
			if v, ok := info.Value.(string); ok {
				meta.Artist = v
			}
		}
	}

	for _, t := range s.Tags {
		if t.Count >= 5 && len(meta.Tags) < 10 {
			meta.Tags = append(meta.Tags, t.Name)
		}
	}

	return meta
}
