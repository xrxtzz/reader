package server

import (
	"net/http"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
)

type jobAcceptedResponse struct {
	Status     string `json:"status"`
	JobID      string `json:"job_id"`
	ResourceID string `json:"resource_id"`
}

func (s *Server) handleListJobs(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	query := "SELECT id, type, status, COALESCE(resource_id, ''), COALESCE(library_id, ''), COALESCE(message, ''), created_at, updated_at FROM jobs"
	args := make([]any, 0, 4)
	clauses := make([]string, 0, 4)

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
	if resourceID := r.URL.Query().Get("resource_id"); resourceID != "" {
		clauses = append(clauses, "resource_id = ?")
		args = append(args, resourceID)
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

func (s *Server) queueJob(jobType model.JobType, resourceID, libraryID string, runner func(string)) (string, error) {
	jobID := uuid.New().String()
	now := db.Now()
	_, err := s.db.Exec(
		"INSERT INTO jobs (id, type, status, resource_id, library_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
		jobID, jobType, model.JobStatusQueued, resourceID, libraryID, now, now,
	)
	if err != nil {
		return "", err
	}

	go runner(jobID)
	return jobID, nil
}

func (s *Server) runJob(jobID string, work func() error) {
	if err := s.setJobState(jobID, model.JobStatusRunning, ""); err != nil && s.log != nil {
		s.log.Error("failed to update job status", "job_id", jobID, "status", model.JobStatusRunning, "error", err)
	}

	if err := work(); err != nil {
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, err.Error()); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed job state", "job_id", jobID, "error", updateErr)
		}
		if s.log != nil {
			s.log.Error("job failed", "job_id", jobID, "error", err)
		}
		return
	}

	if err := s.setJobState(jobID, model.JobStatusSucceeded, ""); err != nil && s.log != nil {
		s.log.Error("failed to persist successful job state", "job_id", jobID, "error", err)
	}
}

func (s *Server) setJobState(jobID string, status model.JobStatus, message string) error {
	_, err := s.db.Exec(
		"UPDATE jobs SET status = ?, message = ?, updated_at = ? WHERE id = ?",
		status, message, db.Now(), jobID,
	)
	return err
}
