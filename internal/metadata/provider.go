package metadata

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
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
	if cached, err := s.getCacheForSources(cacheKey, bookProviderNames(s.bookProviders)); err == nil && cached != nil {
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

	if cached, err := s.getCacheForSources(cacheKey, mangaProviderNames(s.mangaProviders)); err == nil && cached != nil {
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

	if cached, err := s.getCacheForSources(cacheKey, paperProviderNames(s.paperProviders)); err == nil && cached != nil {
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

func (s *Service) getCacheForSources(key string, sources []string) ([]byte, error) {
	if len(sources) == 0 {
		return nil, nil
	}

	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(sources)), ",")
	args := make([]any, 0, len(sources)+2)
	args = append(args, key)
	for _, source := range sources {
		args = append(args, source)
	}
	args = append(args, time.Now().Add(-30*24*time.Hour))

	rows, err := s.db.Query(
		fmt.Sprintf(
			"SELECT source, data FROM metadata_cache WHERE lookup_key = ? AND source IN (%s) AND fetched_at > ?",
			placeholders,
		),
		args...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	cachedBySource := make(map[string][]byte, len(sources))
	for rows.Next() {
		var source string
		var data sql.NullString
		if err := rows.Scan(&source, &data); err != nil {
			return nil, err
		}
		if data.Valid {
			cachedBySource[source] = []byte(data.String)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for _, source := range sources {
		if data, ok := cachedBySource[source]; ok {
			return data, nil
		}
	}

	return nil, nil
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

func bookProviderNames(providers []BookProvider) []string {
	names := make([]string, 0, len(providers))
	for _, provider := range providers {
		names = append(names, provider.Name())
	}
	return names
}

func mangaProviderNames(providers []MangaProvider) []string {
	names := make([]string, 0, len(providers))
	for _, provider := range providers {
		names = append(names, provider.Name())
	}
	return names
}

func paperProviderNames(providers []PaperProvider) []string {
	names := make([]string, 0, len(providers))
	for _, provider := range providers {
		names = append(names, provider.Name())
	}
	return names
}
