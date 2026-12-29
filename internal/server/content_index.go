package server

import (
	"database/sql"

	"github.com/xrxtzz/reader/internal/search"
)

func (s *Server) reindexBook(id string) {
	if s.searchIndex == nil {
		return
	}

	var title, author, description, isbn string
	err := s.db.QueryRow(
		"SELECT title, COALESCE(author,''), COALESCE(description,''), COALESCE(isbn,'') FROM books WHERE id = ?",
		id,
	).Scan(&title, &author, &description, &isbn)
	if err != nil {
		if err != sql.ErrNoRows && s.log != nil {
			s.log.Warn("reindex book failed to load content", "id", id, "error", err)
		}
		return
	}

	if err := s.searchIndex.IndexDoc(search.SearchDoc{
		ID:          id,
		Type:        search.DocTypeBook,
		Title:       title,
		Author:      author,
		Description: description,
		ISBN:        isbn,
	}); err != nil && s.log != nil {
		s.log.Warn("reindex book failed", "id", id, "error", err)
	}
}

func (s *Server) reindexManga(id string) {
	if s.searchIndex == nil {
		return
	}

	var title, author, artist, description string
	err := s.db.QueryRow(
		"SELECT title, COALESCE(author,''), COALESCE(artist,''), COALESCE(description,'') FROM manga_series WHERE id = ?",
		id,
	).Scan(&title, &author, &artist, &description)
	if err != nil {
		if err != sql.ErrNoRows && s.log != nil {
			s.log.Warn("reindex manga failed to load content", "id", id, "error", err)
		}
		return
	}
	if author == "" {
		author = artist
	}

	if err := s.searchIndex.IndexDoc(search.SearchDoc{
		ID:          id,
		Type:        search.DocTypeManga,
		Title:       title,
		Author:      author,
		Description: description,
	}); err != nil && s.log != nil {
		s.log.Warn("reindex manga failed", "id", id, "error", err)
	}
}

func (s *Server) reindexPaper(id string) {
	if s.searchIndex == nil {
		return
	}

	var title, abstract, doi string
	err := s.db.QueryRow(
		"SELECT title, COALESCE(abstract,''), COALESCE(doi,'') FROM papers WHERE id = ?",
		id,
	).Scan(&title, &abstract, &doi)
	if err != nil {
		if err != sql.ErrNoRows && s.log != nil {
			s.log.Warn("reindex paper failed to load content", "id", id, "error", err)
		}
		return
	}

	rows, err := s.db.Query("SELECT name FROM paper_authors WHERE paper_id = ? ORDER BY position", id)
	author := ""
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var name string
			if err := rows.Scan(&name); err == nil {
				if author != "" {
					author += " "
				}
				author += name
			}
		}
	}

	if err := s.searchIndex.IndexDoc(search.SearchDoc{
		ID:          id,
		Type:        search.DocTypePaper,
		Title:       title,
		Author:      author,
		Description: abstract,
		DOI:         doi,
	}); err != nil && s.log != nil {
		s.log.Warn("reindex paper failed", "id", id, "error", err)
	}
}
