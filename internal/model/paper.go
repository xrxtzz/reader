package model

import "github.com/xrxtzz/reader/internal/db"

type Paper struct {
	ID             string        `json:"id"`
	LibraryID      string        `json:"library_id"`
	Title          string        `json:"title"`
	Abstract       string        `json:"abstract,omitempty"`
	DOI            string        `json:"doi,omitempty"`
	ArxivID        string        `json:"arxiv_id,omitempty"`
	Year           int           `json:"year,omitempty"`
	Venue          string        `json:"venue,omitempty"`
	FilePath       string        `json:"-"`
	FileSize       int64         `json:"file_size"`
	FileHash       string        `json:"-"`
	CoverPath      string        `json:"-"`
	CoverURL       string        `json:"cover_url,omitempty"`
	PageCount      int           `json:"page_count,omitempty"`
	MetadataSource string        `json:"metadata_source,omitempty"`
	MetadataLocked bool          `json:"metadata_locked"`
	Authors        []PaperAuthor `json:"authors,omitempty"`
	AddedAt        db.Time       `json:"added_at"`
	UpdatedAt      db.Time       `json:"updated_at"`
}

type PaperAuthor struct {
	ID          string `json:"id"`
	PaperID     string `json:"paper_id"`
	Name        string `json:"name"`
	Affiliation string `json:"affiliation,omitempty"`
	Position    int    `json:"position"`
}

type PaperCitation struct {
	PaperID         string `json:"paper_id"`
	CitedPaperDOI   string `json:"cited_paper_doi"`
	CitedPaperTitle string `json:"cited_paper_title"`
}
