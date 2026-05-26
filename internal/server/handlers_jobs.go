package server

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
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

	query := `SELECT
			id,
			type,
			status,
			COALESCE(stage, ''),
			COALESCE(progress, 0),
			COALESCE(resource_id, ''),
			COALESCE(library_id, ''),
			COALESCE(source_type, ''),
			COALESCE(source_path, ''),
			COALESCE(target_path, ''),
			COALESCE(quarantine_path, ''),
			COALESCE(message, ''),
			COALESCE(error_code, ''),
			COALESCE(retryable, 0),
			COALESCE(attempt, 1),
			COALESCE(retry_of_job_id, ''),
			created_at,
			updated_at
		FROM jobs`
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
		if err := rows.Scan(
			&job.ID,
			&job.Type,
			&job.Status,
			&job.Stage,
			&job.Progress,
			&job.ResourceID,
			&job.LibraryID,
			&job.SourceType,
			&job.SourcePath,
			&job.TargetPath,
			&job.QuarantinePath,
			&job.Message,
			&job.ErrorCode,
			&job.Retryable,
			&job.Attempt,
			&job.RetryOfJobID,
			&job.CreatedAt,
			&job.UpdatedAt,
		); err != nil {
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

func (s *Server) handleRetryJob(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	job, err := s.getJobByID(chi.URLParam(r, "id"))
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusNotFound, errorResponse{"job not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to load job"})
		return
	}
	if job.Status != model.JobStatusFailed {
		writeJSON(w, http.StatusConflict, errorResponse{"only failed jobs can be retried"})
		return
	}
	if !job.Retryable {
		writeJSON(w, http.StatusConflict, errorResponse{"job is not retryable"})
		return
	}

	jobID, resourceID, err := s.retryJob(job)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{err.Error()})
		return
	}

	writeJSON(w, http.StatusAccepted, jobAcceptedResponse{
		Status:     string(model.JobStatusQueued),
		JobID:      jobID,
		ResourceID: resourceID,
	})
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

func (s *Server) queueJob(jobType model.JobType, resourceID, libraryID string, runtime model.JobRuntimeDetails, options model.JobQueueOptions, runner func(string)) (string, error) {
	jobID := uuid.New().String()
	now := db.Now()
	runtime.Progress = model.NormalizeJobProgress(runtime.Progress)
	attempt := options.Attempt
	if attempt <= 0 {
		attempt = 1
	}
	_, err := s.db.Exec(
		`INSERT INTO jobs (
			id, type, status, stage, progress, resource_id, library_id, source_type, source_path, target_path, quarantine_path, message, error_code, retryable, attempt, retry_of_job_id, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		jobID,
		jobType,
		model.JobStatusQueued,
		runtime.Stage,
		runtime.Progress,
		resourceID,
		libraryID,
		runtime.SourceType,
		runtime.SourcePath,
		runtime.TargetPath,
		runtime.QuarantinePath,
		runtime.Message,
		runtime.ErrorCode,
		options.Retryable,
		attempt,
		options.RetryOfJobID,
		now,
		now,
	)
	if err != nil {
		return "", err
	}

	go runner(jobID)
	return jobID, nil
}

func (s *Server) runJob(jobID string, running model.JobRuntimeDetails, success model.JobRuntimeDetails, failureCode string, work func() error) {
	if err := s.setJobState(jobID, model.JobStatusRunning, running); err != nil && s.log != nil {
		s.log.Error("failed to update job status", "job_id", jobID, "status", model.JobStatusRunning, "error", err)
	}

	if err := work(); err != nil {
		failed := running
		failed.Stage = model.JobStageFailed
		failed.Message = err.Error()
		failed.ErrorCode = failureCode
		var coded interface{ Code() string }
		if errors.As(err, &coded) && coded.Code() != "" {
			failed.ErrorCode = coded.Code()
		}
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, failed); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed job state", "job_id", jobID, "error", updateErr)
		}
		if s.log != nil {
			s.log.Error("job failed", "job_id", jobID, "error", err)
		}
		return
	}

	if err := s.setJobState(jobID, model.JobStatusSucceeded, success); err != nil && s.log != nil {
		s.log.Error("failed to persist successful job state", "job_id", jobID, "error", err)
	}
}

func (s *Server) setJobState(jobID string, status model.JobStatus, runtime model.JobRuntimeDetails) error {
	runtime.Progress = model.NormalizeJobProgress(runtime.Progress)
	_, err := s.db.Exec(
		`UPDATE jobs
		 SET status = ?,
		     stage = ?,
		     progress = ?,
		     source_path = CASE WHEN ? != '' THEN ? ELSE source_path END,
		     target_path = CASE WHEN ? != '' THEN ? ELSE target_path END,
		     quarantine_path = CASE WHEN ? != '' THEN ? ELSE quarantine_path END,
		     message = ?,
		     error_code = ?,
		     updated_at = ?
		 WHERE id = ?`,
		status,
		runtime.Stage,
		runtime.Progress,
		runtime.SourcePath,
		runtime.SourcePath,
		runtime.TargetPath,
		runtime.TargetPath,
		runtime.QuarantinePath,
		runtime.QuarantinePath,
		runtime.Message,
		runtime.ErrorCode,
		db.Now(),
		jobID,
	)
	return err
}

func (s *Server) getJobByID(id string) (model.Job, error) {
	var job model.Job
	err := s.db.QueryRow(
		`SELECT
			id,
			type,
			status,
			COALESCE(stage, ''),
			COALESCE(progress, 0),
			COALESCE(resource_id, ''),
			COALESCE(library_id, ''),
			COALESCE(source_type, ''),
			COALESCE(source_path, ''),
			COALESCE(target_path, ''),
			COALESCE(quarantine_path, ''),
			COALESCE(message, ''),
			COALESCE(error_code, ''),
			COALESCE(retryable, 0),
			COALESCE(attempt, 1),
			COALESCE(retry_of_job_id, ''),
			created_at,
			updated_at
		FROM jobs
		WHERE id = ?`,
		id,
	).Scan(
		&job.ID,
		&job.Type,
		&job.Status,
		&job.Stage,
		&job.Progress,
		&job.ResourceID,
		&job.LibraryID,
		&job.SourceType,
		&job.SourcePath,
		&job.TargetPath,
		&job.QuarantinePath,
		&job.Message,
		&job.ErrorCode,
		&job.Retryable,
		&job.Attempt,
		&job.RetryOfJobID,
		&job.CreatedAt,
		&job.UpdatedAt,
	)
	return job, err
}
