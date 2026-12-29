package server

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/intake"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

type createLibraryRequest struct {
	Name                  string                    `json:"name"`
	Type                  model.LibraryType         `json:"type"`
	Path                  string                    `json:"path"`
	Visibility            model.LibraryVisibility   `json:"visibility"`
	AccessUserIDs         []string                  `json:"access_user_ids"`
	ScanMode              model.ScanMode            `json:"scan_mode"`
	Writable              bool                      `json:"writable"`
	ImportPolicy          model.ImportPolicy        `json:"import_policy"`
	MetadataAutoFetch     *bool                     `json:"metadata_auto_fetch"`
	MetadataProviderOrder []string                  `json:"metadata_provider_order"`
	ImageProviderOrder    []string                  `json:"image_provider_order"`
	MetadataApplyPolicy   model.MetadataApplyPolicy `json:"metadata_apply_policy"`
}

type updateLibraryRequest struct {
	Name                  *string                    `json:"name"`
	Type                  *model.LibraryType         `json:"type"`
	Path                  *string                    `json:"path"`
	Visibility            *model.LibraryVisibility   `json:"visibility"`
	AccessUserIDs         *[]string                  `json:"access_user_ids"`
	ScanMode              *model.ScanMode            `json:"scan_mode"`
	Writable              *bool                      `json:"writable"`
	ImportPolicy          *model.ImportPolicy        `json:"import_policy"`
	MetadataAutoFetch     *bool                      `json:"metadata_auto_fetch"`
	MetadataProviderOrder []string                   `json:"metadata_provider_order"`
	ImageProviderOrder    []string                   `json:"image_provider_order"`
	MetadataApplyPolicy   *model.MetadataApplyPolicy `json:"metadata_apply_policy"`
}

type libraryAccessResponse struct {
	Visibility    model.LibraryVisibility `json:"visibility"`
	AccessUserIDs []string                `json:"access_user_ids"`
}

type updateLibraryAccessRequest struct {
	Visibility    model.LibraryVisibility `json:"visibility"`
	AccessUserIDs []string                `json:"access_user_ids"`
}

type librarySourceRequest struct {
	Path         *string             `json:"path"`
	Writable     *bool               `json:"writable"`
	ImportPolicy *model.ImportPolicy `json:"import_policy"`
	WatchEnabled *bool               `json:"watch_enabled"`
}

type importLibraryRequest struct {
	SourcePath string `json:"source_path"`
}

type uploadLibraryResponse struct {
	Status     string `json:"status"`
	JobID      string `json:"job_id"`
	ResourceID string `json:"resource_id"`
	UploadID   string `json:"upload_id"`
}

type librarySourceResponse struct {
	Path        string `json:"path"`
	Exists      bool   `json:"exists"`
	IsDirectory bool   `json:"is_directory"`
	Accessible  bool   `json:"accessible"`
	Status      string `json:"status"`
	Error       string `json:"error,omitempty"`
}

type libraryDirectoryResponse struct {
	Path        string                  `json:"path"`
	Directories []libraryDirectoryEntry `json:"directories"`
	Files       []libraryFileEntry      `json:"files"`
}

type libraryDirectoryEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

type libraryFileEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Size int64  `json:"size"`
}

type libraryPathConflictResponse struct {
	Error    string                `json:"error"`
	Conflict libraryPathConflictUI `json:"conflict"`
}

type libraryPathConflictUI struct {
	ID   string            `json:"id"`
	Name string            `json:"name"`
	Type model.LibraryType `json:"type"`
	Path string            `json:"path"`
}

type libraryPathConflict struct {
	ID   string
	Name string
	Type model.LibraryType
	Path string
}

func (s *Server) handleListLibraries(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())

	var rows []model.Library
	var err error

	if claims.Role == "admin" {
		rows, err = s.queryLibraries(
			"SELECT " + model.LibrarySelectColumns + " FROM libraries ORDER BY created_at DESC",
		)
	} else {
		rows, err = s.queryLibraries(
			`SELECT `+model.LibrarySelectColumns+`
			 FROM libraries l
			 WHERE COALESCE(l.visibility, 'public') = 'public'
			    OR EXISTS (SELECT 1 FROM library_access la WHERE la.library_id = l.id AND la.user_id = ?)
			 ORDER BY l.created_at DESC`,
			claims.UserID,
		)
	}

	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list libraries"})
		return
	}
	if rows == nil {
		rows = []model.Library{}
	}
	if claims.Role == "admin" {
		s.attachLibraryAccess(rows)
	} else {
		for i := range rows {
			redactLibraryStorage(&rows[i])
		}
	}
	writeJSON(w, http.StatusOK, rows)
}

func (s *Server) handleListLibrarySources(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	sources := make([]librarySourceResponse, 0, len(s.mediaRoots))
	for _, root := range s.mediaRoots {
		sources = append(sources, inspectLibrarySource(root))
	}

	writeJSON(w, http.StatusOK, sources)
}

func (s *Server) handleListLibraryDirectories(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	path, err := storage.ValidateLibraryPath(r.URL.Query().Get("path"), s.mediaRoots)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}

	entries, err := os.ReadDir(path)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list directories"})
		return
	}

	directories := make([]libraryDirectoryEntry, 0)
	files := make([]libraryFileEntry, 0)
	for _, entry := range entries {
		if entry.IsDir() {
			directories = append(directories, libraryDirectoryEntry{
				Name: entry.Name(),
				Path: filepath.Join(path, entry.Name()),
			})
			continue
		}

		info, err := entry.Info()
		if err != nil {
			continue
		}
		files = append(files, libraryFileEntry{
			Name: entry.Name(),
			Path: filepath.Join(path, entry.Name()),
			Size: info.Size(),
		})
	}
	sort.Slice(directories, func(i, j int) bool {
		return directories[i].Name < directories[j].Name
	})
	sort.Slice(files, func(i, j int) bool {
		return files[i].Name < files[j].Name
	})

	writeJSON(w, http.StatusOK, libraryDirectoryResponse{
		Path:        path,
		Directories: directories,
		Files:       files,
	})
}

