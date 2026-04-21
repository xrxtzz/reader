package model

import "github.com/xrxtzz/reader/internal/db"

type JobType string
type JobStatus string

const (
	JobTypeScan            JobType = "scan"
	JobTypeManualImport    JobType = "manual_import"
	JobTypeMetadataRefresh JobType = "metadata_refresh"

	JobStatusQueued    JobStatus = "queued"
	JobStatusRunning   JobStatus = "running"
	JobStatusSucceeded JobStatus = "succeeded"
	JobStatusFailed    JobStatus = "failed"
)

type Job struct {
	ID         string    `json:"id"`
	Type       JobType   `json:"type"`
	Status     JobStatus `json:"status"`
	ResourceID string    `json:"resource_id,omitempty"`
	LibraryID  string    `json:"library_id,omitempty"`
	Message    string    `json:"message,omitempty"`
	CreatedAt  db.Time   `json:"created_at"`
	UpdatedAt  db.Time   `json:"updated_at"`
}
