package model

import "github.com/xrxtzz/reader/internal/db"

type LibraryType string

const (
	LibraryTypeBook  LibraryType = "book"
	LibraryTypeManga LibraryType = "manga"
	LibraryTypePaper LibraryType = "paper"
)

type Library struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	Type      LibraryType `json:"type"`
	Path      string      `json:"path"`
	ScanMode  string      `json:"scan_mode"`
	CreatedAt db.Time     `json:"created_at"`
}
