package server

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
)

type tagResponse struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

func (s *Server) handleListTags(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query("SELECT id, name FROM tags ORDER BY name ASC")
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list tags"})
		return
	}
	defer rows.Close()

	var tags []tagResponse
	for rows.Next() {
		var t tagResponse
		rows.Scan(&t.ID, &t.Name)
		tags = append(tags, t)
	}
	if tags == nil {
		tags = []tagResponse{}
	}

	writeJSON(w, http.StatusOK, tags)
}

func (s *Server) handleCreateTag(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name string `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"name is required"})
		return
	}

	id := uuid.New().String()
	_, err := s.db.Exec("INSERT INTO tags (id, name) VALUES (?, ?)", id, req.Name)
	if err != nil {
		writeJSON(w, http.StatusConflict, errorResponse{"tag already exists"})
		return
	}

	writeJSON(w, http.StatusCreated, tagResponse{ID: id, Name: req.Name})
}

func (s *Server) handleDeleteTag(w http.ResponseWriter, r *http.Request) {
	if auth.UserFromContext(r.Context()).Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	id := chi.URLParam(r, "id")
	result, err := s.db.Exec("DELETE FROM tags WHERE id = ?", id)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to delete tag"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"tag not found"})
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleTagContent(w http.ResponseWriter, r *http.Request) {
	contentType := chi.URLParam(r, "contentType")
	contentID := chi.URLParam(r, "contentId")

	var table, fkCol string
	switch contentType {
	case "book":
		table, fkCol = "book_tags", "book_id"
	case "manga":
		table, fkCol = "manga_tags", "series_id"
	case "paper":
		table, fkCol = "paper_tags", "paper_id"
	default:
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid content type"})
		return
	}
	if !s.requireContentAccess(w, r, contentType, contentID) {
		return
	}

	var req struct {
		TagID string `json:"tag_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.TagID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"tag_id is required"})
		return
	}

	_, err := s.db.Exec(
		"INSERT OR IGNORE INTO "+table+" ("+fkCol+", tag_id) VALUES (?, ?)",
		contentID, req.TagID,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to tag content"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleUntagContent(w http.ResponseWriter, r *http.Request) {
	contentType := chi.URLParam(r, "contentType")
	contentID := chi.URLParam(r, "contentId")
	tagID := chi.URLParam(r, "tagId")

	var table, fkCol string
	switch contentType {
	case "book":
		table, fkCol = "book_tags", "book_id"
	case "manga":
		table, fkCol = "manga_tags", "series_id"
	case "paper":
		table, fkCol = "paper_tags", "paper_id"
	default:
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid content type"})
		return
	}
	if !s.requireContentAccess(w, r, contentType, contentID) {
		return
	}

	s.db.Exec("DELETE FROM "+table+" WHERE "+fkCol+" = ? AND tag_id = ?", contentID, tagID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleGetContentTags(w http.ResponseWriter, r *http.Request) {
	contentType := chi.URLParam(r, "contentType")
	contentID := chi.URLParam(r, "contentId")

	var table, fkCol string
	switch contentType {
	case "book":
		table, fkCol = "book_tags", "book_id"
	case "manga":
		table, fkCol = "manga_tags", "series_id"
	case "paper":
		table, fkCol = "paper_tags", "paper_id"
	default:
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid content type"})
		return
	}
	if !s.requireContentAccess(w, r, contentType, contentID) {
		return
	}

	rows, err := s.db.Query(
		"SELECT t.id, t.name FROM tags t JOIN "+table+" ct ON ct.tag_id = t.id WHERE ct."+fkCol+" = ? ORDER BY t.name",
		contentID,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to get tags"})
		return
	}
	defer rows.Close()

	var tags []tagResponse
	for rows.Next() {
		var t tagResponse
		rows.Scan(&t.ID, &t.Name)
		tags = append(tags, t)
	}
	if tags == nil {
		tags = []tagResponse{}
	}

	writeJSON(w, http.StatusOK, tags)
}
