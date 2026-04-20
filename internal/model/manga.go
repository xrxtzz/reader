package model

import "github.com/xrxtzz/reader/internal/db"

type MangaSeries struct {
	ID             string  `json:"id"`
	LibraryID      string  `json:"library_id"`
	Title          string  `json:"title"`
	TitleOriginal  string  `json:"title_original,omitempty"`
	Author         string  `json:"author,omitempty"`
	Artist         string  `json:"artist,omitempty"`
	Description    string  `json:"description,omitempty"`
	Status         string  `json:"status,omitempty"`
	CoverPath      string  `json:"-"`
	CoverURL       string  `json:"cover_url,omitempty"`
	BangumiID      string  `json:"bangumi_id,omitempty"`
	MALID          string  `json:"mal_id,omitempty"`
	MangaDexID     string  `json:"mangadex_id,omitempty"`
	MetadataSource string  `json:"metadata_source,omitempty"`
	MetadataLocked bool    `json:"metadata_locked"`
	ChapterCount   int     `json:"chapter_count,omitempty"`
	AddedAt        db.Time `json:"added_at"`
	UpdatedAt      db.Time `json:"updated_at"`
}

type MangaChapter struct {
	ID            string  `json:"id"`
	SeriesID      string  `json:"series_id"`
	Title         string  `json:"title,omitempty"`
	ChapterNumber float64 `json:"chapter_number"`
	VolumeNumber  int     `json:"volume_number,omitempty"`
	SourceType    string  `json:"source_type"`
	SourcePath    string  `json:"-"`
	PageCount     int     `json:"page_count"`
	FileSize      int64   `json:"file_size"`
	SortOrder     int     `json:"sort_order"`
	AddedAt       db.Time `json:"added_at"`
}
