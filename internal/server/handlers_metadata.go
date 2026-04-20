package server

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
)

func (s *Server) handleRefreshBookMetadata(w http.ResponseWriter, r *http.Request) {
	if s.metadata == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"metadata service not configured"})
		return
	}

	id := chi.URLParam(r, "id")
	var title, isbn string
	var locked int
	err := s.db.QueryRow("SELECT title, isbn, metadata_locked FROM books WHERE id = ?", id).Scan(&title, &isbn, &locked)
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusNotFound, errorResponse{"book not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"database error"})
		return
	}
	if locked == 1 {
		writeJSON(w, http.StatusConflict, errorResponse{"metadata is locked"})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	meta, err := s.metadata.FetchBookMetadata(ctx, isbn, title)
	if err != nil || meta == nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"no metadata found"})
		return
	}

	_, err = s.db.Exec(`UPDATE books SET
		title = CASE WHEN ? != '' THEN ? ELSE title END,
		author = CASE WHEN ? != '' THEN ? ELSE author END,
		publisher = CASE WHEN ? != '' THEN ? ELSE publisher END,
		isbn = CASE WHEN ? != '' THEN ? ELSE isbn END,
		description = CASE WHEN ? != '' THEN ? ELSE description END,
		language = CASE WHEN ? != '' THEN ? ELSE language END,
		publish_date = CASE WHEN ? != '' THEN ? ELSE publish_date END,
		metadata_source = ?,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, meta.Title,
		meta.Author, meta.Author,
		meta.Publisher, meta.Publisher,
		meta.ISBN, meta.ISBN,
		meta.Description, meta.Description,
		meta.Language, meta.Language,
		meta.PublishDate, meta.PublishDate,
		meta.Source, db.Now(), id,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update metadata"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"source": meta.Source,
		"title":  meta.Title,
		"author": meta.Author,
	})
}

func (s *Server) handleRefreshMangaMetadata(w http.ResponseWriter, r *http.Request) {
	if s.metadata == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"metadata service not configured"})
		return
	}

	id := chi.URLParam(r, "id")
	var title, bangumiID, mangadexID sql.NullString
	var locked int
	err := s.db.QueryRow("SELECT title, bangumi_id, mangadex_id, metadata_locked FROM manga_series WHERE id = ?", id).
		Scan(&title, &bangumiID, &mangadexID, &locked)
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusNotFound, errorResponse{"manga not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"database error"})
		return
	}
	if locked == 1 {
		writeJSON(w, http.StatusConflict, errorResponse{"metadata is locked"})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	meta, err := s.metadata.FetchMangaMetadata(ctx, title.String, bangumiID.String, mangadexID.String)
	if err != nil || meta == nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"no metadata found"})
		return
	}

	_, err = s.db.Exec(`UPDATE manga_series SET
		title = CASE WHEN ? != '' THEN ? ELSE title END,
		title_original = CASE WHEN ? != '' THEN ? ELSE title_original END,
		author = CASE WHEN ? != '' THEN ? ELSE author END,
		artist = CASE WHEN ? != '' THEN ? ELSE artist END,
		description = CASE WHEN ? != '' THEN ? ELSE description END,
		status = CASE WHEN ? != '' THEN ? ELSE status END,
		metadata_source = ?,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, meta.Title,
		meta.TitleOriginal, meta.TitleOriginal,
		meta.Author, meta.Author,
		meta.Artist, meta.Artist,
		meta.Description, meta.Description,
		meta.Status, meta.Status,
		meta.Source, db.Now(), id,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update metadata"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"source": meta.Source,
		"title":  meta.Title,
	})
}

func (s *Server) handleRefreshPaperMetadata(w http.ResponseWriter, r *http.Request) {
	if s.metadata == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"metadata service not configured"})
		return
	}

	id := chi.URLParam(r, "id")
	var title string
	var doi sql.NullString
	var locked int
	err := s.db.QueryRow("SELECT title, doi, metadata_locked FROM papers WHERE id = ?", id).Scan(&title, &doi, &locked)
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusNotFound, errorResponse{"paper not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"database error"})
		return
	}
	if locked == 1 {
		writeJSON(w, http.StatusConflict, errorResponse{"metadata is locked"})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	meta, err := s.metadata.FetchPaperMetadata(ctx, doi.String, title)
	if err != nil || meta == nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"no metadata found"})
		return
	}

	_, err = s.db.Exec(`UPDATE papers SET
		title = CASE WHEN ? != '' THEN ? ELSE title END,
		abstract = CASE WHEN ? != '' THEN ? ELSE abstract END,
		doi = CASE WHEN ? != '' THEN ? ELSE doi END,
		arxiv_id = CASE WHEN ? != '' THEN ? ELSE arxiv_id END,
		year = CASE WHEN ? > 0 THEN ? ELSE year END,
		venue = CASE WHEN ? != '' THEN ? ELSE venue END,
		metadata_source = ?,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, meta.Title,
		meta.Abstract, meta.Abstract,
		meta.DOI, meta.DOI,
		meta.ArxivID, meta.ArxivID,
		meta.Year, meta.Year,
		meta.Venue, meta.Venue,
		meta.Source, db.Now(), id,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update metadata"})
		return
	}

	// Update authors if present
	if len(meta.Authors) > 0 {
		s.db.Exec("DELETE FROM paper_authors WHERE paper_id = ?", id)
		for i, a := range meta.Authors {
			s.db.Exec("INSERT INTO paper_authors (id, paper_id, name, affiliation, position) VALUES (?, ?, ?, ?, ?)",
				uuid.New().String(), id, a.Name, a.Affiliation, i)
		}
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"source": meta.Source,
		"title":  meta.Title,
	})
}
