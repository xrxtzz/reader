package model

import (
	"encoding/json"
	"strings"

	"github.com/xrxtzz/reader/internal/db"
)

type LibraryType string
type ImportPolicy string
type ScanMode string
type LibraryVisibility string
type MetadataApplyPolicy string

const (
	LibraryTypeBook                LibraryType         = "book"
	LibraryTypeManga               LibraryType         = "manga"
	LibraryTypePaper               LibraryType         = "paper"
	ImportReference                ImportPolicy        = "reference"
	ImportCopy                     ImportPolicy        = "copy"
	ImportMove                     ImportPolicy        = "move"
	ImportHardlink                 ImportPolicy        = "hardlink"
	ScanModeAuto                   ScanMode            = "auto"
	ScanModeManual                 ScanMode            = "manual"
	LibraryVisibilityPublic        LibraryVisibility   = "public"
	LibraryVisibilityPrivate       LibraryVisibility   = "private"
	MetadataApplyOverwriteUnlocked MetadataApplyPolicy = "overwrite_unlocked"
	MetadataApplyFillMissing       MetadataApplyPolicy = "fill_missing"
)

type Library struct {
	ID                    string              `json:"id"`
	Name                  string              `json:"name"`
	Type                  LibraryType         `json:"type"`
	Path                  string              `json:"path,omitempty"`
	Sources               []LibrarySource     `json:"sources,omitempty"`
	Visibility            LibraryVisibility   `json:"visibility"`
	AccessUserIDs         []string            `json:"access_user_ids,omitempty"`
	ScanMode              string              `json:"scan_mode"`
	Writable              bool                `json:"writable"`
	ImportPolicy          ImportPolicy        `json:"import_policy"`
	MetadataAutoFetch     bool                `json:"metadata_auto_fetch"`
	MetadataProviderOrder []string            `json:"metadata_provider_order"`
	ImageProviderOrder    []string            `json:"image_provider_order"`
	MetadataApplyPolicy   MetadataApplyPolicy `json:"metadata_apply_policy"`
	CreatedAt             db.Time             `json:"created_at"`
}

type LibrarySource struct {
	ID           string       `json:"id"`
	LibraryID    string       `json:"library_id"`
	Path         string       `json:"path"`
	Mode         string       `json:"mode"`
	Writable     bool         `json:"writable"`
	ImportPolicy ImportPolicy `json:"import_policy"`
	WatchEnabled bool         `json:"watch_enabled"`
	IsPrimary    bool         `json:"is_primary"`
	CreatedAt    db.Time      `json:"created_at"`
	UpdatedAt    db.Time      `json:"updated_at"`
}

const LibrarySelectColumns = `id, name, type, path, scan_mode, writable, import_policy,
	COALESCE(metadata_auto_fetch, 1), COALESCE(metadata_provider_order, ''), COALESCE(image_provider_order, ''),
	COALESCE(visibility, 'public'), COALESCE(metadata_apply_policy, 'overwrite_unlocked'), created_at`

type libraryRowScanner interface {
	Scan(dest ...any) error
}

func ScanLibraryRow(scanner libraryRowScanner) (Library, error) {
	var lib Library
	var metadataProvidersRaw string
	var imageProvidersRaw string
	if err := scanner.Scan(
		&lib.ID,
		&lib.Name,
		&lib.Type,
		&lib.Path,
		&lib.ScanMode,
		&lib.Writable,
		&lib.ImportPolicy,
		&lib.MetadataAutoFetch,
		&metadataProvidersRaw,
		&imageProvidersRaw,
		&lib.Visibility,
		&lib.MetadataApplyPolicy,
		&lib.CreatedAt,
	); err != nil {
		return Library{}, err
	}

	metadataProviders, err := DecodeProviderOrder(metadataProvidersRaw)
	if err != nil {
		return Library{}, err
	}
	imageProviders, err := DecodeProviderOrder(imageProvidersRaw)
	if err != nil {
		return Library{}, err
	}
	lib.MetadataProviderOrder = metadataProviders
	lib.ImageProviderOrder = imageProviders
	if lib.Visibility == "" {
		lib.Visibility = LibraryVisibilityPublic
	}
	if lib.MetadataApplyPolicy == "" {
		lib.MetadataApplyPolicy = MetadataApplyOverwriteUnlocked
	}
	return lib, nil
}

func EncodeProviderOrder(order []string) (string, error) {
	if order == nil {
		return "", nil
	}
	data, err := json.Marshal(order)
	if err != nil {
		return "", err
	}
	return string(data), nil
}

func DecodeProviderOrder(raw string) ([]string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}

	var order []string
	if err := json.Unmarshal([]byte(raw), &order); err != nil {
		return nil, err
	}
	if order == nil {
		return []string{}, nil
	}
	return order, nil
}

func ValidImportPolicy(policy ImportPolicy) bool {
	switch policy {
	case ImportReference, ImportCopy, ImportMove, ImportHardlink:
		return true
	default:
		return false
	}
}

func ValidScanMode(mode ScanMode) bool {
	switch mode {
	case ScanModeAuto, ScanModeManual:
		return true
	default:
		return false
	}
}

func ValidLibraryType(libraryType LibraryType) bool {
	switch libraryType {
	case LibraryTypeBook, LibraryTypeManga, LibraryTypePaper:
		return true
	default:
		return false
	}
}

func ValidLibraryVisibility(visibility LibraryVisibility) bool {
	switch visibility {
	case LibraryVisibilityPublic, LibraryVisibilityPrivate:
		return true
	default:
		return false
	}
}

func ValidMetadataApplyPolicy(policy MetadataApplyPolicy) bool {
	switch policy {
	case MetadataApplyOverwriteUnlocked, MetadataApplyFillMissing:
		return true
	default:
		return false
	}
}
