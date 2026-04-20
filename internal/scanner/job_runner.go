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

func (r *ScanJobRunner) QueueLibraryScan(lib model.Library) (string, error) {
	jobID := uuid.New().String()
	now := db.Now()

	_, err := r.db.Exec(
		"INSERT INTO jobs (id, type, status, resource_id, library_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
		jobID, model.JobTypeScan, model.JobStatusQueued, lib.ID, lib.ID, now, now,
	)
	if err != nil {
		return "", err
	}

	go r.run(jobID, lib)
	return jobID, nil
}

func (r *ScanJobRunner) run(jobID string, lib model.Library) {
	if err := r.setJobState(jobID, model.JobStatusRunning, ""); err != nil && r.log != nil {
		r.log.Error("failed to update scan job state", "job_id", jobID, "status", model.JobStatusRunning, "error", err)
	}

	if err := r.scan(lib); err != nil {
		if updateErr := r.setJobState(jobID, model.JobStatusFailed, err.Error()); updateErr != nil && r.log != nil {
			r.log.Error("failed to persist failed scan job state", "job_id", jobID, "error", updateErr)
		}
		if r.log != nil {
			r.log.Error("scan job failed", "job_id", jobID, "library", lib.Name, "error", err)
		}
		return
	}

	if err := r.setJobState(jobID, model.JobStatusSucceeded, ""); err != nil && r.log != nil {
		r.log.Error("failed to persist successful scan job state", "job_id", jobID, "error", err)
	}
}

func (r *ScanJobRunner) setJobState(jobID string, status model.JobStatus, message string) error {
	_, err := r.db.Exec(
		"UPDATE jobs SET status = ?, message = ?, updated_at = ? WHERE id = ?",
		status, message, db.Now(), jobID,
	)
	return err
}
