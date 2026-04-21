package model

import "github.com/xrxtzz/reader/internal/db"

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
	ID           string       `json:"id"`
	Name         string       `json:"name"`
	Type         LibraryType  `json:"type"`
	Path         string       `json:"path"`
	ScanMode     string       `json:"scan_mode"`
	Writable     bool         `json:"writable"`
	ImportPolicy ImportPolicy `json:"import_policy"`
	CreatedAt    db.Time      `json:"created_at"`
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
