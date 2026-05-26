package metadata

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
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
	ExternalID  string `json:"external_id,omitempty"`
	RatingCount int    `json:"rating_count,omitempty"`
	// RatingAverage uses the provider's native scale. Douban is 0-10.
	RatingAverage float64 `json:"rating_average,omitempty"`
	Source        string  `json:"source"`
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

type FetchOptions struct {
	Providers      []string
	ImageProviders []string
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

func (s *Service) RegisteredBookProviderNames() []string {
	return bookProviderNames(s.bookProviders)
}

func (s *Service) RegisteredMangaProviderNames() []string {
	return mangaProviderNames(s.mangaProviders)
}

func (s *Service) RegisteredPaperProviderNames() []string {
	return paperProviderNames(s.paperProviders)
}

// FetchBookMetadata tries each registered book provider in order.
// It first checks cache, then tries ISBN lookup, then title search.
func (s *Service) FetchBookMetadata(ctx context.Context, isbn, title string) (*BookMetadata, error) {
	return s.FetchBookMetadataWithOptions(ctx, isbn, title, FetchOptions{ImageProviders: []string{}})
}

func (s *Service) FetchBookMetadataWithOptions(ctx context.Context, isbn, title string, options FetchOptions) (*BookMetadata, error) {
	collectionTitle := looksLikeBookCollectionTitle(title)
	if collectionTitle {
		isbn = ""
	}
	cacheKey := "book:" + isbn
	if collectionTitle {
		cacheKey = "book:collection:v2:" + title
	} else if isbn == "" {
		cacheKey = "book:title:" + title
	}

	providers := s.resolveBookProviders(options.Providers)
	meta, err := s.fetchBookMetadataWithProviders(ctx, cacheKey, isbn, title, providers)
	if err != nil || meta == nil {
		return meta, err
	}

	imageProviders := providers
	if options.ImageProviders != nil {
		imageProviders = s.resolveBookProviders(options.ImageProviders)
	}
	if len(imageProviders) > 0 && (meta.CoverURL == "" || !containsProvider(bookProviderNames(imageProviders), meta.Source)) {
		if coverMeta, err := s.fetchBookCoverMetadata(ctx, cacheKey, isbn, title, imageProviders); err == nil && coverMeta != nil && coverMeta.CoverURL != "" {
			meta.CoverURL = coverMeta.CoverURL
		}
	}
	return meta, nil
}

// FetchMangaMetadata tries each registered manga provider in order.
func (s *Service) FetchMangaMetadata(ctx context.Context, title, bangumiID, mangadexID string) (*MangaMetadata, error) {
	return s.FetchMangaMetadataWithOptions(ctx, title, bangumiID, mangadexID, FetchOptions{ImageProviders: []string{}})
}

func (s *Service) FetchMangaMetadataWithOptions(ctx context.Context, title, bangumiID, mangadexID string, options FetchOptions) (*MangaMetadata, error) {
	cacheKey := "manga:title:" + title
	if bangumiID != "" {
		cacheKey = "manga:bgm:" + bangumiID
	} else if mangadexID != "" {
		cacheKey = "manga:mdx:" + mangadexID
	}

	providers := s.resolveMangaProviders(options.Providers)
	meta, err := s.fetchMangaMetadataWithProviders(ctx, cacheKey, title, bangumiID, mangadexID, providers)
	if err != nil || meta == nil {
		return meta, err
	}

	imageProviders := providers
	if options.ImageProviders != nil {
		imageProviders = s.resolveMangaProviders(options.ImageProviders)
	}
	if len(imageProviders) > 0 && (meta.CoverURL == "" || !containsProvider(mangaProviderNames(imageProviders), meta.Source)) {
		if coverMeta, err := s.fetchMangaCoverMetadata(ctx, cacheKey, title, bangumiID, mangadexID, imageProviders); err == nil && coverMeta != nil && coverMeta.CoverURL != "" {
			meta.CoverURL = coverMeta.CoverURL
		}
	}
	return meta, nil
}

// FetchPaperMetadata tries each registered paper provider in order.
func (s *Service) FetchPaperMetadata(ctx context.Context, doi, title string) (*PaperMetadata, error) {
	return s.FetchPaperMetadataWithOptions(ctx, doi, title, FetchOptions{})
}

func (s *Service) FetchPaperMetadataWithOptions(ctx context.Context, doi, title string, options FetchOptions) (*PaperMetadata, error) {
	cacheKey := "paper:" + doi
	if doi == "" {
		cacheKey = "paper:title:" + title
	}

	providers := s.resolvePaperProviders(options.Providers)
	if cached, err := s.getCacheForSources(cacheKey, paperProviderNames(providers)); err == nil && cached != nil {
		var meta PaperMetadata
		if json.Unmarshal(cached, &meta) == nil && meta.Title != "" {
			return &meta, nil
		}
	}

	failures := make([]*ProviderError, 0)
	noMatches := make([]string, 0)
	for _, p := range providers {
		var meta *PaperMetadata
		var err error
		if doi != "" {
			meta, err = p.FetchByDOI(ctx, doi)
		}
		if (err != nil || meta == nil) && title != "" {
			meta, err = p.SearchByTitle(ctx, title)
		}
		if err != nil {
			failures = append(failures, normalizeProviderError(p.Name(), err))
			continue
		}
		if meta == nil {
			noMatches = append(noMatches, p.Name())
			continue
		}
		meta.Source = p.Name()
		s.setCache(cacheKey, p.Name(), meta)
		return meta, nil
	}
	return nil, NewLookupError("paper", failures, noMatches)
}

func (s *Service) fetchBookMetadataWithProviders(ctx context.Context, cacheKey, isbn, title string, providers []BookProvider) (*BookMetadata, error) {
	if cached, err := s.getCacheForSources(cacheKey, bookProviderNames(providers)); err == nil && cached != nil {
		var meta BookMetadata
		if json.Unmarshal(cached, &meta) == nil && meta.Title != "" {
			return &meta, nil
		}
	}

	failures := make([]*ProviderError, 0)
	noMatches := make([]string, 0)
	for _, p := range providers {
		meta, err := fetchBookMetadataFromProvider(ctx, p, isbn, title)
		if err != nil {
			failures = append(failures, normalizeProviderError(p.Name(), err))
			continue
		}
		if meta == nil {
			noMatches = append(noMatches, p.Name())
			continue
		}
		meta.Source = p.Name()
		s.setCache(cacheKey, p.Name(), meta)
		return meta, nil
	}
	return nil, NewLookupError("book", failures, noMatches)
}

func (s *Service) fetchBookCoverMetadata(ctx context.Context, cacheKey, isbn, title string, providers []BookProvider) (*BookMetadata, error) {
	if cached, err := s.getCachedBookMetadataForCover(cacheKey, bookProviderNames(providers)); err == nil && cached != nil {
		return cached, nil
	}

	for _, p := range providers {
		meta, err := fetchBookMetadataFromProvider(ctx, p, isbn, title)
		if err != nil || meta == nil {
			continue
		}
		meta.Source = p.Name()
		s.setCache(cacheKey, p.Name(), meta)
		if meta.CoverURL != "" {
			return meta, nil
		}
	}
	return nil, nil
}

func (s *Service) fetchMangaMetadataWithProviders(ctx context.Context, cacheKey, title, bangumiID, mangadexID string, providers []MangaProvider) (*MangaMetadata, error) {
	if cached, err := s.getCacheForSources(cacheKey, mangaProviderNames(providers)); err == nil && cached != nil {
		var meta MangaMetadata
		if json.Unmarshal(cached, &meta) == nil && meta.Title != "" {
			return &meta, nil
		}
	}

	failures := make([]*ProviderError, 0)
	noMatches := make([]string, 0)
	for _, p := range providers {
		meta, err := fetchMangaMetadataFromProvider(ctx, p, title, bangumiID, mangadexID)
		if err != nil {
			failures = append(failures, normalizeProviderError(p.Name(), err))
			continue
		}
		if meta == nil {
			noMatches = append(noMatches, p.Name())
			continue
		}
		meta.Source = p.Name()
		s.setCache(cacheKey, p.Name(), meta)
		return meta, nil
	}
	return nil, NewLookupError("manga", failures, noMatches)
}

func (s *Service) fetchMangaCoverMetadata(ctx context.Context, cacheKey, title, bangumiID, mangadexID string, providers []MangaProvider) (*MangaMetadata, error) {
	if cached, err := s.getCachedMangaMetadataForCover(cacheKey, mangaProviderNames(providers)); err == nil && cached != nil {
		return cached, nil
	}

	for _, p := range providers {
		meta, err := fetchMangaMetadataFromProvider(ctx, p, title, bangumiID, mangadexID)
		if err != nil || meta == nil {
			continue
		}
		meta.Source = p.Name()
		s.setCache(cacheKey, p.Name(), meta)
		if meta.CoverURL != "" {
			return meta, nil
		}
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

func (s *Service) getCachedBookMetadataForCover(key string, sources []string) (*BookMetadata, error) {
	if len(sources) == 0 {
		return nil, nil
	}

	rows, err := s.getCacheRowsForSources(key, sources)
	if err != nil {
		return nil, err
	}
	for _, data := range rows {
		var meta BookMetadata
		if json.Unmarshal(data, &meta) == nil && meta.CoverURL != "" {
			return &meta, nil
		}
	}
	return nil, nil
}

func (s *Service) getCachedMangaMetadataForCover(key string, sources []string) (*MangaMetadata, error) {
	if len(sources) == 0 {
		return nil, nil
	}

	rows, err := s.getCacheRowsForSources(key, sources)
	if err != nil {
		return nil, err
	}
	for _, data := range rows {
		var meta MangaMetadata
		if json.Unmarshal(data, &meta) == nil && meta.CoverURL != "" {
			return &meta, nil
		}
	}
	return nil, nil
}

func (s *Service) getCacheRowsForSources(key string, sources []string) ([][]byte, error) {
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

	ordered := make([][]byte, 0, len(sources))
	for _, source := range sources {
		if data, ok := cachedBySource[source]; ok {
			ordered = append(ordered, data)
		}
	}
	return ordered, nil
}

func (s *Service) resolveBookProviders(names []string) []BookProvider {
	return selectNamedProviders(s.bookProviders, names)
}

func (s *Service) resolveMangaProviders(names []string) []MangaProvider {
	return selectNamedProviders(s.mangaProviders, names)
}

func (s *Service) resolvePaperProviders(names []string) []PaperProvider {
	return selectNamedProviders(s.paperProviders, names)
}

func fetchBookMetadataFromProvider(ctx context.Context, provider BookProvider, isbn, title string) (*BookMetadata, error) {
	var meta *BookMetadata
	var err error
	if isbn != "" {
		meta, err = provider.FetchByISBN(ctx, isbn)
	}
	if (err != nil || meta == nil) && title != "" {
		meta, err = provider.SearchByTitle(ctx, title)
	}
	return meta, err
}

var bookCollectionTitleRe = regexp.MustCompile(`(?i)(\d+)\s*[-~－至]\s*(\d+)`)

func looksLikeBookCollectionTitle(title string) bool {
	return bookCollectionTitleRe.MatchString(title)
}

func normalizeProviderError(provider string, err error) *ProviderError {
	var providerErr *ProviderError
	if err == nil {
		return nil
	}
	if errors.As(err, &providerErr) {
		if providerErr.Provider == "" {
			providerErr.Provider = provider
		}
		return providerErr
	}
	return NewProviderError(provider, ErrorCodeProviderUnavailable, err.Error(), err)
}

func fetchMangaMetadataFromProvider(ctx context.Context, provider MangaProvider, title, bangumiID, mangadexID string) (*MangaMetadata, error) {
	var meta *MangaMetadata
	var err error
	if bangumiID != "" && provider.Name() == "bangumi" {
		meta, err = provider.FetchByID(ctx, bangumiID)
	} else if mangadexID != "" && provider.Name() == "mangadex" {
		meta, err = provider.FetchByID(ctx, mangadexID)
	}
	if (err != nil || meta == nil) && title != "" {
		meta, err = provider.SearchByTitle(ctx, title)
	}
	return meta, err
}

func containsProvider(providers []string, target string) bool {
	for _, provider := range providers {
		if provider == target {
			return true
		}
	}
	return false
}

type namedProvider interface {
	Name() string
}

func selectNamedProviders[T namedProvider](providers []T, names []string) []T {
	if names == nil {
		return append([]T(nil), providers...)
	}
	if len(names) == 0 {
		return []T{}
	}

	index := make(map[string]T, len(providers))
	for _, provider := range providers {
		index[provider.Name()] = provider
	}

	selected := make([]T, 0, len(names))
	seen := make(map[string]struct{}, len(names))
	for _, name := range names {
		if _, exists := seen[name]; exists {
			continue
		}
		provider, ok := index[name]
		if !ok {
			continue
		}
		seen[name] = struct{}{}
		selected = append(selected, provider)
	}
	return selected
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
