package metadata

import (
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"time"
)

// BookMetadata is the result from a book metadata provider.
type BookMetadata struct {
	Title       string `json:"title,omitempty"`
	Author      string `json:"author,omitempty"`
	Publisher   string `json:"publisher,omitempty"`
	ISBN        string `json:"isbn,omitempty"`
	Description string `json:"description,omitempty"`
	CoverURL    string `json:"cover_url,omitempty"`
	Language    string `json:"language,omitempty"`
	PublishDate string `json:"publish_date,omitempty"`
	PageCount   int    `json:"page_count,omitempty"`
	Source      string `json:"source"`
}

// MangaMetadata is the result from a manga metadata provider.
type MangaMetadata struct {
	Title         string   `json:"title,omitempty"`
	TitleOriginal string   `json:"title_original,omitempty"`
	Author        string   `json:"author,omitempty"`
	Artist        string   `json:"artist,omitempty"`
	Description   string   `json:"description,omitempty"`
	Status        string   `json:"status,omitempty"`
	CoverURL      string   `json:"cover_url,omitempty"`
	Tags          []string `json:"tags,omitempty"`
	Source        string   `json:"source"`
}

// PaperMetadata is the result from a paper metadata provider.
type PaperMetadata struct {
	Title    string            `json:"title,omitempty"`
	Abstract string            `json:"abstract,omitempty"`
	DOI      string            `json:"doi,omitempty"`
	ArxivID  string            `json:"arxiv_id,omitempty"`
	Year     int               `json:"year,omitempty"`
	Venue    string            `json:"venue,omitempty"`
	Authors  []PaperAuthorMeta `json:"authors,omitempty"`
	Source   string            `json:"source"`
}

type PaperAuthorMeta struct {
	Name        string `json:"name"`
	Affiliation string `json:"affiliation,omitempty"`
}

// BookProvider fetches metadata for books.
type BookProvider interface {
	Name() string
	FetchByISBN(ctx context.Context, isbn string) (*BookMetadata, error)
	SearchByTitle(ctx context.Context, title string) (*BookMetadata, error)
}

// MangaProvider fetches metadata for manga series.
type MangaProvider interface {
	Name() string
	SearchByTitle(ctx context.Context, title string) (*MangaMetadata, error)
	FetchByID(ctx context.Context, id string) (*MangaMetadata, error)
}

// PaperProvider fetches metadata for papers.
type PaperProvider interface {
	Name() string
	FetchByDOI(ctx context.Context, doi string) (*PaperMetadata, error)
	SearchByTitle(ctx context.Context, title string) (*PaperMetadata, error)
}

// Service coordinates metadata fetching with caching.
type Service struct {
	db             *sql.DB
	log            *slog.Logger
	bookProviders  []BookProvider
	mangaProviders []MangaProvider
	paperProviders []PaperProvider
}

func NewService(db *sql.DB, logger *slog.Logger) *Service {
	return &Service{
		db:  db,
		log: logger,
	}
}

func (s *Service) RegisterBookProvider(p BookProvider) {
	s.bookProviders = append(s.bookProviders, p)
}

func (s *Service) RegisterMangaProvider(p MangaProvider) {
	s.mangaProviders = append(s.mangaProviders, p)
}

func (s *Service) RegisterPaperProvider(p PaperProvider) {
	s.paperProviders = append(s.paperProviders, p)
}

// FetchBookMetadata tries each registered book provider in order.
// It first checks cache, then tries ISBN lookup, then title search.
func (s *Service) FetchBookMetadata(ctx context.Context, isbn, title string) (*BookMetadata, error) {
	cacheKey := "book:" + isbn
	if isbn == "" {
		cacheKey = "book:title:" + title
	}

	// Check cache
	if cached, err := s.getCache(cacheKey); err == nil && cached != nil {
		var meta BookMetadata
		if json.Unmarshal(cached, &meta) == nil && meta.Title != "" {
			return &meta, nil
		}
	}

	for _, p := range s.bookProviders {
		var meta *BookMetadata
		var err error
		if isbn != "" {
			meta, err = p.FetchByISBN(ctx, isbn)
		}
		if (err != nil || meta == nil) && title != "" {
			meta, err = p.SearchByTitle(ctx, title)
		}
		if err != nil || meta == nil {
			continue
		}
		meta.Source = p.Name()
		s.setCache(cacheKey, p.Name(), meta)
		return meta, nil
	}
	return nil, nil
}

// FetchMangaMetadata tries each registered manga provider in order.
func (s *Service) FetchMangaMetadata(ctx context.Context, title, bangumiID, mangadexID string) (*MangaMetadata, error) {
	cacheKey := "manga:title:" + title
	if bangumiID != "" {
		cacheKey = "manga:bgm:" + bangumiID
	} else if mangadexID != "" {
		cacheKey = "manga:mdx:" + mangadexID
	}

	if cached, err := s.getCache(cacheKey); err == nil && cached != nil {
		var meta MangaMetadata
		if json.Unmarshal(cached, &meta) == nil && meta.Title != "" {
			return &meta, nil
		}
	}

	for _, p := range s.mangaProviders {
		var meta *MangaMetadata
		var err error
		// Try by provider-specific ID first
		if bangumiID != "" && p.Name() == "bangumi" {
			meta, err = p.FetchByID(ctx, bangumiID)
		} else if mangadexID != "" && p.Name() == "mangadex" {
			meta, err = p.FetchByID(ctx, mangadexID)
		}
		if (err != nil || meta == nil) && title != "" {
			meta, err = p.SearchByTitle(ctx, title)
		}
		if err != nil || meta == nil {
			continue
		}
		meta.Source = p.Name()
		s.setCache(cacheKey, p.Name(), meta)
		return meta, nil
	}
	return nil, nil
}

// FetchPaperMetadata tries each registered paper provider in order.
func (s *Service) FetchPaperMetadata(ctx context.Context, doi, title string) (*PaperMetadata, error) {
	cacheKey := "paper:" + doi
	if doi == "" {
		cacheKey = "paper:title:" + title
	}

	if cached, err := s.getCache(cacheKey); err == nil && cached != nil {
		var meta PaperMetadata
		if json.Unmarshal(cached, &meta) == nil && meta.Title != "" {
			return &meta, nil
		}
	}

	for _, p := range s.paperProviders {
		var meta *PaperMetadata
		var err error
		if doi != "" {
			meta, err = p.FetchByDOI(ctx, doi)
		}
		if (err != nil || meta == nil) && title != "" {
			meta, err = p.SearchByTitle(ctx, title)
		}
		if err != nil || meta == nil {
			continue
		}
		meta.Source = p.Name()
		s.setCache(cacheKey, p.Name(), meta)
		return meta, nil
	}
	return nil, nil
}

func (s *Service) getCache(key string) ([]byte, error) {
	var data sql.NullString
	err := s.db.QueryRow(
		"SELECT data FROM metadata_cache WHERE lookup_key = ? AND fetched_at > ? ORDER BY fetched_at DESC LIMIT 1",
		key, time.Now().Add(-30*24*time.Hour),
	).Scan(&data)
	if err != nil || !data.Valid {
		return nil, err
	}
	return []byte(data.String), nil
}

func (s *Service) setCache(key, source string, data interface{}) {
	jsonData, err := json.Marshal(data)
	if err != nil {
		return
	}
	s.db.Exec(
		"INSERT OR REPLACE INTO metadata_cache (lookup_key, source, data, fetched_at) VALUES (?, ?, ?, ?)",
		key, source, string(jsonData), time.Now(),
	)
}
