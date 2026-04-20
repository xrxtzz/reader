package main

import (
	"testing"
	"time"

	"github.com/xrxtzz/reader/internal/config"
)

func TestConfiguredMetadataProvidersPreserveConfiguredOrder(t *testing.T) {
	cfg := config.MetadataConfig{
		Providers: []string{
			"mangadex",
			"google_books",
			"arxiv",
			"douban",
			"bangumi",
			"semantic_scholar",
		},
		Douban: config.DoubanConfig{RateLimit: 1500 * time.Millisecond},
	}

	providers, err := configuredMetadataProviders(cfg)
	if err != nil {
		t.Fatalf("configuredMetadataProviders: %v", err)
	}

	expectedNames := []string{
		"mangadex",
		"google_books",
		"arxiv",
		"douban",
		"bangumi",
		"semantic_scholar",
	}
	expectedKinds := []metadataProviderKind{
		metadataProviderKindManga,
		metadataProviderKindBook,
		metadataProviderKindPaper,
		metadataProviderKindBook,
		metadataProviderKindManga,
		metadataProviderKindPaper,
	}

	if len(providers) != len(expectedNames) {
		t.Fatalf("expected %d providers, got %d", len(expectedNames), len(providers))
	}

	for i, provider := range providers {
		if provider.Name != expectedNames[i] {
			t.Fatalf("provider %d: expected name %q, got %q", i, expectedNames[i], provider.Name)
		}
		if provider.Kind != expectedKinds[i] {
			t.Fatalf("provider %d: expected kind %q, got %q", i, expectedKinds[i], provider.Kind)
		}
	}
}

func TestConfiguredMetadataProvidersRejectUnknownProvider(t *testing.T) {
	cfg := config.MetadataConfig{
		Providers: []string{"google_books", "not_real"},
	}

	if _, err := configuredMetadataProviders(cfg); err == nil {
		t.Fatal("expected unknown provider error")
	}
}

func TestConfiguredMetadataProvidersRejectDuplicateProvider(t *testing.T) {
	cfg := config.MetadataConfig{
		Providers: []string{"google_books", "google_books"},
	}

	if _, err := configuredMetadataProviders(cfg); err == nil {
		t.Fatal("expected duplicate provider error")
	}
}

func TestDefaultMetadataProvidersPreserveCurrentBuiltIns(t *testing.T) {
	cfg := config.Default()

	expected := []string{
		"google_books",
		"open_library",
		"douban",
		"crossref",
		"semantic_scholar",
		"arxiv",
		"bangumi",
		"mangadex",
	}

	if len(cfg.Metadata.Providers) != len(expected) {
		t.Fatalf("expected %d default providers, got %d", len(expected), len(cfg.Metadata.Providers))
	}

	for i, name := range expected {
		if cfg.Metadata.Providers[i] != name {
			t.Fatalf("provider %d: expected %q, got %q", i, name, cfg.Metadata.Providers[i])
		}
	}
}
