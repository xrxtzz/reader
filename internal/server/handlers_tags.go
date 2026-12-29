package server

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/xrxtzz/reader/internal/auth"
)

// v1 tag routes are a compatibility surface over the Collection-scoped model.

type tagResponse struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	LibraryID string `json:"library_id"`
	Scope     string `json:"scope"`
}

func toTagResponse(t tagResource) tagResponse {
	return tagResponse{ID: t.ID, Name: t.Name, LibraryID: t.CollectionID, Scope: t.Scope}
}

func (s *Server) handleListTags(w http.ResponseWriter, r *http.Request) {
	tags, err := s.listTags(auth.UserFromContext(r.Context()), r.URL.Query().Get("library_id"), "")
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	out := make([]tagResponse, 0, len(tags))
	for _, t := range tags {
		out = append(out, toTagResponse(t))
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateTag(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	var req struct {
		LibraryID string `json:"library_id"`
		Name      string `json:"name"`
		Scope     string `json:"scope"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}
	if req.LibraryID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"library_id is required"})
		return
	}
	if req.Scope == "" {
		req.Scope = tagPersonal
	}
	if err := s.requireCollection(claims, req.LibraryID); err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	t, err := s.createTag(claims, req.LibraryID, req.Scope, req.Name)
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, toTagResponse(t))
}

func (s *Server) handleDeleteTag(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	t, err := s.getTag(claims, "", chi.URLParam(r, "id"))
	if err == nil {
		err = s.deleteTag(claims, t)
	}
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) legacyItem(r *http.Request) (catalogItemRef, string, error) {
	item := catalogItemRef{Type: chi.URLParam(r, "contentType"), ID: chi.URLParam(r, "contentId")}
	if _, ok := contentTables[item.Type]; !ok {
		return item, "", badRequest("invalid content type")
	}
	collectionID, err := contentLibraryID(s.db, item.Type, item.ID)
	if err != nil {
		return item, "", notFound("content")
	}
	if !s.claimsCanAccessLibrary(auth.UserFromContext(r.Context()), collectionID) {
		return item, "", forbidden("forbidden")
	}
	return item, collectionID, nil
}

func (s *Server) handleTagContent(w http.ResponseWriter, r *http.Request) {
	item, collectionID, err := s.legacyItem(r)
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	var req struct {
		TagID string `json:"tag_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.TagID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"tag_id is required"})
		return
	}
	if _, err := s.assignTag(auth.UserFromContext(r.Context()), collectionID, item, req.TagID); err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, actionOK)
}

func (s *Server) handleUntagContent(w http.ResponseWriter, r *http.Request) {
	item, collectionID, err := s.legacyItem(r)
	if err == nil {
		err = s.unassignTag(auth.UserFromContext(r.Context()), collectionID, item, chi.URLParam(r, "tagId"))
	}
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleGetContentTags(w http.ResponseWriter, r *http.Request) {
	item, collectionID, err := s.legacyItem(r)
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	orgs, err := s.itemOrganizations(auth.UserFromContext(r.Context()), collectionID, []catalogItemRef{item})
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	out := []tagResponse{}
	for _, t := range orgs[item].Tags {
		out = append(out, tagResponse{ID: t.ID, Name: t.Name, LibraryID: t.CollectionID, Scope: t.Scope})
	}
	writeJSON(w, http.StatusOK, out)
}
