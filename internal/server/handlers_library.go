package server

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
)

type createLibraryRequest struct {
	Name string          `json:"name"`
	Type model.LibraryType `json:"type"`
	Path string          `json:"path"`
}

func (s *Server) handleListLibraries(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())

	var rows []model.Library
	var err error

	if claims.Role == "admin" {
		sqlRows, e := s.db.Query("SELECT id, name, type, path, scan_mode, created_at FROM libraries ORDER BY created_at DESC")
		err = e
		if err == nil {
			defer sqlRows.Close()
			for sqlRows.Next() {
				var lib model.Library
				if e := sqlRows.Scan(&lib.ID, &lib.Name, &lib.Type, &lib.Path, &lib.ScanMode, &lib.CreatedAt); e == nil {
					rows = append(rows, lib)
				}
			}
			err = sqlRows.Err()
		}
	} else {
		sqlRows, e := s.db.Query(`
			SELECT l.id, l.name, l.type, l.path, l.scan_mode, l.created_at
			FROM libraries l
			JOIN library_access la ON la.library_id = l.id
			WHERE la.user_id = ?
			ORDER BY l.created_at DESC
		`, claims.UserID)
		err = e
		if err == nil {
			defer sqlRows.Close()
			for sqlRows.Next() {
				var lib model.Library
				if e := sqlRows.Scan(&lib.ID, &lib.Name, &lib.Type, &lib.Path, &lib.ScanMode, &lib.CreatedAt); e == nil {
					rows = append(rows, lib)
				}
			}
			err = sqlRows.Err()
		}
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

	lib := model.Library{
		ID:        uuid.New().String(),
		Name:      req.Name,
		Type:      req.Type,
		Path:      req.Path,
		ScanMode:  "auto",
		CreatedAt: db.NowTime(),
	}

	_, err := s.db.Exec(
		"INSERT INTO libraries (id, name, type, path, scan_mode, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		lib.ID, lib.Name, lib.Type, lib.Path, lib.ScanMode, db.Now(),
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to create library"})
		return
	}

	// Grant all users access to the new library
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

	var lib model.Library
	err := s.db.QueryRow(
		"SELECT id, name, type, path, scan_mode, created_at FROM libraries WHERE id = ?", id,
	).Scan(&lib.ID, &lib.Name, &lib.Type, &lib.Path, &lib.ScanMode, &lib.CreatedAt)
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
	var req createLibraryRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	result, err := s.db.Exec(
		"UPDATE libraries SET name = ?, path = ? WHERE id = ?",
		req.Name, req.Path, id,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update library"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	s.handleGetLibrary(w, r)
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

	id := chi.URLParam(r, "id")

	var lib model.Library
	err := s.db.QueryRow(
		"SELECT id, name, type, path, scan_mode, created_at FROM libraries WHERE id = ?", id,
	).Scan(&lib.ID, &lib.Name, &lib.Type, &lib.Path, &lib.ScanMode, &lib.CreatedAt)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"library not found"})
		return
	}

	// Trigger scan via the scanner (will be wired up later)
	if s.onScanRequest != nil {
		go s.onScanRequest(lib)
	}

	writeJSON(w, http.StatusAccepted, map[string]string{"status": "scan queued", "library_id": lib.ID})
}