func (s *Server) handleCreateLibrary(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	var req createLibraryRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	if req.Name == "" || req.Type == "" || req.Path == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"name, type, and path are required"})
		return
	}
	if !model.ValidLibraryType(req.Type) {
		writeJSON(w, http.StatusBadRequest, errorResponse{"type must be book, manga, or paper"})
		return
	}
	if req.Visibility == "" {
		req.Visibility = model.LibraryVisibilityPublic
	}
	if !model.ValidLibraryVisibility(req.Visibility) {
		writeJSON(w, http.StatusBadRequest, errorResponse{"visibility must be public or private"})
		return
	}
	if req.ScanMode == "" {
		req.ScanMode = model.ScanModeAuto
	}
	if !model.ValidScanMode(req.ScanMode) {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid scan_mode"})
		return
	}

	if req.ImportPolicy == "" {
		req.ImportPolicy = model.ImportReference
	}
	if !model.ValidImportPolicy(req.ImportPolicy) {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid import_policy"})
		return
	}
	if req.MetadataApplyPolicy == "" {
		req.MetadataApplyPolicy = model.MetadataApplyOverwriteUnlocked
	}
	if !model.ValidMetadataApplyPolicy(req.MetadataApplyPolicy) {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid metadata_apply_policy"})
		return
	}
	if req.ImportPolicy != model.ImportReference && !req.Writable {
		writeJSON(w, http.StatusBadRequest, errorResponse{"non-reference import_policy requires writable path"})
		return
	}
	accessUserIDs, err := s.validateLibraryAccessUserIDs(req.AccessUserIDs)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}

	validatedPath, err := storage.ValidateLibraryPath(req.Path, s.mediaRoots)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}
	if conflict, err := s.findLibrarySourcePathConflict(validatedPath, ""); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to validate library path"})
		return
	} else if conflict != nil {
		writeJSON(w, http.StatusConflict, libraryPathConflictResponse{
			Error: "path conflicts with an existing library",
			Conflict: libraryPathConflictUI{
				ID:   conflict.ID,
				Name: conflict.Name,
				Type: conflict.Type,
				Path: conflict.Path,
			},
		})
		return
	}

	lib := model.Library{
		ID:                  uuid.New().String(),
		Name:                req.Name,
		Type:                req.Type,
		Path:                validatedPath,
		Visibility:          req.Visibility,
		ScanMode:            string(req.ScanMode),
		Writable:            req.Writable,
		ImportPolicy:        req.ImportPolicy,
		MetadataAutoFetch:   s.metadataAutoFetchDefault,
		MetadataApplyPolicy: req.MetadataApplyPolicy,
		CreatedAt:           db.NowTime(),
	}
	if req.MetadataAutoFetch != nil {
		lib.MetadataAutoFetch = *req.MetadataAutoFetch
	}
	metadataProviders, err := s.validateProviderOrder(req.MetadataProviderOrder, s.availableMetadataProviderNames(req.Type), "metadata_provider_order")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}
	imageProviders, err := s.validateProviderOrder(req.ImageProviderOrder, s.availableImageProviderNames(req.Type), "image_provider_order")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}
	lib.MetadataProviderOrder = metadataProviders
	lib.ImageProviderOrder = imageProviders
	metadataProvidersRaw, err := model.EncodeProviderOrder(lib.MetadataProviderOrder)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to encode metadata provider order"})
		return
	}
	imageProvidersRaw, err := model.EncodeProviderOrder(lib.ImageProviderOrder)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to encode image provider order"})
		return
	}

	_, err = s.db.Exec(
		`INSERT INTO libraries (
			id, name, type, path, scan_mode, writable, import_policy,
			metadata_auto_fetch, metadata_provider_order, image_provider_order,
			visibility, metadata_apply_policy, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		lib.ID, lib.Name, lib.Type, lib.Path, lib.ScanMode, lib.Writable, lib.ImportPolicy,
		lib.MetadataAutoFetch, metadataProvidersRaw, imageProvidersRaw, lib.Visibility, lib.MetadataApplyPolicy, db.Now(),
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to create library"})
		return
	}
	if err := s.createPrimaryLibrarySource(lib); err != nil {
		_, _ = s.db.Exec("DELETE FROM libraries WHERE id = ?", lib.ID)
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to create library source"})
		return
	}
	lib.Sources, _ = s.loadLibrarySources(lib.ID)
	if err := s.replaceLibraryAccess(lib.ID, accessUserIDs); err != nil {
		_, _ = s.db.Exec("DELETE FROM libraries WHERE id = ?", lib.ID)
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library access"})
		return
	}
	lib.AccessUserIDs = accessUserIDs
	s.notifyLibrariesChanged()

	writeJSON(w, http.StatusCreated, lib)
}

func (s *Server) handleGetLibrary(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	lib, err := s.getLibraryByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, id) {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}
	if claims.Role == "admin" {
		lib.AccessUserIDs, _ = s.loadLibraryAccessUserIDs(lib.ID)
	} else {
		redactLibraryStorage(&lib)
	}

	writeJSON(w, http.StatusOK, lib)
}

// redactLibraryStorage hides server filesystem locations from non-admin users.
func redactLibraryStorage(lib *model.Library) {
	lib.Path = ""
	lib.Sources = nil
}

func (s *Server) handleUpdateLibrary(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	id := chi.URLParam(r, "id")
	current, err := s.getLibraryByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	var req updateLibraryRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	if req.Name != nil {
		current.Name = *req.Name
	}
	typeChanged := false
	if req.Type != nil {
		if !model.ValidLibraryType(*req.Type) {
			writeJSON(w, http.StatusBadRequest, errorResponse{"type must be book, manga, or paper"})
			return
		}
		if current.Type != *req.Type {
			hasContent, err := s.libraryHasContent(current.ID)
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to validate library content"})
				return
			}
			if hasContent {
				writeJSON(w, http.StatusConflict, errorResponse{"library type can only be changed while the library is empty"})
				return
			}
			current.Type = *req.Type
			typeChanged = true
		}
	}
	if req.Path != nil {
		validatedPath, err := storage.ValidateLibraryPath(*req.Path, s.mediaRoots)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
			return
		}
		primarySourceID, _ := s.primaryLibrarySourceID(current.ID)
		if conflict, err := s.findLibrarySourcePathConflict(validatedPath, primarySourceID); err != nil {
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to validate library path"})
			return
		} else if conflict != nil {
			writeJSON(w, http.StatusConflict, libraryPathConflictResponse{
				Error: "path conflicts with an existing library",
				Conflict: libraryPathConflictUI{
					ID:   conflict.ID,
					Name: conflict.Name,
					Type: conflict.Type,
					Path: conflict.Path,
				},
			})
			return
		}
		current.Path = validatedPath
	}
	if req.ScanMode != nil {
		if !model.ValidScanMode(*req.ScanMode) {
			writeJSON(w, http.StatusBadRequest, errorResponse{"invalid scan_mode"})
			return
		}
		current.ScanMode = string(*req.ScanMode)
	}
	if req.Writable != nil {
		current.Writable = *req.Writable
	}
	if req.ImportPolicy != nil {
		if !model.ValidImportPolicy(*req.ImportPolicy) {
			writeJSON(w, http.StatusBadRequest, errorResponse{"invalid import_policy"})
			return
		}
		current.ImportPolicy = *req.ImportPolicy
	}
	if req.MetadataAutoFetch != nil {
		current.MetadataAutoFetch = *req.MetadataAutoFetch
	}
	if req.Visibility != nil {
		if !model.ValidLibraryVisibility(*req.Visibility) {
			writeJSON(w, http.StatusBadRequest, errorResponse{"visibility must be public or private"})
			return
		}
		if current.Visibility != model.LibraryVisibilityPrivate && *req.Visibility == model.LibraryVisibilityPrivate && req.AccessUserIDs == nil {
			writeJSON(w, http.StatusBadRequest, errorResponse{"access_user_ids is required when switching a library to private"})
			return
		}
		current.Visibility = *req.Visibility
	}
	if req.MetadataApplyPolicy != nil {
		if !model.ValidMetadataApplyPolicy(*req.MetadataApplyPolicy) {
			writeJSON(w, http.StatusBadRequest, errorResponse{"invalid metadata_apply_policy"})
			return
		}
		current.MetadataApplyPolicy = *req.MetadataApplyPolicy
	}
	if req.MetadataProviderOrder != nil {
		metadataProviders, err := s.validateProviderOrder(req.MetadataProviderOrder, s.availableMetadataProviderNames(current.Type), "metadata_provider_order")
		if err != nil {
			writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
			return
		}
		current.MetadataProviderOrder = metadataProviders
	}
	if req.ImageProviderOrder != nil {
		imageProviders, err := s.validateProviderOrder(req.ImageProviderOrder, s.availableImageProviderNames(current.Type), "image_provider_order")
		if err != nil {
			writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
			return
		}
		current.ImageProviderOrder = imageProviders
	} else if typeChanged {
		current.ImageProviderOrder = s.availableImageProviderNames(current.Type)
	}
	if typeChanged && req.MetadataProviderOrder == nil {
		current.MetadataProviderOrder = s.availableMetadataProviderNames(current.Type)
	}
	if current.ImportPolicy != model.ImportReference && !current.Writable {
		writeJSON(w, http.StatusBadRequest, errorResponse{"non-reference import_policy requires writable path"})
		return
	}
	var accessUserIDs []string
	if req.AccessUserIDs != nil {
		accessUserIDs, err = s.validateLibraryAccessUserIDs(*req.AccessUserIDs)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
			return
		}
	}
	metadataProvidersRaw, err := model.EncodeProviderOrder(current.MetadataProviderOrder)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to encode metadata provider order"})
		return
	}
	imageProvidersRaw, err := model.EncodeProviderOrder(current.ImageProviderOrder)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to encode image provider order"})
		return
	}

	result, err := s.db.Exec(
		`UPDATE libraries
		 SET name = ?, type = ?, path = ?, scan_mode = ?, writable = ?, import_policy = ?,
		     metadata_auto_fetch = ?, metadata_provider_order = ?, image_provider_order = ?,
		     visibility = ?, metadata_apply_policy = ?
		 WHERE id = ?`,
		current.Name, current.Type, current.Path, current.ScanMode, current.Writable, current.ImportPolicy,
		current.MetadataAutoFetch, metadataProvidersRaw, imageProvidersRaw,
		current.Visibility, current.MetadataApplyPolicy, id,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}
	if err := s.upsertPrimaryLibrarySource(current); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library source"})
		return
	}
	if req.AccessUserIDs != nil {
		if err := s.replaceLibraryAccess(current.ID, accessUserIDs); err != nil {
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library access"})
			return
		}
		current.AccessUserIDs = accessUserIDs
	} else {
		current.AccessUserIDs, _ = s.loadLibraryAccessUserIDs(current.ID)
	}
	current.Sources, _ = s.loadLibrarySources(current.ID)
	s.notifyLibrariesChanged()

	writeJSON(w, http.StatusOK, current)
}

func (s *Server) handleDeleteLibrary(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	id := chi.URLParam(r, "id")
	result, err := s.db.Exec("DELETE FROM libraries WHERE id = ?", id)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to delete library"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	s.notifyLibrariesChanged()
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleGetLibraryAccess(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	lib, err := s.getLibraryByID(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}
	userIDs, err := s.loadLibraryAccessUserIDs(lib.ID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to load library access"})
		return
	}

	writeJSON(w, http.StatusOK, libraryAccessResponse{
		Visibility:    lib.Visibility,
		AccessUserIDs: userIDs,
	})
}

func (s *Server) handleUpdateLibraryAccess(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	lib, err := s.getLibraryByID(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	var req updateLibraryAccessRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}
	if req.Visibility == "" {
		req.Visibility = lib.Visibility
	}
	if !model.ValidLibraryVisibility(req.Visibility) {
		writeJSON(w, http.StatusBadRequest, errorResponse{"visibility must be public or private"})
		return
	}
	userIDs, err := s.validateLibraryAccessUserIDs(req.AccessUserIDs)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}

	if _, err := s.db.Exec("UPDATE libraries SET visibility = ? WHERE id = ?", req.Visibility, lib.ID); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library visibility"})
		return
	}
	if err := s.replaceLibraryAccess(lib.ID, userIDs); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library access"})
		return
	}

	writeJSON(w, http.StatusOK, libraryAccessResponse{
		Visibility:    req.Visibility,
		AccessUserIDs: userIDs,
	})
}

func (s *Server) handleListLibraryIngestionSources(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	libraryID := chi.URLParam(r, "id")
	if _, err := s.getLibraryByID(libraryID); err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	sources, err := s.loadLibrarySources(libraryID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list library sources"})
		return
	}
	writeJSON(w, http.StatusOK, sources)
}

func (s *Server) handleCreateLibraryIngestionSource(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	lib, err := s.getLibraryByID(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	var req librarySourceRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}
	if req.Path == nil || strings.TrimSpace(*req.Path) == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"path is required"})
		return
	}

	validatedPath, err := storage.ValidateLibraryPath(*req.Path, s.mediaRoots)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}
	if conflict, err := s.findLibrarySourcePathConflict(validatedPath, ""); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to validate library source path"})
		return
	} else if conflict != nil {
		writeJSON(w, http.StatusConflict, libraryPathConflictResponse{
			Error: "path conflicts with an existing library source",
			Conflict: libraryPathConflictUI{
				ID:   conflict.ID,
				Name: conflict.Name,
				Type: conflict.Type,
				Path: conflict.Path,
			},
		})
		return
	}

	writable := lib.Writable
	if req.Writable != nil {
		writable = *req.Writable
	}
	importPolicy := lib.ImportPolicy
	if req.ImportPolicy != nil {
		importPolicy = *req.ImportPolicy
	}
	if !model.ValidImportPolicy(importPolicy) {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid import_policy"})
		return
	}
	if importPolicy != model.ImportReference && !writable {
		writeJSON(w, http.StatusBadRequest, errorResponse{"non-reference import_policy requires writable path"})
		return
	}
	watchEnabled := true
	if req.WatchEnabled != nil {
		watchEnabled = *req.WatchEnabled
	}

	source := model.LibrarySource{
		ID:           uuid.New().String(),
		LibraryID:    lib.ID,
		Path:         validatedPath,
		Mode:         "watch_folder",
		Writable:     writable,
		ImportPolicy: importPolicy,
		WatchEnabled: watchEnabled,
		IsPrimary:    false,
		CreatedAt:    db.NowTime(),
		UpdatedAt:    db.NowTime(),
	}
	if err := s.insertLibrarySource(source); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to create library source"})
		return
	}
	s.notifyLibrariesChanged()
	writeJSON(w, http.StatusCreated, source)
}

func (s *Server) handleUpdateLibraryIngestionSource(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	libraryID := chi.URLParam(r, "id")
	sourceID := chi.URLParam(r, "sourceId")
	source, err := s.getLibrarySourceByID(libraryID, sourceID)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library source not found"})
		return
	}

	var req librarySourceRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}
	if req.Path != nil {
		validatedPath, err := storage.ValidateLibraryPath(*req.Path, s.mediaRoots)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
			return
		}
		if conflict, err := s.findLibrarySourcePathConflict(validatedPath, source.ID); err != nil {
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to validate library source path"})
			return
		} else if conflict != nil {
			writeJSON(w, http.StatusConflict, libraryPathConflictResponse{
				Error: "path conflicts with an existing library source",
				Conflict: libraryPathConflictUI{
					ID:   conflict.ID,
					Name: conflict.Name,
					Type: conflict.Type,
					Path: conflict.Path,
				},
			})
			return
		}
		source.Path = validatedPath
	}
	if req.Writable != nil {
		source.Writable = *req.Writable
	}
	if req.ImportPolicy != nil {
		if !model.ValidImportPolicy(*req.ImportPolicy) {
			writeJSON(w, http.StatusBadRequest, errorResponse{"invalid import_policy"})
			return
		}
		source.ImportPolicy = *req.ImportPolicy
	}
	if source.ImportPolicy != model.ImportReference && !source.Writable {
		writeJSON(w, http.StatusBadRequest, errorResponse{"non-reference import_policy requires writable path"})
		return
	}
	if req.WatchEnabled != nil {
		source.WatchEnabled = *req.WatchEnabled
	}

	_, err = s.db.Exec(
		`UPDATE library_sources
		 SET path = ?, writable = ?, import_policy = ?, watch_enabled = ?, updated_at = ?
		 WHERE id = ? AND library_id = ?`,
		source.Path, source.Writable, source.ImportPolicy, source.WatchEnabled, db.Now(), source.ID, source.LibraryID,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library source"})
		return
	}
	s.notifyLibrariesChanged()
	if source.IsPrimary {
		_, err = s.db.Exec(
			"UPDATE libraries SET path = ?, writable = ?, import_policy = ? WHERE id = ?",
			source.Path, source.Writable, source.ImportPolicy, source.LibraryID,
		)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update primary library source"})
			return
		}
	}

	updated, err := s.getLibrarySourceByID(libraryID, sourceID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to reload library source"})
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteLibraryIngestionSource(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	libraryID := chi.URLParam(r, "id")
	sourceID := chi.URLParam(r, "sourceId")
	source, err := s.getLibrarySourceByID(libraryID, sourceID)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library source not found"})
		return
	}
	if source.IsPrimary {
		writeJSON(w, http.StatusBadRequest, errorResponse{"primary library source cannot be deleted"})
		return
	}

	_, err = s.db.Exec("DELETE FROM library_sources WHERE id = ? AND library_id = ?", sourceID, libraryID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to delete library source"})
		return
	}
	s.notifyLibrariesChanged()
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleScanLibrary(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}
	if s.onScanRequest == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"scan worker not configured"})
		return
	}

	id := chi.URLParam(r, "id")
	lib, err := s.getLibraryByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	jobID, err := s.queueJob(model.JobTypeScan, lib.ID, lib.ID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: model.JobSourceLibraryScanRequest,
		SourcePath: lib.Path,
		Message:    "Queued library scan",
	}, model.JobQueueOptions{Retryable: true}, func(jobID string) {
		s.runScanJob(jobID, lib)
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to queue scan"})
		return
	}

	writeJSON(w, http.StatusAccepted, jobAcceptedResponse{
		Status:     string(model.JobStatusQueued),
		JobID:      jobID,
		ResourceID: lib.ID,
	})
}

func (s *Server) handleImportLibrary(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}
	if s.onScanRequest == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"scan worker not configured"})
		return
	}

	lib, err := s.getLibraryByID(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	var req importLibraryRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	plan, err := intake.PrepareManualImport(lib, req.SourcePath, s.mediaRoots)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}

	if owner, err := s.findLibraryContainingPath(plan.SourcePath, lib.ID); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to validate import source"})
		return
	} else if owner != nil {
		writeJSON(w, http.StatusConflict, errorResponse{
			Error: fmt.Sprintf("source path is already managed by library %q (%s)", owner.Name, owner.Path),
		})
		return
	}

	jobID, err := s.queueManualImportJob(plan, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: model.JobSourceManualImport,
		SourcePath: plan.SourcePath,
		TargetPath: plan.DestinationPath,
		Message:    "Queued manual import",
	}, model.JobQueueOptions{Retryable: true})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to queue import"})
		return
	}

	writeJSON(w, http.StatusAccepted, jobAcceptedResponse{
		Status:     string(model.JobStatusQueued),
		JobID:      jobID,
		ResourceID: lib.ID,
	})
}

func (s *Server) handleUploadLibrary(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}
	if s.onScanRequest == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"scan worker not configured"})
		return
	}

	lib, err := s.getLibraryByID(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid multipart form"})
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}

	file, fileHeader, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"file is required"})
		return
	}
	defer file.Close()

	filename := sanitizeUploadFilename(fileHeader.Filename)
	if filename == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"file name is required"})
		return
	}

	uploadID := uuid.New().String()
	stagedPath, err := s.saveUploadToStaging(lib.ID, uploadID, filename, file)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to stage upload"})
		return
	}

	plan, err := intake.PrepareManualImport(lib, stagedPath, s.uploadAllowedRoots())
	if err != nil {
		s.cleanupStagedUpload(stagedPath)
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}

	jobID, err := s.queueJob(model.JobTypeUpload, lib.ID, lib.ID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: model.JobSourceUpload,
		SourcePath: plan.SourcePath,
		TargetPath: plan.DestinationPath,
		Message:    "Queued upload",
	}, model.JobQueueOptions{Retryable: true}, func(jobID string) {
		s.runUploadJob(jobID, plan)
	})
	if err != nil {
		s.cleanupStagedUpload(stagedPath)
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to queue upload"})
		return
	}

	writeJSON(w, http.StatusAccepted, uploadLibraryResponse{
		Status:     string(model.JobStatusQueued),
		JobID:      jobID,
		ResourceID: lib.ID,
		UploadID:   uploadID,
	})
}

func (s *Server) getLibraryByID(id string) (model.Library, error) {
	row := s.db.QueryRow(
		"SELECT "+model.LibrarySelectColumns+" FROM libraries WHERE id = ?",
		id,
	)
	lib, err := model.ScanLibraryRow(row)
	if err != nil {
		return model.Library{}, err
	}
	s.resolveLibraryMetadataPreferences(&lib)
	lib.Sources, _ = s.loadLibrarySources(lib.ID)
	return lib, nil
}

func (s *Server) attachLibraryAccess(libraries []model.Library) {
	for i := range libraries {
		libraries[i].AccessUserIDs, _ = s.loadLibraryAccessUserIDs(libraries[i].ID)
	}
}

func (s *Server) loadLibraryAccessUserIDs(libraryID string) ([]string, error) {
	rows, err := s.db.Query(
		`SELECT user_id
		 FROM library_access
		 WHERE library_id = ?
		 ORDER BY user_id ASC`,
		libraryID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	userIDs := []string{}
	for rows.Next() {
		var userID string
		if err := rows.Scan(&userID); err != nil {
			return nil, err
		}
		userIDs = append(userIDs, userID)
	}
	return userIDs, rows.Err()
}

func (s *Server) validateLibraryAccessUserIDs(userIDs []string) ([]string, error) {
	if len(userIDs) == 0 {
		return []string{}, nil
	}

	seen := make(map[string]struct{}, len(userIDs))
	validated := make([]string, 0, len(userIDs))
	for _, userID := range userIDs {
		userID = strings.TrimSpace(userID)
		if userID == "" {
			continue
		}
		if _, exists := seen[userID]; exists {
			continue
		}
		seen[userID] = struct{}{}

		var exists int
		if err := s.db.QueryRow("SELECT COUNT(*) FROM users WHERE id = ?", userID).Scan(&exists); err != nil {
			return nil, err
		}
		if exists == 0 {
			return nil, fmt.Errorf("unknown access user_id %q", userID)
		}
		validated = append(validated, userID)
	}
	return validated, nil
}

func (s *Server) replaceLibraryAccess(libraryID string, userIDs []string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.Exec("DELETE FROM library_access WHERE library_id = ?", libraryID); err != nil {
		return err
	}
	for _, userID := range userIDs {
		if _, err := tx.Exec("INSERT OR IGNORE INTO library_access (user_id, library_id) VALUES (?, ?)", userID, libraryID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Server) userCanAccessLibrary(userID, libraryID string) bool {
	var count int
	err := s.db.QueryRow(
		`SELECT COUNT(*)
		 FROM libraries l
		 WHERE l.id = ?
		   AND (
		     COALESCE(l.visibility, 'public') = 'public'
		     OR EXISTS (SELECT 1 FROM library_access la WHERE la.library_id = l.id AND la.user_id = ?)
		   )`,
		libraryID,
		userID,
	).Scan(&count)
	return err == nil && count > 0
}

func (s *Server) libraryHasContent(libraryID string) (bool, error) {
	var count int
	err := s.db.QueryRow(
		`SELECT
		   (SELECT COUNT(*) FROM books WHERE library_id = ?)
		 + (SELECT COUNT(*) FROM manga_series WHERE library_id = ?)
		 + (SELECT COUNT(*) FROM papers WHERE library_id = ?)`,
		libraryID,
		libraryID,
		libraryID,
	).Scan(&count)
	return count > 0, err
}

func libraryAccessCondition(libraryIDExpression string) string {
	return "(" + libraryIDExpression + " IN (SELECT id FROM libraries WHERE COALESCE(visibility, 'public') = 'public')" +
		" OR " + libraryIDExpression + " IN (SELECT library_id FROM library_access WHERE user_id = ?))"
}

func (s *Server) queryLibraries(query string, args ...any) ([]model.Library, error) {
	sqlRows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer sqlRows.Close()

	var rows []model.Library
	for sqlRows.Next() {
		lib, err := model.ScanLibraryRow(sqlRows)
		if err != nil {
			return nil, err
		}
		s.resolveLibraryMetadataPreferences(&lib)
		lib.Sources, _ = s.loadLibrarySources(lib.ID)
		rows = append(rows, lib)
	}

	return rows, sqlRows.Err()
}

func (s *Server) loadLibrarySources(libraryID string) ([]model.LibrarySource, error) {
	rows, err := s.db.Query(
		`SELECT id, library_id, path, mode, writable, import_policy, watch_enabled, is_primary, created_at, updated_at
		 FROM library_sources
		 WHERE library_id = ?
		 ORDER BY is_primary DESC, created_at ASC`,
		libraryID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var sources []model.LibrarySource
	for rows.Next() {
		var source model.LibrarySource
		if err := rows.Scan(
			&source.ID,
			&source.LibraryID,
			&source.Path,
			&source.Mode,
			&source.Writable,
			&source.ImportPolicy,
			&source.WatchEnabled,
			&source.IsPrimary,
			&source.CreatedAt,
			&source.UpdatedAt,
		); err != nil {
			return nil, err
		}
		sources = append(sources, source)
	}
	return sources, rows.Err()
}

func (s *Server) getLibrarySourceByID(libraryID, sourceID string) (model.LibrarySource, error) {
	row := s.db.QueryRow(
		`SELECT id, library_id, path, mode, writable, import_policy, watch_enabled, is_primary, created_at, updated_at
		 FROM library_sources
		 WHERE library_id = ? AND id = ?`,
		libraryID,
		sourceID,
	)
	var source model.LibrarySource
	err := row.Scan(
		&source.ID,
		&source.LibraryID,
		&source.Path,
		&source.Mode,
		&source.Writable,
		&source.ImportPolicy,
		&source.WatchEnabled,
		&source.IsPrimary,
		&source.CreatedAt,
		&source.UpdatedAt,
	)
	return source, err
}

func (s *Server) createPrimaryLibrarySource(lib model.Library) error {
	return s.insertLibrarySource(model.LibrarySource{
		ID:           uuid.New().String(),
		LibraryID:    lib.ID,
		Path:         lib.Path,
		Mode:         "watch_folder",
		Writable:     lib.Writable,
		ImportPolicy: lib.ImportPolicy,
		WatchEnabled: true,
		IsPrimary:    true,
		CreatedAt:    db.NowTime(),
		UpdatedAt:    db.NowTime(),
	})
}

func (s *Server) insertLibrarySource(source model.LibrarySource) error {
	_, err := s.db.Exec(
		`INSERT INTO library_sources (
			id, library_id, path, mode, writable, import_policy, watch_enabled, is_primary, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		source.ID,
		source.LibraryID,
		source.Path,
		source.Mode,
		source.Writable,
		source.ImportPolicy,
		source.WatchEnabled,
		source.IsPrimary,
		db.Now(),
		db.Now(),
	)
	return err
}

