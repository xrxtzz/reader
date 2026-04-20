package main

import (
	"fmt"

	"github.com/xrxtzz/reader/internal/config"
	"github.com/xrxtzz/reader/internal/metadata"
)

type metadataProviderKind string

const (
	metadataProviderKindBook  metadataProviderKind = "book"
	metadataProviderKindManga metadataProviderKind = "manga"
	metadataProviderKindPaper metadataProviderKind = "paper"
)

type metadataProviderSpec struct {
	Name     string
	Kind     metadataProviderKind
	Register func(*metadata.Service)
}

func configuredMetadataProviders(cfg config.MetadataConfig) ([]metadataProviderSpec, error) {
	registry := map[string]metadataProviderSpec{
		"google_books": {
			Name: "google_books",
			Kind: metadataProviderKindBook,
			Register: func(service *metadata.Service) {
				service.RegisterBookProvider(metadata.NewGoogleBooks())
			},
		},
		"open_library": {
			Name: "open_library",
			Kind: metadataProviderKindBook,
			Register: func(service *metadata.Service) {
				service.RegisterBookProvider(metadata.NewOpenLibrary())
			},
		},
		"douban": {
			Name: "douban",
			Kind: metadataProviderKindBook,
			Register: func(service *metadata.Service) {
				service.RegisterBookProvider(metadata.NewDouban(cfg.Douban.RateLimit))
			},
		},
		"crossref": {
			Name: "crossref",
			Kind: metadataProviderKindPaper,
			Register: func(service *metadata.Service) {
				service.RegisterPaperProvider(metadata.NewCrossRef())
			},
		},
		"semantic_scholar": {
			Name: "semantic_scholar",
			Kind: metadataProviderKindPaper,
			Register: func(service *metadata.Service) {
				service.RegisterPaperProvider(metadata.NewSemanticScholar())
			},
		},
		"arxiv": {
			Name: "arxiv",
			Kind: metadataProviderKindPaper,
			Register: func(service *metadata.Service) {
				service.RegisterPaperProvider(metadata.NewArXiv())
			},
		},
		"bangumi": {
			Name: "bangumi",
			Kind: metadataProviderKindManga,
			Register: func(service *metadata.Service) {
				service.RegisterMangaProvider(metadata.NewBangumi())
			},
		},
		"mangadex": {
			Name: "mangadex",
			Kind: metadataProviderKindManga,
			Register: func(service *metadata.Service) {
				service.RegisterMangaProvider(metadata.NewMangaDex())
			},
		},
	}

	seen := make(map[string]struct{}, len(cfg.Providers))
	providers := make([]metadataProviderSpec, 0, len(cfg.Providers))
	for _, name := range cfg.Providers {
		spec, ok := registry[name]
		if !ok {
			return nil, fmt.Errorf("unknown metadata provider %q", name)
		}
		if _, exists := seen[name]; exists {
			return nil, fmt.Errorf("duplicate metadata provider %q", name)
		}
		seen[name] = struct{}{}
		providers = append(providers, spec)
	}

	return providers, nil
}

func registerConfiguredMetadataProviders(service *metadata.Service, cfg config.MetadataConfig) error {
	providers, err := configuredMetadataProviders(cfg)
	if err != nil {
		return err
	}
	for _, provider := range providers {
		provider.Register(service)
	}
	return nil
}
