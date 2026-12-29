package server

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/search"
)

type updateProgressRequest struct {
	Progress   float64 `json:"progress"`
	Position   string  `json:"position"`
	IsFinished bool    `json:"is_finished"`
}

type createBookmarkRequest struct {
	Position string `json:"position"`
	Note     string `json:"note"`
}

func (s *Server) handleGetProgress(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	contentType := chi.URLParam(r, "contentType")
	contentID := chi.URLParam(r, "contentId")
	if !s.requireReadingContentAccess(w, r, contentType, contentID) {
		return
	}

	var p model.ReadingProgress
	err := s.db.QueryRow(
		"SELECT id, user_id, content_type, content_id, progress, position, is_finished, started_at, finished_at, updated_at FROM reading_progress WHERE user_id = ? AND content_type = ? AND content_id = ?",
		claims.UserID, contentType, contentID,
	).Scan(&p.ID, &p.UserID, &p.ContentType, &p.ContentID, &p.Progress, &p.Position, &p.IsFinished, &p.StartedAt, &p.FinishedAt, &p.UpdatedAt)
	if err != nil {
		if err == sql.ErrNoRows {
			writeJSON(w, http.StatusOK, model.ReadingProgress{
				ContentType: contentType,
				ContentID:   contentID,
			})
			return
		}
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to get progress"})
		return
	}

	writeJSON(w, http.StatusOK, p)
}

func (s *Server) handleUpdateProgress(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	contentType := chi.URLParam(r, "contentType")
	contentID := chi.URLParam(r, "contentId")
	if !s.requireReadingContentAccess(w, r, contentType, contentID) {
		return
	}

	var req updateProgressRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	now := db.Now()
	id := uuid.New().String()

	_, err := s.db.Exec(`
		INSERT INTO reading_progress (id, user_id, content_type, content_id, progress, position, is_finished, started_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, content_type, content_id) DO UPDATE SET
			progress = excluded.progress,
			position = excluded.position,
			is_finished = excluded.is_finished,
			finished_at = CASE WHEN excluded.is_finished = 1 AND reading_progress.is_finished = 0 THEN ? ELSE reading_progress.finished_at END,
			updated_at = ?
	`, id, claims.UserID, contentType, contentID, req.Progress, req.Position, req.IsFinished, now, now, now, now)
	if err != nil {
		s.log.Error("failed to update progress", "content_type", contentType, "content_id", contentID, "error", err)
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update progress"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleListBookmarks(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	contentType := chi.URLParam(r, "contentType")
	contentID := chi.URLParam(r, "contentId")
	if !s.requireReadingContentAccess(w, r, contentType, contentID) {
		return
	}

	rows, err := s.db.Query(
		"SELECT id, user_id, content_type, content_id, position, note, created_at FROM bookmarks WHERE user_id = ? AND content_type = ? AND content_id = ? ORDER BY created_at DESC",
		claims.UserID, contentType, contentID,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list bookmarks"})
		return
	}
	defer rows.Close()

	var bookmarks []model.Bookmark
	for rows.Next() {
		var b model.Bookmark
		rows.Scan(&b.ID, &b.UserID, &b.ContentType, &b.ContentID, &b.Position, &b.Note, &b.CreatedAt)
		bookmarks = append(bookmarks, b)
	}
	if bookmarks == nil {
		bookmarks = []model.Bookmark{}
	}

	writeJSON(w, http.StatusOK, bookmarks)
}

func (s *Server) handleCreateBookmark(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	contentType := chi.URLParam(r, "contentType")
	contentID := chi.URLParam(r, "contentId")
	if !s.requireReadingContentAccess(w, r, contentType, contentID) {
		return
	}

	var req createBookmarkRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	bmNow := db.Now()
	bm := model.Bookmark{
		ID:          uuid.New().String(),
		UserID:      claims.UserID,
		ContentType: contentType,
		ContentID:   contentID,
		Position:    req.Position,
		Note:        req.Note,
		CreatedAt:   db.NowTime(),
	}

	_, err := s.db.Exec(
		"INSERT INTO bookmarks (id, user_id, content_type, content_id, position, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
		bm.ID, bm.UserID, bm.ContentType, bm.ContentID, bm.Position, bm.Note, bmNow,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to create bookmark"})
		return
	}

	writeJSON(w, http.StatusCreated, bm)
}

func (s *Server) handleDeleteBookmark(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var contentType, contentID string
	err := s.db.QueryRow("SELECT content_type, content_id FROM bookmarks WHERE id = ? AND user_id = ?", id, claims.UserID).Scan(&contentType, &contentID)
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusNotFound, errorResponse{"bookmark not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to delete bookmark"})
		return
	}
	if !s.requireReadingContentAccess(w, r, contentType, contentID) {
		return
	}

	result, err := s.db.Exec("DELETE FROM bookmarks WHERE id = ? AND user_id = ?", id, claims.UserID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to delete bookmark"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"bookmark not found"})
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleBatchGetProgress(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	contentType := chi.URLParam(r, "contentType")
	ids := strings.Split(r.URL.Query().Get("ids"), ",")
	if _, ok := contentTables[contentType]; !ok {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid content type"})
		return
	}

	if len(ids) == 0 || (len(ids) == 1 && ids[0] == "") {
		writeJSON(w, http.StatusOK, map[string]interface{}{})
		return
	}

	placeholders := make([]string, len(ids))
	args := []interface{}{claims.UserID, contentType}
	for i, id := range ids {
		placeholders[i] = "?"
		args = append(args, strings.TrimSpace(id))
	}

	accessCondition, accessArgs := accessibleContentCondition(claims, contentType, "reading_progress.content_id", true)
	args = append(args, accessArgs...)

	query := fmt.Sprintf(
		"SELECT content_id, progress, position, is_finished FROM reading_progress WHERE user_id = ? AND content_type = ? AND content_id IN (%s) AND %s",
		strings.Join(placeholders, ","), accessCondition,
	)

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to get progress"})
		return
	}
	defer rows.Close()

	result := map[string]model.ReadingProgress{}
	for rows.Next() {
		var p model.ReadingProgress
		rows.Scan(&p.ContentID, &p.Progress, &p.Position, &p.IsFinished)
		p.ContentType = contentType
		result[p.ContentID] = p
	}

	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	q := r.URL.Query().Get("q")
	if q == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"query parameter 'q' is required"})
		return
	}

	docType := r.URL.Query().Get("type") // optional: book, manga, paper
	page := 1
	limit := 20
	if v := r.URL.Query().Get("page"); v != "" {
		fmt.Sscanf(v, "%d", &page)
	}
	if v := r.URL.Query().Get("limit"); v != "" {
		fmt.Sscanf(v, "%d", &limit)
	}
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}

	if s.searchIndex == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"search index not available"})
		return
	}

	var results []search.SearchResult
	var total int
	var err error
	if claims.Role == "admin" {
		results, total, err = s.searchIndex.Search(q, docType, (page-1)*limit, limit)
	} else {
		var allowed []string
		allowed, err = s.accessibleSearchDocs(claims, docType)
		if err == nil {
			results, total, err = s.searchIndex.SearchWithin(q, docType, allowed, (page-1)*limit, limit)
		}
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"search failed"})
		return
	}
	if results == nil {
		results = []search.SearchResult{}
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"query":   q,
		"results": results,
		"total":   total,
		"page":    page,
		"limit":   limit,
	})
}