func (s *Server) upsertPrimaryLibrarySource(lib model.Library) error {
	sourceID, err := s.primaryLibrarySourceID(lib.ID)
	if err != nil && err != sql.ErrNoRows {
		return err
	}
	if sourceID == "" {
		return s.createPrimaryLibrarySource(lib)
	}
	_, err = s.db.Exec(
		`UPDATE library_sources
		 SET path = ?, writable = ?, import_policy = ?, updated_at = ?
		 WHERE id = ?`,
		lib.Path,
		lib.Writable,
		lib.ImportPolicy,
		db.Now(),
		sourceID,
	)
	return err
}

func (s *Server) primaryLibrarySourceID(libraryID string) (string, error) {
	var id string
	err := s.db.QueryRow(
		`SELECT id FROM library_sources
		 WHERE library_id = ? AND is_primary = 1
		 ORDER BY created_at ASC LIMIT 1`,
		libraryID,
	).Scan(&id)
	if err == sql.ErrNoRows {
		return "", nil
	}
	return id, err
}

func (s *Server) findLibrarySourcePathConflict(path string, excludeSourceID string) (*libraryPathConflict, error) {
	query := `SELECT l.id, l.name, l.type, ls.path
		FROM library_sources ls
		JOIN libraries l ON l.id = ls.library_id`
	args := make([]any, 0, 1)
	if excludeSourceID != "" {
		query += " WHERE ls.id != ?"
		args = append(args, excludeSourceID)
	}
	query += ` UNION ALL
		SELECT l.id, l.name, l.type, l.path
		FROM libraries l
		WHERE NOT EXISTS (SELECT 1 FROM library_sources ls WHERE ls.library_id = l.id)`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var conflict libraryPathConflict
		if err := rows.Scan(&conflict.ID, &conflict.Name, &conflict.Type, &conflict.Path); err != nil {
			return nil, err
		}
		if storage.PathsOverlap(path, conflict.Path) {
			return &conflict, nil
		}
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}
	return nil, nil
}

