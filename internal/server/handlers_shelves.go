package server

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
)

type shelfResponse struct {
	ID          string `json:"id"`
	UserID      string `json:"user_id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	IsPublic    bool   `json:"is_public"`
	CreatedAt   string `json:"created_at"`
}

type shelfItemResponse struct {
	ContentType string `json:"content_type"`
	ContentID   string `json:"content_id"`
	Position    int    `json:"position"`
}

func (s *Server) handleListShelves(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())

	rows, err := s.db.Query(
		"SELECT id, user_id, name, description, is_public, created_at FROM shelves WHERE user_id = ? OR is_public = 1 ORDER BY created_at DESC",
		claims.UserID,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list shelves"})
		return
	}
	defer rows.Close()

	var shelves []shelfResponse
	for rows.Next() {
		var sh shelfResponse
		var desc *string
		var isPublic int
		rows.Scan(&sh.ID, &sh.UserID, &sh.Name, &desc, &isPublic, &sh.CreatedAt)
		if desc != nil {
			sh.Description = *desc
		}
		sh.IsPublic = isPublic == 1
		shelves = append(shelves, sh)
	}
	if shelves == nil {
		shelves = []shelfResponse{}
	}

	writeJSON(w, http.StatusOK, shelves)
}

func (s *Server) handleCreateShelf(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())

	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		IsPublic    bool   `json:"is_public"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"name is required"})
		return
	}

	isPublic := 0
	if req.IsPublic {
		isPublic = 1
	}

	sh := shelfResponse{
		ID:          uuid.New().String(),
		UserID:      claims.UserID,
		Name:        req.Name,
		Description: req.Description,
		IsPublic:    req.IsPublic,
		CreatedAt:   time.Now().Format(time.RFC3339),
	}

	_, err := s.db.Exec(
		"INSERT INTO shelves (id, user_id, name, description, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		sh.ID, sh.UserID, sh.Name, sh.Description, isPublic, sh.CreatedAt,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to create shelf"})
		return
	}

	writeJSON(w, http.StatusCreated, sh)
}

func (s *Server) handleGetShelf(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var sh shelfResponse
	var desc *string
	var isPublic int
	err := s.db.QueryRow(
		"SELECT id, user_id, name, description, is_public, created_at FROM shelves WHERE id = ?", id,
	).Scan(&sh.ID, &sh.UserID, &sh.Name, &desc, &isPublic, &sh.CreatedAt)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"shelf not found"})
		return
	}
	if desc != nil {
		sh.Description = *desc
	}
	sh.IsPublic = isPublic == 1
	if !sh.IsPublic && sh.UserID != claims.UserID && claims.Role != "admin" {
		writeJSON(w, http.StatusNotFound, errorResponse{"shelf not found"})
		return
	}

	itemRows, err := s.db.Query(
		"SELECT content_type, content_id, position FROM shelf_items WHERE shelf_id = ? ORDER BY position ASC",
		id,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to get shelf items"})
		return
	}
	var stored []shelfItemResponse
	for itemRows.Next() {
		var item shelfItemResponse
		if err := itemRows.Scan(&item.ContentType, &item.ContentID, &item.Position); err != nil {
			itemRows.Close()
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to get shelf items"})
			return
		}
		stored = append(stored, item)
	}
	err = itemRows.Err()
	itemRows.Close()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to get shelf items"})
		return
	}

	items := make([]shelfItemResponse, 0, len(stored))
	for _, item := range stored {
		allowed, err := s.canAccessContent(claims, item.ContentType, item.ContentID)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to get shelf items"})
			return
		}
		if allowed {
			items = append(items, item)
		}
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"shelf": sh,
		"items": items,
	})
}

func (s *Server) handleUpdateShelf(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var ownerID string
	if err := s.db.QueryRow("SELECT user_id FROM shelves WHERE id = ?", id).Scan(&ownerID); err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"shelf not found"})
		return
	}
	if ownerID != claims.UserID && claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}

	var req struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
		IsPublic    *bool   `json:"is_public"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	if req.Name != nil {
		s.db.Exec("UPDATE shelves SET name = ? WHERE id = ?", *req.Name, id)
	}
	if req.Description != nil {
		s.db.Exec("UPDATE shelves SET description = ? WHERE id = ?", *req.Description, id)
	}
	if req.IsPublic != nil {
		v := 0
		if *req.IsPublic {
			v = 1
		}
		s.db.Exec("UPDATE shelves SET is_public = ? WHERE id = ?", v, id)
	}

	s.handleGetShelf(w, r)
}

func (s *Server) handleDeleteShelf(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var ownerID string
	if err := s.db.QueryRow("SELECT user_id FROM shelves WHERE id = ?", id).Scan(&ownerID); err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"shelf not found"})
		return
	}
	if ownerID != claims.UserID && claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}

	s.db.Exec("DELETE FROM shelves WHERE id = ?", id)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAddShelfItem(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var ownerID string
	if err := s.db.QueryRow("SELECT user_id FROM shelves WHERE id = ?", id).Scan(&ownerID); err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"shelf not found"})
		return
	}
	if ownerID != claims.UserID && claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}

	var req struct {
		ContentType string `json:"content_type"`
		ContentID   string `json:"content_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ContentType == "" || req.ContentID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"content_type and content_id are required"})
		return
	}
	if !s.requireContentAccess(w, r, req.ContentType, req.ContentID) {
		return
	}

	var maxPos int
	s.db.QueryRow("SELECT COALESCE(MAX(position), 0) FROM shelf_items WHERE shelf_id = ?", id).Scan(&maxPos)

	_, err := s.db.Exec(
		"INSERT OR IGNORE INTO shelf_items (shelf_id, content_type, content_id, position) VALUES (?, ?, ?, ?)",
		id, req.ContentType, req.ContentID, maxPos+1,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to add item"})
		return
	}

	writeJSON(w, http.StatusCreated, map[string]string{"status": "ok"})
}

func (s *Server) handleRemoveShelfItem(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	shelfID := chi.URLParam(r, "id")
	contentType := chi.URLParam(r, "contentType")
	contentID := chi.URLParam(r, "contentId")

	var ownerID string
	if err := s.db.QueryRow("SELECT user_id FROM shelves WHERE id = ?", shelfID).Scan(&ownerID); err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"shelf not found"})
		return
	}
	if ownerID != claims.UserID && claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}

	s.db.Exec(
		"DELETE FROM shelf_items WHERE shelf_id = ? AND content_type = ? AND content_id = ?",
		shelfID, contentType, contentID,
	)
	w.WriteHeader(http.StatusNoContent)
}
