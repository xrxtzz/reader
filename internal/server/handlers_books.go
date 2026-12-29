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

func (s *Server) handleListBooks(w http.ResponseWriter, r *http.Request) {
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

	query := "SELECT id, library_id, title, COALESCE(author,''), COALESCE(publisher,''), COALESCE(isbn,''), COALESCE(description,''), format, file_size, cover_path, COALESCE(page_count,0), COALESCE(publish_date,''), COALESCE(language,''), COALESCE(metadata_source,''), COALESCE(metadata_ref,''), COALESCE(rating_average,0), COALESCE(rating_count,0), COALESCE(metadata_locked,0), added_at, updated_at FROM books"
	countQuery := "SELECT COUNT(*) FROM books"
	args := []interface{}{}
	countArgs := []interface{}{}
	conditions := []string{}

	if libraryID != "" {
		conditions = append(conditions, "library_id = ?")
		args = append(args, libraryID)
		countArgs = append(countArgs, libraryID)
	}
	if format := q.Get("format"); format != "" {
		conditions = append(conditions, "format = ?")
		args = append(args, format)
		countArgs = append(countArgs, format)
	}
	if author := q.Get("author"); author != "" {
		conditions = append(conditions, "author LIKE ?")
		pat := "%" + author + "%"
		args = append(args, pat)
		countArgs = append(countArgs, pat)
	}
	if search := q.Get("search"); search != "" {
		conditions = append(conditions, "title LIKE ?")
		pat := "%" + search + "%"
		args = append(args, pat)
		countArgs = append(countArgs, pat)
	}

	if claims.Role != "admin" {
		conditions = append(conditions, libraryAccessCondition("library_id"))
		args = append(args, claims.UserID)
		countArgs = append(countArgs, claims.UserID)
	}

	if len(conditions) > 0 {
		where := " WHERE " + strings.Join(conditions, " AND ")
		query += where
		countQuery += where
	}

	query += " ORDER BY added_at DESC LIMIT ? OFFSET ?"
	args = append(args, limit, offset)

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list books"})
		return
	}
	defer rows.Close()

	var books []model.Book
	for rows.Next() {
		var b model.Book
		var coverPath sql.NullString
		err := rows.Scan(
			&b.ID, &b.LibraryID, &b.Title, &b.Author, &b.Publisher, &b.ISBN,
			&b.Description, &b.Format, &b.FileSize, &coverPath, &b.PageCount,
			&b.PublishDate, &b.Language, &b.MetadataSource, &b.MetadataRef,
			&b.RatingAverage, &b.RatingCount, &b.MetadataLocked,
			&b.AddedAt, &b.UpdatedAt,
		)
		if err != nil {
			continue
		}
		if coverPath.Valid {
			b.CoverURL = fmt.Sprintf("/api/v1/books/%s/cover", b.ID)
		}
		books = append(books, b)
	}

	if books == nil {
		books = []model.Book{}
	}

	var total int
	s.db.QueryRow(countQuery, countArgs...).Scan(&total)

	writeJSON(w, http.StatusOK, paginatedResponse{
		Data:  books,
		Total: total,
		Page:  page,
		Limit: limit,
	})
}

func (s *Server) handleGetBook(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var b model.Book
	var coverPath sql.NullString
	err := s.db.QueryRow(
		"SELECT id, library_id, title, COALESCE(author,''), COALESCE(publisher,''), COALESCE(isbn,''), COALESCE(description,''), format, file_path, file_size, cover_path, COALESCE(page_count,0), COALESCE(publish_date,''), COALESCE(language,''), COALESCE(metadata_source,''), COALESCE(metadata_ref,''), COALESCE(rating_average,0), COALESCE(rating_count,0), COALESCE(metadata_locked,0), added_at, updated_at FROM books WHERE id = ?",
		id,
	).Scan(
		&b.ID, &b.LibraryID, &b.Title, &b.Author, &b.Publisher, &b.ISBN,
		&b.Description, &b.Format, &b.FilePath, &b.FileSize, &coverPath, &b.PageCount,
		&b.PublishDate, &b.Language, &b.MetadataSource, &b.MetadataRef,
		&b.RatingAverage, &b.RatingCount, &b.MetadataLocked,
		&b.AddedAt, &b.UpdatedAt,
	)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"book not found"})
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, b.LibraryID) {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}
	if coverPath.Valid {
		b.CoverURL = fmt.Sprintf("/api/v1/books/%s/cover", b.ID)
	}

	writeJSON(w, http.StatusOK, b)
}

func (s *Server) handleUpdateBook(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	id := chi.URLParam(r, "id")
	var libraryID string
	if err := s.db.QueryRow("SELECT library_id FROM books WHERE id = ?", id).Scan(&libraryID); err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"book not found"})
		return
	}

	var req struct {
		Title          *string `json:"title"`
		Author         *string `json:"author"`
		Publisher      *string `json:"publisher"`
		ISBN           *string `json:"isbn"`
		Description    *string `json:"description"`
		Language       *string `json:"language"`
		PublishDate    *string `json:"publish_date"`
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
	if req.Author != nil {
		sets = append(sets, "author = ?")
		args = append(args, *req.Author)
	}
	if req.Publisher != nil {
		sets = append(sets, "publisher = ?")
		args = append(args, *req.Publisher)
	}
	if req.ISBN != nil {
		sets = append(sets, "isbn = ?")
		args = append(args, *req.ISBN)
	}
	if req.Description != nil {
		sets = append(sets, "description = ?")
		args = append(args, *req.Description)
	}
	if req.Language != nil {
		sets = append(sets, "language = ?")
		args = append(args, *req.Language)
	}
	if req.PublishDate != nil {
		sets = append(sets, "publish_date = ?")
		args = append(args, *req.PublishDate)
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

	query := "UPDATE books SET " + strings.Join(sets, ", ") + " WHERE id = ?"
	result, err := s.db.Exec(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update book"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"book not found"})
		return
	}

	s.reindexBook(id)
	s.handleGetBook(w, r)
}

func (s *Server) handleBookCover(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var coverPath sql.NullString
	var libraryID string
	err := s.db.QueryRow("SELECT cover_path, library_id FROM books WHERE id = ?", id).Scan(&coverPath, &libraryID)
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

func (s *Server) handleBookFile(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var filePath, title, format, libraryID string
	err := s.db.QueryRow("SELECT file_path, title, format, library_id FROM books WHERE id = ?", id).Scan(&filePath, &title, &format, &libraryID)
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
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.%s"`, title, format))
	http.ServeContent(w, r, title+"."+format, stat.ModTime(), f)
}

// handleBookStream serves the book file inline for in-browser reading (no Content-Disposition download).
func (s *Server) handleBookStream(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var filePath, format, libraryID string
	err := s.db.QueryRow("SELECT file_path, format, library_id FROM books WHERE id = ?", id).Scan(&filePath, &format, &libraryID)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, libraryID) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	contentTypes := map[string]string{
		"epub": "application/epub+zip",
		"pdf":  "application/pdf",
		"mobi": "application/x-mobipocket-ebook",
		"txt":  "text/plain; charset=utf-8",
	}

	f, err := os.Open(filePath)
	if err != nil {
		http.Error(w, "file not found on disk", http.StatusNotFound)
		return
	}
	defer f.Close()

	stat, _ := f.Stat()
	if ct, ok := contentTypes[format]; ok {
		w.Header().Set("Content-Type", ct)
	}
	w.Header().Set("Cache-Control", "private, max-age=3600")
	http.ServeContent(w, r, "", stat.ModTime(), f)
}
