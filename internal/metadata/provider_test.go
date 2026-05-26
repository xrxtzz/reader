package metadata

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"log/slog"
	"path/filepath"
	"testing"
	"time"

	"github.com/xrxtzz/reader/internal/db"
)

type fakeBookProvider struct {
	name        string
	isbnCalls   int
	searchCalls int
	result      *BookMetadata
}

func (p *fakeBookProvider) Name() string { return p.name }

func (p *fakeBookProvider) FetchByISBN(context.Context, string) (*BookMetadata, error) {
	p.isbnCalls++
	return nil, nil
}

func (p *fakeBookProvider) SearchByTitle(context.Context, string) (*BookMetadata, error) {
	p.searchCalls++
	if p.result == nil {
		return nil, nil
	}
	meta := *p.result
	return &meta, nil
}

func TestFetchBookMetadataPrefersConfiguredCacheOrder(t *testing.T) {
	service, database := newMetadataTestService(t)

	preferred := &fakeBookProvider{name: "preferred"}
	fallback := &fakeBookProvider{name: "fallback"}
	service.RegisterBookProvider(preferred)
	service.RegisterBookProvider(fallback)

	insertMetadataCacheRow(t, database, "book:title:Foundation", "fallback", BookMetadata{
		Title:  "Fallback Result",
		Source: "fallback",
	}, time.Now())
	insertMetadataCacheRow(t, database, "book:title:Foundation", "preferred", BookMetadata{
		Title:  "Preferred Result",
		Source: "preferred",
	}, time.Now().Add(-1*time.Hour))

	meta, err := service.FetchBookMetadata(context.Background(), "", "Foundation")
	if err != nil {
		t.Fatalf("FetchBookMetadata: %v", err)
	}
	if meta == nil {
		t.Fatal("expected cached metadata")
	}
	if meta.Title != "Preferred Result" || meta.Source != "preferred" {
		t.Fatalf("expected preferred cache hit, got %+v", meta)
	}
	if preferred.searchCalls != 0 || fallback.searchCalls != 0 {
		t.Fatalf("expected no provider calls on cache hit, got preferred=%d fallback=%d", preferred.searchCalls, fallback.searchCalls)
	}
}

func TestFetchBookMetadataIgnoresDisabledProviderCache(t *testing.T) {
	service, database := newMetadataTestService(t)

	enabled := &fakeBookProvider{
		name: "enabled",
		result: &BookMetadata{
			Title: "Enabled Result",
		},
	}
	service.RegisterBookProvider(enabled)

	insertMetadataCacheRow(t, database, "book:title:Dune", "disabled", BookMetadata{
		Title:  "Disabled Cache",
		Source: "disabled",
	}, time.Now())

	meta, err := service.FetchBookMetadata(context.Background(), "", "Dune")
	if err != nil {
		t.Fatalf("FetchBookMetadata: %v", err)
	}
	if meta == nil {
		t.Fatal("expected metadata result")
	}
	if meta.Title != "Enabled Result" || meta.Source != "enabled" {
		t.Fatalf("expected enabled provider result, got %+v", meta)
	}
	if enabled.searchCalls != 1 {
		t.Fatalf("expected enabled provider to be called once, got %d", enabled.searchCalls)
	}
}

func TestFetchBookMetadataWithOptionsUsesSeparateImageProviders(t *testing.T) {
	service, _ := newMetadataTestService(t)

	metadataProvider := &fakeBookProvider{
		name: "metadata_provider",
		result: &BookMetadata{
			Title: "Metadata Title",
		},
	}
	imageProvider := &fakeBookProvider{
		name: "image_provider",
		result: &BookMetadata{
			Title:    "Image Title",
			CoverURL: "https://example.com/cover.jpg",
		},
	}
	service.RegisterBookProvider(metadataProvider)
	service.RegisterBookProvider(imageProvider)

	meta, err := service.FetchBookMetadataWithOptions(context.Background(), "", "Dune", FetchOptions{
		Providers:      []string{"metadata_provider"},
		ImageProviders: []string{"image_provider"},
	})
	if err != nil {
		t.Fatalf("FetchBookMetadataWithOptions: %v", err)
	}
	if meta == nil {
		t.Fatal("expected metadata result")
	}
	if meta.Title != "Metadata Title" || meta.Source != "metadata_provider" || meta.CoverURL != "https://example.com/cover.jpg" {
		t.Fatalf("unexpected merged metadata: %+v", meta)
	}
	if metadataProvider.searchCalls != 1 || imageProvider.searchCalls != 1 {
		t.Fatalf("expected metadata and image providers to be called once, got metadata=%d image=%d", metadataProvider.searchCalls, imageProvider.searchCalls)
	}
}

func TestFetchBookMetadataUsesTitleForCollectionEvenWithISBN(t *testing.T) {
	service, _ := newMetadataTestService(t)

	provider := &fakeBookProvider{
		name: "provider",
		result: &BookMetadata{
			Title: "Collection Result",
		},
	}
	service.RegisterBookProvider(provider)

	meta, err := service.FetchBookMetadata(context.Background(), "9787549621132", "碟形世界(1-6)")
	if err != nil {
		t.Fatalf("FetchBookMetadata: %v", err)
	}
	if meta == nil || meta.Title != "Collection Result" {
		t.Fatalf("unexpected metadata: %+v", meta)
	}
	if provider.isbnCalls != 0 || provider.searchCalls != 1 {
		t.Fatalf("expected collection lookup to skip ISBN, got isbn=%d search=%d", provider.isbnCalls, provider.searchCalls)
	}
}

func newMetadataTestService(t *testing.T) (*Service, *sql.DB) {
	t.Helper()

	dbPath := filepath.Join(t.TempDir(), "metadata.db")
	database, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() {
		database.Close()
	})
	if err := db.Migrate(database); err != nil {
		t.Fatalf("migrate db: %v", err)
	}

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	return NewService(database, logger), database
}

func insertMetadataCacheRow(t *testing.T, database *sql.DB, lookupKey, source string, payload any, fetchedAt time.Time) {
	t.Helper()

	data, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}

	_, err = database.Exec(
		"INSERT INTO metadata_cache (lookup_key, source, data, fetched_at) VALUES (?, ?, ?, ?)",
		lookupKey,
		source,
		string(data),
		fetchedAt.UTC().Format(time.RFC3339),
	)
	if err != nil {
		t.Fatalf("insert metadata cache row: %v", err)
	}
}