func (s *Server) findLibraryContainingPath(path string, excludeLibraryID string) (*libraryPathConflict, error) {
	query := `SELECT l.id, l.name, l.type, ls.path
		FROM library_sources ls
		JOIN libraries l ON l.id = ls.library_id`
	args := make([]any, 0, 1)
	if excludeLibraryID != "" {
		query += " WHERE l.id != ?"
		args = append(args, excludeLibraryID)
	}
	query += ` UNION ALL
		SELECT l.id, l.name, l.type, l.path
		FROM libraries l
		WHERE NOT EXISTS (SELECT 1 FROM library_sources ls WHERE ls.library_id = l.id)`
	if excludeLibraryID != "" {
		query += " AND l.id != ?"
		args = append(args, excludeLibraryID)
	}

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var owner libraryPathConflict
		if err := rows.Scan(&owner.ID, &owner.Name, &owner.Type, &owner.Path); err != nil {
			return nil, err
		}
		if storage.IsWithinRoot(path, owner.Path) {
			return &owner, nil
		}
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}
	return nil, nil
}

func inspectLibrarySource(root string) librarySourceResponse {
	source := librarySourceResponse{
		Path: root,
	}

	info, err := os.Stat(root)
	if err != nil {
		source.Status = "missing"
		source.Error = err.Error()
		return source
	}

	source.Exists = true
	source.IsDirectory = info.IsDir()
	if !source.IsDirectory {
		source.Status = "invalid"
		source.Error = "path is not a directory"
		return source
	}

	if _, err := os.ReadDir(root); err != nil {
		source.Status = "inaccessible"
		source.Error = err.Error()
		return source
	}

	source.Accessible = true
	source.Status = "available"
	return source
}

