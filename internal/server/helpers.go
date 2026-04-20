package server

import (
	"encoding/json"
	"net/http"

	"github.com/xrxtzz/reader/internal/model"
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

func (s *Server) SetScanCallback(fn func(model.Library)) {
	s.onScanRequest = fn
}

func writeJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
