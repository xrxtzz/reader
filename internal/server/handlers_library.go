package server

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"sort"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

type createLibraryRequest struct {
	Name         string             `json:"name"`
	Type         model.LibraryType  `json:"type"`
	Path         string             `json:"path"`
	Writable     bool               `json:"writable"`
	ImportPolicy model.ImportPolicy `json:"import_policy"`
}

type updateLibraryRequest struct {
	Name         *string             `json:"name"`
	Path         *string             `json:"path"`
	Writable     *bool               `json:"writable"`
	ImportPolicy *model.ImportPolicy `json:"import_policy"`
}

type librarySourceResponse struct {
	Path   string `json:"path"`
	Exists bool   `json:"exists"`
}

type libraryDirectoryResponse struct {
	Path        string                  `json:"path"`
	Directories []libraryDirectoryEntry `json:"directories"`
}

type libraryDirectoryEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

func (s *Server) handleListLibraries(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())

	var rows []model.Library
	var err error

	if claims.Role == "admin" {
		rows, err = s.queryLibraries(
			"SELECT id, name, type, path, scan_mode, writable, import_policy, created_at FROM libraries ORDER BY created_at DESC",
		)
	} else {
		rows, err = s.queryLibraries(
			`SELECT l.id, l.name, l.type, l.path, l.scan_mode, l.writable, l.import_policy, l.created_at
			 FROM libraries l
			 JOIN library_access la ON la.library_id = l.id
			 WHERE la.user_id = ?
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
		_, err := os.Stat(root)
		sources = append(sources, librarySourceResponse{
			Path:   root,
			Exists: err == nil,
		})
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
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		directories = append(directories, libraryDirectoryEntry{
			Name: entry.Name(),
			Path: filepath.Join(path, entry.Name()),
		})
	}
	sort.Slice(directories, func(i, j int) bool {
		return directories[i].Name < directories[j].Name
	})

	writeJSON(w, http.StatusOK, libraryDirectoryResponse{
		Path:        path,
		Directories: directories,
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
	if req.Type != model.LibraryTypeBook && req.Type != model.LibraryTypeManga && req.Type != model.LibraryTypePaper {
		writeJSON(w, http.StatusBadRequest, errorResponse{"type must be book, manga, or paper"})
		return
	}

	if req.ImportPolicy == "" {
		req.ImportPolicy = model.ImportReference
	}
	if !model.ValidImportPolicy(req.ImportPolicy) {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid import_policy"})
		return
	}
	if req.ImportPolicy != model.ImportReference && !req.Writable {
		writeJSON(w, http.StatusBadRequest, errorResponse{"non-reference import_policy requires writable path"})
		return
	}

	validatedPath, err := storage.ValidateLibraryPath(req.Path, s.mediaRoots)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}

	lib := model.Library{
		ID:           uuid.New().String(),
		Name:         req.Name,
		Type:         req.Type,
		Path:         validatedPath,
		ScanMode:     "auto",
		Writable:     req.Writable,
		ImportPolicy: req.ImportPolicy,
		CreatedAt:    db.NowTime(),
	}

	_, err = s.db.Exec(
		"INSERT INTO libraries (id, name, type, path, scan_mode, writable, import_policy, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		lib.ID, lib.Name, lib.Type, lib.Path, lib.ScanMode, lib.Writable, lib.ImportPolicy, db.Now(),
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to create library"})
		return
	}

	userRows, err := s.db.Query("SELECT id FROM users")
	if err == nil {
		defer userRows.Close()
		for userRows.Next() {
			var userID string
			if userRows.Scan(&userID) == nil {
				s.db.Exec("INSERT OR IGNORE INTO library_access (user_id, library_id) VALUES (?, ?)", userID, lib.ID)
			}
		}
	}

	writeJSON(w, http.StatusCreated, lib)
}

func (s *Server) handleGetLibrary(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	lib, err := s.getLibraryByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	writeJSON(w, http.StatusOK, lib)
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
	if req.Path != nil {
		validatedPath, err := storage.ValidateLibraryPath(*req.Path, s.mediaRoots)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
			return
		}
		current.Path = validatedPath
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
	if current.ImportPolicy != model.ImportReference && !current.Writable {
		writeJSON(w, http.StatusBadRequest, errorResponse{"non-reference import_policy requires writable path"})
		return
	}

	result, err := s.db.Exec(
		"UPDATE libraries SET name = ?, path = ?, writable = ?, import_policy = ? WHERE id = ?",
		current.Name, current.Path, current.Writable, current.ImportPolicy, id,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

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

	jobID := uuid.New().String()
	now := db.Now()
	_, err = s.db.Exec(
		"INSERT INTO jobs (id, type, status, resource_id, library_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
		jobID, model.JobTypeScan, model.JobStatusQueued, lib.ID, lib.ID, now, now,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to queue scan"})
		return
	}

	go s.runScanJob(jobID, lib)

	writeJSON(w, http.StatusAccepted, map[string]string{
		"status":      string(model.JobStatusQueued),
		"job_id":      jobID,
		"resource_id": lib.ID,
	})
}

func (s *Server) getLibraryByID(id string) (model.Library, error) {
	var lib model.Library
	err := s.db.QueryRow(
		"SELECT id, name, type, path, scan_mode, writable, import_policy, created_at FROM libraries WHERE id = ?",
		id,
	).Scan(&lib.ID, &lib.Name, &lib.Type, &lib.Path, &lib.ScanMode, &lib.Writable, &lib.ImportPolicy, &lib.CreatedAt)
	return lib, err
}

func (s *Server) queryLibraries(query string, args ...any) ([]model.Library, error) {
	sqlRows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer sqlRows.Close()

	var rows []model.Library
	for sqlRows.Next() {
		var lib model.Library
		if err := sqlRows.Scan(&lib.ID, &lib.Name, &lib.Type, &lib.Path, &lib.ScanMode, &lib.Writable, &lib.ImportPolicy, &lib.CreatedAt); err != nil {
			return nil, err
		}
		rows = append(rows, lib)
	}

	return rows, sqlRows.Err()
}

func (s *Server) runScanJob(jobID string, lib model.Library) {
	if _, err := s.db.Exec(
		"UPDATE jobs SET status = ?, updated_at = ? WHERE id = ?",
		model.JobStatusRunning, db.Now(), jobID,
	); err != nil && s.log != nil {
		s.log.Error("failed to update job status", "job_id", jobID, "status", model.JobStatusRunning, "error", err)
	}

	if err := s.onScanRequest(lib); err != nil {
		if _, updateErr := s.db.Exec(
			"UPDATE jobs SET status = ?, message = ?, updated_at = ? WHERE id = ?",
			model.JobStatusFailed, err.Error(), db.Now(), jobID,
		); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed job state", "job_id", jobID, "error", updateErr)
		}
		if s.log != nil {
			s.log.Error("scan job failed", "job_id", jobID, "library_id", lib.ID, "error", err)
		}
		return
	}

	if _, err := s.db.Exec(
		"UPDATE jobs SET status = ?, updated_at = ? WHERE id = ?",
		model.JobStatusSucceeded, db.Now(), jobID,
	); err != nil && s.log != nil {
		s.log.Error("failed to persist successful job state", "job_id", jobID, "error", err)
	}
}
