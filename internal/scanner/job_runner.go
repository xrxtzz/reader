package scanner

import (
	"database/sql"
	"log/slog"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
)

type ScanJobRunner struct {
	db   *sql.DB
	log  *slog.Logger
	scan func(model.Library) error
}

func NewScanJobRunner(database *sql.DB, logger *slog.Logger, scanFn func(model.Library) error) *ScanJobRunner {
	return &ScanJobRunner{
		db:   database,
		log:  logger,
		scan: scanFn,
	}
}

func (r *ScanJobRunner) QueueLibraryScan(lib model.Library, runtime model.JobRuntimeDetails, options model.JobQueueOptions) (string, error) {
	jobID := uuid.New().String()
	now := db.Now()
	runtime.Progress = model.NormalizeJobProgress(runtime.Progress)
	attempt := options.Attempt
	if attempt <= 0 {
		attempt = 1
	}

	_, err := r.db.Exec(
		`INSERT INTO jobs (
			id, type, status, stage, progress, resource_id, library_id, source_type, source_path, target_path, quarantine_path, message, error_code, retryable, attempt, retry_of_job_id, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		jobID,
		model.JobTypeScan,
		model.JobStatusQueued,
		runtime.Stage,
		runtime.Progress,
		lib.ID,
		lib.ID,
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

	go r.run(jobID, lib)
	return jobID, nil
}

func (r *ScanJobRunner) run(jobID string, lib model.Library) {
	if err := r.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:    model.JobStageScanning,
		Progress: 0.35,
		Message:  "Scanning library contents",
	}); err != nil && r.log != nil {
		r.log.Error("failed to update scan job state", "job_id", jobID, "status", model.JobStatusRunning, "error", err)
	}

	if err := r.scan(lib); err != nil {
		if updateErr := r.setJobState(jobID, model.JobStatusFailed, model.JobRuntimeDetails{
			Stage:     model.JobStageFailed,
			Progress:  0.35,
			Message:   err.Error(),
			ErrorCode: "scan_failed",
		}); updateErr != nil && r.log != nil {
			r.log.Error("failed to persist failed scan job state", "job_id", jobID, "error", updateErr)
		}
		if r.log != nil {
			r.log.Error("scan job failed", "job_id", jobID, "library", lib.Name, "error", err)
		}
		return
	}

	if err := r.setJobState(jobID, model.JobStatusSucceeded, model.JobRuntimeDetails{
		Stage:    model.JobStagePublished,
		Progress: 1,
		Message:  "Library scan completed",
	}); err != nil && r.log != nil {
		r.log.Error("failed to persist successful scan job state", "job_id", jobID, "error", err)
	}
}

func (r *ScanJobRunner) setJobState(jobID string, status model.JobStatus, runtime model.JobRuntimeDetails) error {
	runtime.Progress = model.NormalizeJobProgress(runtime.Progress)
	_, err := r.db.Exec(
		"UPDATE jobs SET status = ?, stage = ?, progress = ?, message = ?, error_code = ?, updated_at = ? WHERE id = ?",
		status, runtime.Stage, runtime.Progress, runtime.Message, runtime.ErrorCode, db.Now(), jobID,
	)
	return err
}
