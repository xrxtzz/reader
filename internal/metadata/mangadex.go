package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"time"
)

type MangaDex struct {
	client *http.Client
}

func NewMangaDex() *MangaDex {
	return &MangaDex{
		client: &http.Client{Timeout: 10 * time.Second},
	}
}

func (m *MangaDex) Name() string { return "mangadex" }

func (m *MangaDex) FetchByID(ctx context.Context, id string) (*MangaMetadata, error) {
	u := fmt.Sprintf("https://api.mangadex.org/manga/%s?includes[]=author&includes[]=artist&includes[]=cover_art", id)
	return m.fetchManga(ctx, u)
}

func (m *MangaDex) SearchByTitle(ctx context.Context, title string) (*MangaMetadata, error) {
	u := fmt.Sprintf("https://api.mangadex.org/manga?title=%s&limit=1&includes[]=author&includes[]=artist&includes[]=cover_art", url.QueryEscape(title))

	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}

	resp, err := m.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("mangadex search: status %d", resp.StatusCode)
	}

	var result struct {
		Data []mdManga `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	if len(result.Data) == 0 {
		return nil, nil
	}

	return m.toMetadata(&result.Data[0]), nil
}

func (m *MangaDex) fetchManga(ctx context.Context, u string) (*MangaMetadata, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}

	resp, err := m.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 404 {
		return nil, nil
	}
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("mangadex: status %d", resp.StatusCode)
	}

	var result struct {
		Data mdManga `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}

	return m.toMetadata(&result.Data), nil
}

type mdManga struct {
	ID         string `json:"id"`
	Attributes struct {
		Title       map[string]string   `json:"title"`
		AltTitles   []map[string]string `json:"altTitles"`
		Description map[string]string   `json:"description"`
		Status      string              `json:"status"`
		Tags        []struct {
			Attributes struct {
				Name map[string]string `json:"name"`
			} `json:"attributes"`
		} `json:"tags"`
	} `json:"attributes"`
	Relationships []struct {
		Type       string          `json:"type"`
		Attributes json.RawMessage `json:"attributes"`
	} `json:"relationships"`
}

func (m *MangaDex) toMetadata(manga *mdManga) *MangaMetadata {
	meta := &MangaMetadata{}

	attrs := manga.Attributes
	if t, ok := attrs.Title["en"]; ok {
		meta.Title = t
	} else if t, ok := attrs.Title["ja"]; ok {
		meta.Title = t
	} else if t, ok := attrs.Title["ja-ro"]; ok {
		meta.Title = t
	} else {
		for _, t := range attrs.Title {
			meta.Title = t
			break
		}
	}

	for _, alt := range attrs.AltTitles {
		if t, ok := alt["ja"]; ok {
			meta.TitleOriginal = t
			break
		}
	}

	if d, ok := attrs.Description["zh"]; ok {
		meta.Description = d
	} else if d, ok := attrs.Description["en"]; ok {
		meta.Description = d
	} else {
		for _, d := range attrs.Description {
			meta.Description = d
			break
		}
	}

	switch attrs.Status {
	case "ongoing":
		meta.Status = "ongoing"
	case "completed":
		meta.Status = "completed"
	case "hiatus":
		meta.Status = "hiatus"
	case "cancelled":
		meta.Status = "cancelled"
	}

	for _, t := range attrs.Tags {
		if name, ok := t.Attributes.Name["en"]; ok {
			meta.Tags = append(meta.Tags, name)
		}
	}

	var coverFileName string
	for _, rel := range manga.Relationships {
		switch rel.Type {
		case "author":
			var a struct {
				Name string `json:"name"`
			}
			json.Unmarshal(rel.Attributes, &a)
			if a.Name != "" {
				meta.Author = a.Name
			}
		case "artist":
			var a struct {
				Name string `json:"name"`
			}
			json.Unmarshal(rel.Attributes, &a)
			if a.Name != "" {
				meta.Artist = a.Name
			}
		case "cover_art":
			var c struct {
				FileName string `json:"fileName"`
			}
			json.Unmarshal(rel.Attributes, &c)
			coverFileName = c.FileName
		}
	}

	if coverFileName != "" {
		meta.CoverURL = fmt.Sprintf("https://uploads.mangadex.org/covers/%s/%s.512.jpg", manga.ID, coverFileName)
	}

	if meta.Artist == "" {
		meta.Artist = meta.Author
	}

	return meta
}
