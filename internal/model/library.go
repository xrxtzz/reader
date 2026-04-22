package model

import (
	"encoding/json"
	"strings"

	"github.com/xrxtzz/reader/internal/db"
)

type LibraryType string
type ImportPolicy string
type ScanMode string

const (
	LibraryTypeBook  LibraryType  = "book"
	LibraryTypeManga LibraryType  = "manga"
	LibraryTypePaper LibraryType  = "paper"
	ImportReference  ImportPolicy = "reference"
	ImportCopy       ImportPolicy = "copy"
	ImportMove       ImportPolicy = "move"
	ImportHardlink   ImportPolicy = "hardlink"
	ScanModeAuto     ScanMode     = "auto"
	ScanModeManual   ScanMode     = "manual"
)

type Library struct {
	ID                    string       `json:"id"`
	Name                  string       `json:"name"`
	Type                  LibraryType  `json:"type"`
	Path                  string       `json:"path"`
	ScanMode              string       `json:"scan_mode"`
	Writable              bool         `json:"writable"`
	ImportPolicy          ImportPolicy `json:"import_policy"`
	MetadataAutoFetch     bool         `json:"metadata_auto_fetch"`
	MetadataProviderOrder []string     `json:"metadata_provider_order"`
	ImageProviderOrder    []string     `json:"image_provider_order"`
	CreatedAt             db.Time      `json:"created_at"`
}

const LibrarySelectColumns = `id, name, type, path, scan_mode, writable, import_policy,
	COALESCE(metadata_auto_fetch, 1), COALESCE(metadata_provider_order, ''), COALESCE(image_provider_order, ''), created_at`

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