func (s *Server) accessibleSearchDocs(claims *auth.Claims, docType string) ([]string, error) {
	var docs []string
	for _, contentType := range []string{search.DocTypeBook, search.DocTypeManga, search.DocTypePaper} {
		if docType != "" && docType != contentType {
			continue
		}
		rows, err := s.db.Query(
			"SELECT id FROM "+contentTables[contentType]+" WHERE "+libraryAccessCondition("library_id"),
			claims.UserID,
		)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return nil, err
			}
			docs = append(docs, contentType+":"+id)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}
	return docs, nil
}

func (s *Server) handleOPDSCatalog(w http.ResponseWriter, r *http.Request) {
	username, password, ok := r.BasicAuth()
	if !ok {
		w.Header().Set("WWW-Authenticate", `Basic realm="Reader OPDS"`)
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	user, err := s.auth.ValidateBasicAuth(username, password)
	if err != nil {
		w.Header().Set("WWW-Authenticate", `Basic realm="Reader OPDS"`)
		http.Error(w, "invalid credentials", http.StatusUnauthorized)
		return
	}

	query := "SELECT id, title, author, description, format, isbn, updated_at FROM books"
	var args []any
	if user.Role != "admin" {
		query += " WHERE " + libraryAccessCondition("library_id")
		args = append(args, user.ID)
	}
	query += " ORDER BY title ASC"

	rows, err := s.db.Query(query, args...)
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	type opdsEntry struct {
		ID, Title, Author, Description, Format, ISBN, Updated string
	}

	var entries []opdsEntry
	for rows.Next() {
		var e opdsEntry
		var desc, isbn sql.NullString
		rows.Scan(&e.ID, &e.Title, &e.Author, &desc, &e.Format, &isbn, &e.Updated)
		if desc.Valid {
			e.Description = desc.String
		}
		if isbn.Valid {
			e.ISBN = isbn.String
		}
		entries = append(entries, e)
	}

	w.Header().Set("Content-Type", "application/atom+xml; charset=utf-8")

	xml := `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"
      xmlns:opds="http://opds-spec.org/2010/catalog">
  <id>urn:uuid:reader-opds-catalog</id>
  <title>Reader Library</title>
  <updated>` + time.Now().UTC().Format(time.RFC3339) + `</updated>
  <author><name>Reader</name></author>
`
	for _, e := range entries {
		mimeType := "application/octet-stream"
		switch e.Format {
		case "epub":
			mimeType = "application/epub+zip"
		case "pdf":
			mimeType = "application/pdf"
		case "mobi":
			mimeType = "application/x-mobipocket-ebook"
		}

		xml += `  <entry>
    <id>urn:uuid:` + e.ID + `</id>
    <title>` + xmlEscape(e.Title) + `</title>
    <author><name>` + xmlEscape(e.Author) + `</name></author>
    <updated>` + e.Updated + `</updated>`
		if e.Description != "" {
			xml += `
    <summary>` + xmlEscape(e.Description) + `</summary>`
		}
		if e.ISBN != "" {
			xml += `
    <dc:identifier xmlns:dc="http://purl.org/dc/terms/">urn:isbn:` + e.ISBN + `</dc:identifier>`
		}
		xml += `
    <link rel="http://opds-spec.org/acquisition" href="/api/v1/books/` + e.ID + `/file" type="` + mimeType + `"/>
    <link rel="http://opds-spec.org/image" href="/api/v1/books/` + e.ID + `/cover" type="image/jpeg"/>
  </entry>
`
	}

	xml += `</feed>`
	w.Write([]byte(xml))
}

func xmlEscape(s string) string {
	replacer := strings.NewReplacer(
		"&", "&amp;",
		"<", "&lt;",
		">", "&gt;",
		`"`, "&quot;",
		"'", "&apos;",
	)
	return replacer.Replace(s)
}
