package server

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/model"
	"golang.org/x/crypto/bcrypt"
)

type createUserRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Role     string `json:"role"`
}

type updateUserRequest struct {
	Password string `json:"password,omitempty"`
	Role     string `json:"role,omitempty"`
}

func (s *Server) handleListUsers(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	rows, err := s.db.Query("SELECT id, username, COALESCE(email,''), role, created_at, updated_at FROM users ORDER BY created_at ASC")
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list users"})
		return
	}
	defer rows.Close()

	var users []model.User
	for rows.Next() {
		var u model.User
		rows.Scan(&u.ID, &u.Username, &u.Email, &u.Role, &u.CreatedAt, &u.UpdatedAt)
		users = append(users, u)
	}
	if users == nil {
		users = []model.User{}
	}

	writeJSON(w, http.StatusOK, users)
}

func (s *Server) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	var req createUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}
	if req.Username == "" || req.Password == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"username and password are required"})
		return
	}
	if req.Role == "" {
		req.Role = "user"
	}

	user, err := s.auth.CreateUser(req.Username, req.Password, req.Role)
	if err != nil {
		if errors.Is(err, auth.ErrUserExists) {
			writeJSON(w, http.StatusConflict, errorResponse{"user already exists"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to create user"})
		return
	}

	libRows, err := s.db.Query("SELECT id FROM libraries")
	if err == nil {
		defer libRows.Close()
		for libRows.Next() {
			var libID string
			if libRows.Scan(&libID) == nil {
				s.db.Exec("INSERT OR IGNORE INTO library_access (user_id, library_id) VALUES (?, ?)", user.ID, libID)
			}
		}
	}

	writeJSON(w, http.StatusCreated, user)
}

func (s *Server) handleGetUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	if claims.Role != "admin" && claims.UserID != id {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}

	var u model.User
	err := s.db.QueryRow("SELECT id, username, COALESCE(email,''), role, created_at, updated_at FROM users WHERE id = ?", id).
		Scan(&u.ID, &u.Username, &u.Email, &u.Role, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"user not found"})
		return
	}

	writeJSON(w, http.StatusOK, u)
}

func (s *Server) handleUpdateUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	if claims.Role != "admin" && claims.UserID != id {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}

	var req updateUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	if req.Role != "" && claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"only admin can change roles"})
		return
	}

	if req.Password != "" {
		hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to hash password"})
			return
		}
		s.db.Exec("UPDATE users SET password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", string(hash), id)
	}
	if req.Role != "" {
		s.db.Exec("UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", req.Role, id)
	}

	s.handleGetUser(w, r)
}

func (s *Server) handleDeleteUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	id := chi.URLParam(r, "id")
	if id == claims.UserID {
		writeJSON(w, http.StatusBadRequest, errorResponse{"cannot delete yourself"})
		return
	}

	result, err := s.db.Exec("DELETE FROM users WHERE id = ?", id)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to delete user"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"user not found"})
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleGetCurrentUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	var u model.User
	err := s.db.QueryRow("SELECT id, username, COALESCE(email,''), role, created_at, updated_at FROM users WHERE id = ?", claims.UserID).
		Scan(&u.ID, &u.Username, &u.Email, &u.Role, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"user not found"})
		return
	}
	writeJSON(w, http.StatusOK, u)
}
