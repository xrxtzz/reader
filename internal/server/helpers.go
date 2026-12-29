package server

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"path/filepath"

	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

type errorResponse struct {
	Error string `json:"error"`
}

type paginatedResponse struct {
	Data  interface{} `json:"data"`
	Total int         `json:"total"`
	Page  int         `json:"page"`
	Limit int         `json:"limit"`
}

func (s *Server) SetScanCallback(fn func(model.Library) error) {
	s.onScanRequest = fn
}

func (s *Server) SetLibrariesChangedCallback(fn func()) {
	s.onLibrariesChanged = fn
}

func (s *Server) notifyLibrariesChanged() {
	if s.onLibrariesChanged != nil {
		s.onLibrariesChanged()
	}
}

func (s *Server) SetAllowedMediaRoots(roots []string) {
	s.mediaRoots = storage.NormalizeRoots(roots)
}

func (s *Server) SetRuntimeRoot(root string) {
	previous := s.runtimeRoot
	s.runtimeRoot = storage.RuntimeRoot(root)
	if s.thumbnailRoot == "" || s.thumbnailRoot == storage.ThumbnailRoot(previous) {
		s.thumbnailRoot = storage.ThumbnailRoot(s.runtimeRoot)
	}
}

func (s *Server) SetThumbnailRoot(root string) {
	if root == "" {
		s.thumbnailRoot = storage.ThumbnailRoot(s.runtimeRoot)
		return
	}
	s.thumbnailRoot = filepath.Clean(root)
}

func (s *Server) SetMetadataAutoFetchDefault(enabled bool) {
	s.metadataAutoFetchDefault = enabled
}

func (s *Server) SetLogger(logger *slog.Logger) {
	if logger != nil {
		s.log = logger
	}
}

func writeJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
