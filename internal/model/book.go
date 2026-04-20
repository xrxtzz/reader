package model

import "github.com/xrxtzz/reader/internal/db"

type Book struct {
	ID             string  `json:"id"`
	LibraryID      string  `json:"library_id"`
	Title          string  `json:"title"`
	Author         string  `json:"author,omitempty"`
	Publisher      string  `json:"publisher,omitempty"`
	ISBN           string  `json:"isbn,omitempty"`
	Description    string  `json:"description,omitempty"`
	Format         string  `json:"format"`
	FilePath       string  `json:"-"`
	FileSize       int64   `json:"file_size"`
	FileHash       string  `json:"-"`
	CoverPath      string  `json:"-"`
	CoverURL       string  `json:"cover_url,omitempty"`
	PageCount      int     `json:"page_count,omitempty"`
	PublishDate    string  `json:"publish_date,omitempty"`
	Language       string  `json:"language,omitempty"`
	MetadataSource string  `json:"metadata_source,omitempty"`
	MetadataLocked bool    `json:"metadata_locked"`
	AddedAt        db.Time `json:"added_at"`
	UpdatedAt      db.Time `json:"updated_at"`
}
