package server

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/model"
)

type metadataProviderOptionResponse struct {
	Name  string `json:"name"`
	Label string `json:"label"`
}

type metadataProviderCatalogEntryResponse struct {
	Type                model.LibraryType                `json:"type"`
	MetadataDownloaders []metadataProviderOptionResponse `json:"metadata_downloaders"`
	ImageFetchers       []metadataProviderOptionResponse `json:"image_fetchers"`
}

type metadataProviderCatalogResponse struct {
	AutoFetchDefault bool                                   `json:"auto_fetch_default"`
	Libraries        []metadataProviderCatalogEntryResponse `json:"libraries"`
}

var metadataProviderLabels = map[string]string{
	"google_books":     "Google Books",
	"open_library":     "Open Library",
	"douban":           "Douban",
	"crossref":         "Crossref",
	"semantic_scholar": "Semantic Scholar",
	"arxiv":            "arXiv",
	"bangumi":          "Bangumi",
	"mangadex":         "MangaDex",
}

func (s *Server) handleListMetadataProviders(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	writeJSON(w, http.StatusOK, metadataProviderCatalogResponse{
		AutoFetchDefault: s.metadataAutoFetchDefault,
		Libraries: []metadataProviderCatalogEntryResponse{
			{
				Type:                model.LibraryTypeBook,
				MetadataDownloaders: metadataProviderOptions(s.availableMetadataProviderNames(model.LibraryTypeBook)),
				ImageFetchers:       metadataProviderOptions(s.availableImageProviderNames(model.LibraryTypeBook)),
			},
			{
				Type:                model.LibraryTypeManga,
				MetadataDownloaders: metadataProviderOptions(s.availableMetadataProviderNames(model.LibraryTypeManga)),
				ImageFetchers:       metadataProviderOptions(s.availableImageProviderNames(model.LibraryTypeManga)),
			},
			{
				Type:                model.LibraryTypePaper,
				MetadataDownloaders: metadataProviderOptions(s.availableMetadataProviderNames(model.LibraryTypePaper)),
				ImageFetchers:       metadataProviderOptions(s.availableImageProviderNames(model.LibraryTypePaper)),
			},
		},
	})
}

func metadataProviderOptions(names []string) []metadataProviderOptionResponse {
	options := make([]metadataProviderOptionResponse, 0, len(names))
	for _, name := range names {
		options = append(options, metadataProviderOptionResponse{
			Name:  name,
			Label: metadataProviderLabel(name),
		})
	}
	return options
}

func metadataProviderLabel(name string) string {
	if label, ok := metadataProviderLabels[name]; ok {
		return label
	}
	parts := strings.Split(strings.TrimSpace(name), "_")
	for i, part := range parts {
		if part == "" {
			continue
		}
		parts[i] = strings.ToUpper(part[:1]) + part[1:]
	}
	return strings.Join(parts, " ")
}

func (s *Server) availableMetadataProviderNames(libraryType model.LibraryType) []string {
	if s.metadata == nil {
		return []string{}
	}

	switch libraryType {
	case model.LibraryTypeBook:
		return append([]string(nil), s.metadata.RegisteredBookProviderNames()...)
	case model.LibraryTypeManga:
		return append([]string(nil), s.metadata.RegisteredMangaProviderNames()...)
	case model.LibraryTypePaper:
		return append([]string(nil), s.metadata.RegisteredPaperProviderNames()...)
	default:
		return []string{}
	}
}

func (s *Server) availableImageProviderNames(libraryType model.LibraryType) []string {
	switch libraryType {
	case model.LibraryTypeBook, model.LibraryTypeManga:
		return s.availableMetadataProviderNames(libraryType)
	default:
		return []string{}
	}
}

func (s *Server) resolveLibraryMetadataPreferences(lib *model.Library) {
	lib.MetadataProviderOrder = s.resolveProviderOrder(lib.MetadataProviderOrder, s.availableMetadataProviderNames(lib.Type))
	lib.ImageProviderOrder = s.resolveProviderOrder(lib.ImageProviderOrder, s.availableImageProviderNames(lib.Type))
}

func (s *Server) resolveProviderOrder(configured []string, available []string) []string {
	if configured == nil {
		if len(available) == 0 {
			return []string{}
		}
		return append([]string{}, available...)
	}

	valid := make([]string, 0, len(configured))
	availableSet := make(map[string]struct{}, len(available))
	for _, name := range available {
		availableSet[name] = struct{}{}
	}

	seen := make(map[string]struct{}, len(configured))
	for _, name := range configured {
		if _, exists := availableSet[name]; !exists {
			continue
		}
		if _, exists := seen[name]; exists {
			continue
		}
		seen[name] = struct{}{}
		valid = append(valid, name)
	}

	return valid
}

func (s *Server) validateProviderOrder(order []string, available []string, fieldName string) ([]string, error) {
	if order == nil {
		return append([]string(nil), available...), nil
	}

	availableSet := make(map[string]struct{}, len(available))
	for _, name := range available {
		availableSet[name] = struct{}{}
	}

	valid := make([]string, 0, len(order))
	seen := make(map[string]struct{}, len(order))
	for _, name := range order {
		if _, exists := seen[name]; exists {
			return nil, fmt.Errorf("%s contains duplicate provider %q", fieldName, name)
		}
		seen[name] = struct{}{}
		if _, ok := availableSet[name]; !ok {
			return nil, fmt.Errorf("%s includes unsupported provider %q", fieldName, name)
		}
		valid = append(valid, name)
	}

	return valid, nil
}
