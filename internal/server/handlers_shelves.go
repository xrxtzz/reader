package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/xrxtzz/reader/internal/auth"
)

// v1 shelf routes are a compatibility surface over the Collection-scoped model.

type shelfResponse struct {
	ID          string `json:"id"`
	UserID      string `json:"user_id"`
	LibraryID   string `json:"library_id"`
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

func toShelfResponse(sh shelfResource) shelfResponse {
	return shelfResponse{
		ID:          sh.ID,
		UserID:      sh.OwnerUserID,
		LibraryID:   sh.CollectionID,
		Name:        sh.Name,
		Description: sh.Description,
		IsPublic:    sh.Visibility == shelfMembers,
		CreatedAt:   sh.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func (s *Server) writeV1OrgError(w http.ResponseWriter, err error) {
	oe := asOrgError(err)
	if oe.status >= 500 {
		s.log.Error("organization request failed", "error", err)
	}
	writeJSON(w, oe.status, errorResponse{oe.message})
}

func legacyVisibility(isPublic bool) string {
	if isPublic {
		return shelfMembers
	}
	return shelfPrivate
}

func (s *Server) handleListShelves(w http.ResponseWriter, r *http.Request) {
	shelves, err := s.listShelves(auth.UserFromContext(r.Context()), r.URL.Query().Get("library_id"))
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	out := make([]shelfResponse, 0, len(shelves))
	for _, sh := range shelves {
		out = append(out, toShelfResponse(sh))
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateShelf(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	var req struct {
		LibraryID   string `json:"library_id"`
		Name        string `json:"name"`
		Description string `json:"description"`
		IsPublic    bool   `json:"is_public"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}
	if req.LibraryID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"library_id is required"})
		return
	}
	if err := s.requireCollection(claims, req.LibraryID); err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	sh, err := s.createShelf(claims, req.LibraryID, req.Name, req.Description, legacyVisibility(req.IsPublic))
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, toShelfResponse(sh))
}

func (s *Server) writeV1ShelfDetail(w http.ResponseWriter, sh shelfResource) {
	rows, err := shelfItemRows(s.db, sh.ID)
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	items := make([]shelfItemResponse, 0, len(rows))
	for _, row := range rows {
		items = append(items, shelfItemResponse{ContentType: row.ref.Type, ContentID: row.ref.ID, Position: row.position})
	}
	writeJSON(w, http.StatusOK, map[string]any{"shelf": toShelfResponse(sh), "items": items})
}

func (s *Server) handleGetShelf(w http.ResponseWriter, r *http.Request) {
	sh, err := s.getShelf(auth.UserFromContext(r.Context()), "", chi.URLParam(r, "id"))
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	s.writeV1ShelfDetail(w, sh)
}

func (s *Server) handleUpdateShelf(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	sh, err := s.ownedShelf(claims, "", chi.URLParam(r, "id"))
	if err != nil {
		s.writeV1OrgError(w, err)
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
	var visibility *string
	if req.IsPublic != nil {
		v := legacyVisibility(*req.IsPublic)
		visibility = &v
	}
	updated, err := s.updateShelf(claims, sh, req.Name, req.Description, visibility)
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	s.writeV1ShelfDetail(w, updated)
}

func (s *Server) handleDeleteShelf(w http.ResponseWriter, r *http.Request) {
	sh, err := s.ownedShelf(auth.UserFromContext(r.Context()), "", chi.URLParam(r, "id"))
	if err == nil {
		err = s.deleteShelf(sh)
	}
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAddShelfItem(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	sh, err := s.ownedShelf(claims, "", chi.URLParam(r, "id"))
	if err != nil {
		s.writeV1OrgError(w, err)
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
	err = s.addShelfItem(claims, sh, catalogItemRef{Type: req.ContentType, ID: req.ContentID}, nil)
	var oe *orgError
	if err != nil && !(errors.As(err, &oe) && oe.code == "already_exists") {
		s.writeV1OrgError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, actionOK)
}

func (s *Server) handleRemoveShelfItem(w http.ResponseWriter, r *http.Request) {
	sh, err := s.ownedShelf(auth.UserFromContext(r.Context()), "", chi.URLParam(r, "id"))
	if err == nil {
		err = s.removeShelfItem(sh, catalogItemRef{Type: chi.URLParam(r, "contentType"), ID: chi.URLParam(r, "contentId")})
		if err != nil && asOrgError(err).status == http.StatusNotFound {
			err = nil
		}
	}
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
