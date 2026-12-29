package server

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/model"
)

func (s *Server) handleListPapers(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	libraryID := q.Get("library")
	page, _ := strconv.Atoi(q.Get("page"))
	limit, _ := strconv.Atoi(q.Get("limit"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 50
	}
	offset := (page - 1) * limit

	query := "SELECT id, library_id, title, COALESCE(abstract,''), COALESCE(doi,''), COALESCE(arxiv_id,''), COALESCE(year,0), COALESCE(venue,''), COALESCE(file_size,0), cover_path, COALESCE(page_count,0), COALESCE(metadata_source,''), COALESCE(metadata_locked,0), added_at, updated_at FROM papers"
	args := []interface{}{}
	conditions := []string{}

	if libraryID != "" {
		conditions = append(conditions, "library_id = ?")
		args = append(args, libraryID)
	}
	if y := q.Get("year"); y != "" {
		if year, err := strconv.Atoi(y); err == nil {
			conditions = append(conditions, "year = ?")
			args = append(args, year)
		}
	}
	if author := q.Get("author"); author != "" {
		conditions = append(conditions, "id IN (SELECT paper_id FROM paper_authors WHERE name LIKE ?)")
		args = append(args, "%"+author+"%")
	}
	if search := q.Get("search"); search != "" {
		conditions = append(conditions, "title LIKE ?")
		args = append(args, "%"+search+"%")
	}
	if claims.Role != "admin" {
		conditions = append(conditions, libraryAccessCondition("library_id"))
		args = append(args, claims.UserID)
	}
	if len(conditions) > 0 {
		query += " WHERE " + strings.Join(conditions, " AND ")
	}

	query += " ORDER BY added_at DESC LIMIT ? OFFSET ?"
	args = append(args, limit, offset)

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list papers"})
		return
	}
	defer rows.Close()

	var papers []model.Paper
	for rows.Next() {
		var p model.Paper
		var coverPath sql.NullString
		err := rows.Scan(
			&p.ID, &p.LibraryID, &p.Title, &p.Abstract, &p.DOI, &p.ArxivID,
			&p.Year, &p.Venue, &p.FileSize, &coverPath, &p.PageCount,
			&p.MetadataSource, &p.MetadataLocked, &p.AddedAt, &p.UpdatedAt,
		)
		if err != nil {
			continue
		}
		if coverPath.Valid {
			p.CoverURL = fmt.Sprintf("/api/v1/papers/%s/cover", p.ID)
		}
		papers = append(papers, p)
	}

	if papers == nil {
		papers = []model.Paper{}
	}

	writeJSON(w, http.StatusOK, papers)
}

func (s *Server) handleGetPaper(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var p model.Paper
	var coverPath sql.NullString
	err := s.db.QueryRow(
		"SELECT id, library_id, title, COALESCE(abstract,''), COALESCE(doi,''), COALESCE(arxiv_id,''), COALESCE(year,0), COALESCE(venue,''), file_path, COALESCE(file_size,0), cover_path, COALESCE(page_count,0), COALESCE(metadata_source,''), COALESCE(metadata_locked,0), added_at, updated_at FROM papers WHERE id = ?",
		id,
	).Scan(
		&p.ID, &p.LibraryID, &p.Title, &p.Abstract, &p.DOI, &p.ArxivID,
		&p.Year, &p.Venue, &p.FilePath, &p.FileSize, &coverPath, &p.PageCount,
		&p.MetadataSource, &p.MetadataLocked, &p.AddedAt, &p.UpdatedAt,
	)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"paper not found"})
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, p.LibraryID) {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}
	if coverPath.Valid {
		p.CoverURL = fmt.Sprintf("/api/v1/papers/%s/cover", p.ID)
	}

	// Load authors
	authRows, err := s.db.Query(
		"SELECT id, paper_id, name, COALESCE(affiliation,''), position FROM paper_authors WHERE paper_id = ? ORDER BY position",
		id,
	)
	if err == nil {
		defer authRows.Close()
		for authRows.Next() {
			var a model.PaperAuthor
			authRows.Scan(&a.ID, &a.PaperID, &a.Name, &a.Affiliation, &a.Position)
			p.Authors = append(p.Authors, a)
		}
	}

	writeJSON(w, http.StatusOK, p)
}

