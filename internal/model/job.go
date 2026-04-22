package model

import (
	"math"

	"github.com/xrxtzz/reader/internal/db"
)

type JobType string
type JobStatus string
type JobStage string
type JobSourceType string

const (
	JobTypeScan            JobType = "scan"
	JobTypeUpload          JobType = "upload"
	JobTypeManualImport    JobType = "manual_import"
	JobTypeMetadataRefresh JobType = "metadata_refresh"
	JobTypeThumbnail       JobType = "thumbnail"
	JobTypeTextExtract     JobType = "text_extract"

	JobStatusQueued    JobStatus = "queued"
	JobStatusRunning   JobStatus = "running"
	JobStatusSucceeded JobStatus = "succeeded"
	JobStatusFailed    JobStatus = "failed"

	JobStageAccepted            JobStage = "accepted"
	JobStageStaged              JobStage = "staged"
	JobStageImporting           JobStage = "importing"
	JobStageScanning            JobStage = "scanning"
	JobStageRefreshingMetadata  JobStage = "refreshing_metadata"
	JobStageApplyingMetadata    JobStage = "applying_metadata"
	JobStageGeneratingThumbnail JobStage = "generating_thumbnail"
	JobStageExtractingText      JobStage = "extracting_text"
	JobStagePublished           JobStage = "published"
	JobStageFailed              JobStage = "failed"

	JobSourceLibraryScanRequest     JobSourceType = "library_scan_request"
	JobSourceWatchFolder            JobSourceType = "watch_folder"
	JobSourceUpload                 JobSourceType = "upload"
	JobSourceScheduler              JobSourceType = "scheduler"
	JobSourceManualImport           JobSourceType = "manual_import"
	JobSourceMetadataRefreshRequest JobSourceType = "metadata_refresh_request"
	JobSourceProcessingSweep        JobSourceType = "processing_sweep"
)

type Job struct {
	ID             string        `json:"id"`
	Type           JobType       `json:"type"`
	Status         JobStatus     `json:"status"`
	Stage          JobStage      `json:"stage,omitempty"`
	Progress       float64       `json:"progress"`
	ResourceID     string        `json:"resource_id,omitempty"`
	LibraryID      string        `json:"library_id,omitempty"`
	SourceType     JobSourceType `json:"source_type,omitempty"`
	SourcePath     string        `json:"source_path,omitempty"`
	TargetPath     string        `json:"target_path,omitempty"`
	QuarantinePath string        `json:"quarantine_path,omitempty"`
	Message        string        `json:"message,omitempty"`
	ErrorCode      string        `json:"error_code,omitempty"`
	Retryable      bool          `json:"retryable"`
	Attempt        int           `json:"attempt"`
	RetryOfJobID   string        `json:"retry_of_job_id,omitempty"`
	CreatedAt      db.Time       `json:"created_at"`
	UpdatedAt      db.Time       `json:"updated_at"`
}

type JobRuntimeDetails struct {
	Stage          JobStage
	Progress       float64
	SourceType     JobSourceType
	SourcePath     string
	TargetPath     string
	QuarantinePath string
	Message        string
	ErrorCode      string
}

type JobQueueOptions struct {
	Retryable    bool
	Attempt      int
	RetryOfJobID string
}

func NormalizeJobProgress(value float64) float64 {
	if math.IsNaN(value) || math.IsInf(value, 0) {
		return 0
	}
	if value < 0 {
		return 0
	}
	if value > 1 {
		return 1
	}
	return math.Round(value*100) / 100
}