func (s *Server) runScanJob(jobID string, lib model.Library) {
	s.runJob(
		jobID,
		model.JobRuntimeDetails{
			Stage:    model.JobStageScanning,
			Progress: 0.35,
			Message:  "Scanning library contents",
		},
		model.JobRuntimeDetails{
			Stage:    model.JobStagePublished,
			Progress: 1,
			Message:  "Library scan completed",
		},
		"scan_failed",
		func() error {
			if err := s.onScanRequest(lib); err != nil {
				return err
			}
			if err := s.queuePendingProcessingForLibrary(lib); err != nil && s.log != nil {
				s.log.Error("failed to queue processing after scan", "job_id", jobID, "library", lib.Name, "error", err)
			}
			return nil
		},
	)
}

func (s *Server) runImportJob(jobID string, plan intake.ManualImportPlan) {
	if err := s.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:    model.JobStageImporting,
		Progress: 0.35,
		Message:  "Applying import policy to source content",
	}); err != nil && s.log != nil {
		s.log.Error("failed to update import job state", "job_id", jobID, "status", model.JobStatusRunning, "error", err)
	}

	conflictMessage, err := s.detectFingerprintConflict(plan.Library, plan.SourcePath, plan.IsDirectory)
	if err != nil {
		quarantinePath := s.currentQuarantinePath(plan.SourcePath)
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:          model.JobStageFailed,
			Progress:       0.35,
			QuarantinePath: quarantinePath,
			Message:        err.Error(),
			ErrorCode:      "import_identify_failed",
		}); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed import identify state", "job_id", jobID, "error", updateErr)
		}
		return
	}
	if conflictMessage != "" {
		quarantinePath := s.currentQuarantinePath(plan.SourcePath)
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:          model.JobStageFailed,
			Progress:       0.35,
			QuarantinePath: quarantinePath,
			Message:        conflictMessage,
			ErrorCode:      "fingerprint_conflict",
		}); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed import conflict state", "job_id", jobID, "error", updateErr)
		}
		return
	}

	if err := intake.ExecuteManualImport(plan); err != nil {
		quarantinePath, quarantineErr := s.quarantineManualImportPlan(jobID, plan)
		if quarantineErr != nil && s.log != nil {
			s.log.Error("failed to quarantine manual import failure", "job_id", jobID, "error", quarantineErr)
		}
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:          model.JobStageFailed,
			Progress:       0.35,
			QuarantinePath: quarantinePath,
			Message:        err.Error(),
			ErrorCode:      "import_execute_failed",
		}); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed import job state", "job_id", jobID, "error", updateErr)
		}
		if s.log != nil {
			s.log.Error("manual import failed", "job_id", jobID, "library", plan.Library.Name, "source", plan.SourcePath, "error", err)
		}
		return
	}

	if err := s.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:    model.JobStageScanning,
		Progress: 0.8,
		Message:  "Scanning imported content",
	}); err != nil && s.log != nil {
		s.log.Error("failed to update import job message", "job_id", jobID, "error", err)
	}

	if err := s.onScanRequest(plan.Library); err != nil {
		quarantinePath, quarantineErr := s.quarantineManualImportPlan(jobID, plan)
		if quarantineErr != nil && s.log != nil {
			s.log.Error("failed to quarantine manual import scan failure", "job_id", jobID, "error", quarantineErr)
		}
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:          model.JobStageFailed,
			Progress:       0.8,
			QuarantinePath: quarantinePath,
			Message:        err.Error(),
			ErrorCode:      "import_scan_failed",
		}); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed import scan state", "job_id", jobID, "error", updateErr)
		}
		if s.log != nil {
			s.log.Error("manual import scan failed", "job_id", jobID, "library", plan.Library.Name, "error", err)
		}
		return
	}

	if err := s.queuePendingProcessingForLibrary(plan.Library); err != nil && s.log != nil {
		s.log.Error("failed to queue processing after manual import", "job_id", jobID, "library", plan.Library.Name, "error", err)
	}

	if err := s.cleanupManagedUploadPath(plan.SourcePath); err != nil && s.log != nil {
		s.log.Error("failed to cleanup managed manual import source", "job_id", jobID, "path", plan.SourcePath, "error", err)
	}

	if err := s.setJobState(jobID, model.JobStatusSucceeded, model.JobRuntimeDetails{
		Stage:    model.JobStagePublished,
		Progress: 1,
		Message:  fmt.Sprintf("Imported %s", filepath.Base(plan.SourcePath)),
	}); err != nil && s.log != nil {
		s.log.Error("failed to persist successful import job state", "job_id", jobID, "error", err)
	}
}