func (s *Server) handleUpdatePaper(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	id := chi.URLParam(r, "id")
	var libraryID string
	if err := s.db.QueryRow("SELECT library_id FROM papers WHERE id = ?", id).Scan(&libraryID); err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"paper not found"})
		return
	}

	var req struct {
		Title          *string `json:"title"`
		Abstract       *string `json:"abstract"`
		DOI            *string `json:"doi"`
		ArxivID        *string `json:"arxiv_id"`
		Year           *int    `json:"year"`
		Venue          *string `json:"venue"`
		MetadataLocked *bool   `json:"metadata_locked"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	sets := []string{}
	args := []interface{}{}

	if req.Title != nil {
		sets = append(sets, "title = ?")
		args = append(args, *req.Title)
	}
	if req.Abstract != nil {
		sets = append(sets, "abstract = ?")
		args = append(args, *req.Abstract)
	}
	if req.DOI != nil {
		sets = append(sets, "doi = ?")
		args = append(args, *req.DOI)
	}
	if req.ArxivID != nil {
		sets = append(sets, "arxiv_id = ?")
		args = append(args, *req.ArxivID)
	}
	if req.Year != nil {
		sets = append(sets, "year = ?")
		args = append(args, *req.Year)
	}
	if req.Venue != nil {
		sets = append(sets, "venue = ?")
		args = append(args, *req.Venue)
	}
	if req.MetadataLocked != nil {
		locked := 0
		if *req.MetadataLocked {
			locked = 1
		}
		sets = append(sets, "metadata_locked = ?")
		args = append(args, locked)
	}

	if len(sets) == 0 {
		writeJSON(w, http.StatusBadRequest, errorResponse{"no fields to update"})
		return
	}

	sets = append(sets, "updated_at = CURRENT_TIMESTAMP")
	args = append(args, id)

	query := "UPDATE papers SET " + strings.Join(sets, ", ") + " WHERE id = ?"
	result, err := s.db.Exec(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update paper"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"paper not found"})
		return
	}

	s.reindexPaper(id)
	s.handleGetPaper(w, r)
}

func (s *Server) handlePaperCover(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var coverPath sql.NullString
	var libraryID string
	err := s.db.QueryRow("SELECT cover_path, library_id FROM papers WHERE id = ?", id).Scan(&coverPath, &libraryID)
	if err != nil || !coverPath.Valid {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, libraryID) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	http.ServeFile(w, r, coverPath.String)
}

func (s *Server) handlePaperFile(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var filePath, title, libraryID string
	err := s.db.QueryRow("SELECT file_path, title, library_id FROM papers WHERE id = ?", id).Scan(&filePath, &title, &libraryID)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, libraryID) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	f, err := os.Open(filePath)
	if err != nil {
		http.Error(w, "file not found on disk", http.StatusNotFound)
		return
	}
	defer f.Close()

	stat, _ := f.Stat()
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.pdf"`, title))
	http.ServeContent(w, r, title+".pdf", stat.ModTime(), f)
}

// handlePaperStream serves the PDF inline for in-browser reading.
func (s *Server) handlePaperStream(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var filePath, libraryID string
	err := s.db.QueryRow("SELECT file_path, library_id FROM papers WHERE id = ?", id).Scan(&filePath, &libraryID)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, libraryID) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	f, err := os.Open(filePath)
	if err != nil {
		http.Error(w, "file not found on disk", http.StatusNotFound)
		return
	}
	defer f.Close()

	stat, _ := f.Stat()
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	http.ServeContent(w, r, "", stat.ModTime(), f)
}

func (s *Server) handlePaperCitations(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var libraryID string
	err := s.db.QueryRow("SELECT library_id FROM papers WHERE id = ?", id).Scan(&libraryID)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"paper not found"})
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, libraryID) {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}

	rows, err := s.db.Query(
		"SELECT cited_paper_doi, cited_paper_title FROM paper_citations WHERE paper_id = ?", id,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list citations"})
		return
	}
	defer rows.Close()

	var citations []model.PaperCitation
	for rows.Next() {
		var c model.PaperCitation
		rows.Scan(&c.CitedPaperDOI, &c.CitedPaperTitle)
		c.PaperID = id
		citations = append(citations, c)
	}
	if citations == nil {
		citations = []model.PaperCitation{}
	}

	writeJSON(w, http.StatusOK, citations)
}
