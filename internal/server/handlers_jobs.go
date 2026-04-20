package server

import (
	"net/http"

	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/model"
)

func (s *Server) handleListJobs(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	query := "SELECT id, type, status, COALESCE(resource_id, ''), COALESCE(library_id, ''), COALESCE(message, ''), created_at, updated_at FROM jobs"
	args := make([]any, 0, 3)
	clauses := make([]string, 0, 3)

	if jobType := r.URL.Query().Get("type"); jobType != "" {
		clauses = append(clauses, "type = ?")
		args = append(args, jobType)
	}
	if status := r.URL.Query().Get("status"); status != "" {
		clauses = append(clauses, "status = ?")
		args = append(args, status)
	}
	if libraryID := r.URL.Query().Get("library_id"); libraryID != "" {
		clauses = append(clauses, "library_id = ?")
		args = append(args, libraryID)
	}
	if len(clauses) > 0 {
		query += " WHERE " + joinClauses(clauses)
	}
	query += " ORDER BY created_at DESC"

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list jobs"})
		return
	}
	defer rows.Close()

	jobs := make([]model.Job, 0)
	for rows.Next() {
		var job model.Job
		if err := rows.Scan(&job.ID, &job.Type, &job.Status, &job.ResourceID, &job.LibraryID, &job.Message, &job.CreatedAt, &job.UpdatedAt); err != nil {
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to scan jobs"})
			return
		}
		jobs = append(jobs, job)
	}
	if err := rows.Err(); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list jobs"})
		return
	}

	writeJSON(w, http.StatusOK, jobs)
}

func joinClauses(clauses []string) string {
	switch len(clauses) {
	case 0:
		return ""
	case 1:
		return clauses[0]
	}

	out := clauses[0]
	for _, clause := range clauses[1:] {
		out += " AND " + clause
	}
	return out
}