func (s *Server) runUploadJob(jobID string, plan intake.ManualImportPlan) {
	if err := s.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:      model.JobStageStaged,
		Progress:   0.2,
		TargetPath: plan.DestinationPath,
		Message:    "Stored upload in staging",
	}); err != nil && s.log != nil {
		s.log.Error("failed to update upload job stage", "job_id", jobID, "stage", model.JobStageStaged, "error", err)
	}

	conflictMessage, err := s.detectFingerprintConflict(plan.Library, plan.SourcePath, plan.IsDirectory)
	if err != nil {
		quarantinePath, quarantineErr := s.quarantineUploadPlan(jobID, plan)
		if quarantineErr != nil && s.log != nil {
			s.log.Error("failed to quarantine upload identify failure", "job_id", jobID, "error", quarantineErr)
		}
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:          model.JobStageFailed,
			Progress:       0.2,
			TargetPath:     plan.DestinationPath,
			QuarantinePath: quarantinePath,
			Message:        err.Error(),
			ErrorCode:      "upload_identify_failed",
		}); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed upload identify state", "job_id", jobID, "error", updateErr)
		}
		return
	}
	if conflictMessage != "" {
		quarantinePath, quarantineErr := s.quarantineUploadPlan(jobID, plan)
		if quarantineErr != nil && s.log != nil {
			s.log.Error("failed to quarantine upload conflict", "job_id", jobID, "error", quarantineErr)
		}
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:          model.JobStageFailed,
			Progress:       0.2,
			TargetPath:     plan.DestinationPath,
			QuarantinePath: quarantinePath,
			Message:        conflictMessage,
			ErrorCode:      "fingerprint_conflict",
		}); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed upload conflict state", "job_id", jobID, "error", updateErr)
		}
		return
	}

	if err := s.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:      model.JobStageImporting,
		Progress:   0.55,
		TargetPath: plan.DestinationPath,
		Message:    "Publishing uploaded content into library",
	}); err != nil && s.log != nil {
		s.log.Error("failed to update upload job stage", "job_id", jobID, "stage", model.JobStageImporting, "error", err)
	}

	if err := intake.ExecuteManualImport(plan); err != nil {
		quarantinePath, quarantineErr := s.quarantineUploadPlan(jobID, plan)
		if quarantineErr != nil && s.log != nil {
			s.log.Error("failed to quarantine upload import failure", "job_id", jobID, "error", quarantineErr)
		}
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:          model.JobStageFailed,
			Progress:       0.55,
			TargetPath:     plan.DestinationPath,
			QuarantinePath: quarantinePath,
			Message:        err.Error(),
			ErrorCode:      "upload_import_failed",
		}); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed upload import state", "job_id", jobID, "error", updateErr)
		}
		if s.log != nil {
			s.log.Error("upload import failed", "job_id", jobID, "library", plan.Library.Name, "source", plan.SourcePath, "error", err)
		}
		return
	}

	if err := s.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:      model.JobStageScanning,
		Progress:   0.85,
		TargetPath: plan.DestinationPath,
		Message:    "Scanning uploaded content",
	}); err != nil && s.log != nil {
		s.log.Error("failed to update upload scan stage", "job_id", jobID, "error", err)
	}

	if err := s.onScanRequest(plan.Library); err != nil {
		quarantinePath, quarantineErr := s.quarantineUploadPlan(jobID, plan)
		if quarantineErr != nil && s.log != nil {
			s.log.Error("failed to quarantine upload scan failure", "job_id", jobID, "error", quarantineErr)
		}
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:          model.JobStageFailed,
			Progress:       0.85,
			TargetPath:     plan.DestinationPath,
			QuarantinePath: quarantinePath,
			Message:        err.Error(),
			ErrorCode:      "upload_scan_failed",
		}); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed upload scan state", "job_id", jobID, "error", updateErr)
		}
		if s.log != nil {
			s.log.Error("upload scan failed", "job_id", jobID, "library", plan.Library.Name, "error", err)
		}
		return
	}

	if err := s.queuePendingProcessingForLibrary(plan.Library); err != nil && s.log != nil {
		s.log.Error("failed to queue processing after upload", "job_id", jobID, "library", plan.Library.Name, "error", err)
	}

	if err := s.cleanupManagedUploadPath(plan.SourcePath); err != nil && s.log != nil {
		s.log.Error("failed to cleanup managed upload source", "job_id", jobID, "path", plan.SourcePath, "error", err)
	}

	if err := s.setJobState(jobID, model.JobStatusSucceeded, model.JobRuntimeDetails{
		Stage:      model.JobStagePublished,
		Progress:   1,
		TargetPath: plan.DestinationPath,
		Message:    fmt.Sprintf("Uploaded %s", filepath.Base(plan.DestinationPath)),
	}); err != nil && s.log != nil {
		s.log.Error("failed to persist successful upload job state", "job_id", jobID, "error", err)
	}
}

func (s *Server) uploadAllowedRoots() []string {
	roots := make([]string, 0, len(s.mediaRoots)+2)
	roots = append(roots, s.mediaRoots...)
	roots = append(roots, s.uploadStagingRoot())
	roots = append(roots, s.quarantineRoot())
	return roots
}

func (s *Server) uploadStagingRoot() string {
	return storage.UploadsRoot(s.runtimeRoot)
}

func (s *Server) quarantineRoot() string {
	return storage.QuarantineRoot(s.runtimeRoot)
}

func (s *Server) saveUploadToStaging(libraryID, uploadID, filename string, source io.Reader) (string, error) {
	targetDir := filepath.Join(s.uploadStagingRoot(), libraryID, uploadID)
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return "", fmt.Errorf("create upload staging directory: %w", err)
	}

	targetPath := filepath.Join(targetDir, filename)
	targetFile, err := os.OpenFile(targetPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return "", fmt.Errorf("create staged upload: %w", err)
	}
	defer targetFile.Close()

	if _, err := io.Copy(targetFile, source); err != nil {
		_ = os.Remove(targetPath)
		return "", fmt.Errorf("write staged upload: %w", err)
	}

	return targetPath, nil
}

func (s *Server) cleanupStagedUpload(path string) error {
	if path == "" || !storage.IsWithinRoot(path, s.uploadStagingRoot()) {
		return nil
	}
	if err := os.RemoveAll(path); err != nil && !os.IsNotExist(err) {
		return err
	}

	parent := filepath.Dir(path)
	if parent != s.uploadStagingRoot() {
		if err := os.Remove(parent); err != nil && !os.IsNotExist(err) {
			if !strings.Contains(err.Error(), "directory not empty") {
				return err
			}
		}
	}
	return nil
}

func sanitizeUploadFilename(name string) string {
	normalized := strings.TrimSpace(strings.ReplaceAll(name, "\\", "/"))
	base := filepath.Base(normalized)
	if base == "." || base == "" {
		return ""
	}
	return strings.TrimSpace(base)
}
