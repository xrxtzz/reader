package server

import (
	"database/sql"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
)

func TestListJobsFiltersByResourceID(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeBook)
	resourceID := uuid.New().String()

	matching := insertJobForTest(t, database, model.Job{
		ID:             uuid.New().String(),
		Type:           model.JobTypeMetadataRefresh,
		Status:         model.JobStatusSucceeded,
		Stage:          model.JobStageApplyingMetadata,
		Progress:       0.8,
		ResourceID:     resourceID,
		LibraryID:      libraryID,
		SourceType:     model.JobSourceMetadataRefreshRequest,
		QuarantinePath: "/data/quarantine/library-1/job-1/guard.epub",
		Message:        "matched",
		ErrorCode:      "metadata_refresh_failed",
		Retryable:      true,
		Attempt:        2,
		RetryOfJobID:   "job-parent",
	})
	insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeMetadataRefresh,
		Status:     model.JobStatusSucceeded,
		ResourceID: uuid.New().String(),
		LibraryID:  libraryID,
		Message:    "other resource",
	})
	insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeScan,
		Status:     model.JobStatusQueued,
		ResourceID: "",
		LibraryID:  libraryID,
		Message:    "no resource",
	})

	resp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/jobs?resource_id="+resourceID, nil)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}

	var jobs []model.Job
	decodeJSONResponse(t, resp, &jobs)

	if len(jobs) != 1 {
		t.Fatalf("expected 1 job, got %d: %+v", len(jobs), jobs)
	}
	if jobs[0].ID != matching.ID || jobs[0].ResourceID != resourceID {
		t.Fatalf("unexpected filtered job: %+v", jobs[0])
	}
	if jobs[0].Stage != model.JobStageApplyingMetadata || jobs[0].Progress != 0.8 || jobs[0].SourceType != model.JobSourceMetadataRefreshRequest || jobs[0].ErrorCode != "metadata_refresh_failed" || !jobs[0].Retryable || jobs[0].Attempt != 2 || jobs[0].RetryOfJobID != "job-parent" || jobs[0].QuarantinePath == "" {
		t.Fatalf("expected runtime job fields to round-trip, got %+v", jobs[0])
	}
}

func TestListJobsFiltersByResourceIDAlongsideExistingFilters(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	targetLibraryID := insertTestLibrary(t, database, model.LibraryTypeBook)
	otherLibraryID := insertTestLibrary(t, database, model.LibraryTypePaper)
	resourceID := uuid.New().String()

	matching := insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeMetadataRefresh,
		Status:     model.JobStatusSucceeded,
		ResourceID: resourceID,
		LibraryID:  targetLibraryID,
		Message:    "matched",
	})
	insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeScan,
		Status:     model.JobStatusSucceeded,
		ResourceID: resourceID,
		LibraryID:  targetLibraryID,
		Message:    "wrong type",
	})
	insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeMetadataRefresh,
		Status:     model.JobStatusQueued,
		ResourceID: resourceID,
		LibraryID:  targetLibraryID,
		Message:    "wrong status",
	})
	insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeMetadataRefresh,
		Status:     model.JobStatusSucceeded,
		ResourceID: resourceID,
		LibraryID:  otherLibraryID,
		Message:    "wrong library",
	})
	insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeMetadataRefresh,
		Status:     model.JobStatusSucceeded,
		ResourceID: uuid.New().String(),
		LibraryID:  targetLibraryID,
		Message:    "wrong resource",
	})

	resp := performJSONRequest(
		t,
		srv,
		token,
		http.MethodGet,
		"/api/v1/jobs?type=metadata_refresh&status=succeeded&library_id="+targetLibraryID+"&resource_id="+resourceID,
		nil,
	)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}

	var jobs []model.Job
	decodeJSONResponse(t, resp, &jobs)

	if len(jobs) != 1 {
		t.Fatalf("expected 1 job, got %d: %+v", len(jobs), jobs)
	}
	if jobs[0].ID != matching.ID {
		t.Fatalf("unexpected filtered job: %+v", jobs[0])
	}
	if jobs[0].Type != model.JobTypeMetadataRefresh || jobs[0].Status != model.JobStatusSucceeded || jobs[0].LibraryID != targetLibraryID || jobs[0].ResourceID != resourceID {
		t.Fatalf("returned job does not satisfy requested filters: %+v", jobs[0])
	}
}

func TestRetryFailedScanJobQueuesNewAttempt(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeBook)
	library, err := srv.getLibraryByID(libraryID)
	if err != nil {
		t.Fatalf("get library: %v", err)
	}

	done := make(chan string, 1)
	srv.SetScanCallback(func(lib model.Library) error {
		done <- lib.ID
		return nil
	})

	failed := insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeScan,
		Status:     model.JobStatusFailed,
		Stage:      model.JobStageFailed,
		Progress:   0.35,
		ResourceID: libraryID,
		LibraryID:  libraryID,
		SourceType: model.JobSourceLibraryScanRequest,
		SourcePath: library.Path,
		Message:    "scan failed",
		ErrorCode:  "scan_failed",
		Retryable:  true,
		Attempt:    1,
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/jobs/"+failed.ID+"/retry", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack jobAcceptedResponse
	decodeJSONResponse(t, resp, &ack)
	if ack.JobID == "" || ack.ResourceID != libraryID {
		t.Fatalf("unexpected retry ack: %+v", ack)
	}

	select {
	case got := <-done:
		if got != libraryID {
			t.Fatalf("expected retry callback for %q, got %q", libraryID, got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for retried scan callback")
	}

	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	var attempt int
	var retryOf string
	if err := database.QueryRow("SELECT attempt, COALESCE(retry_of_job_id, '') FROM jobs WHERE id = ?", ack.JobID).Scan(&attempt, &retryOf); err != nil {
		t.Fatalf("query retried job: %v", err)
	}
	if attempt != 2 || retryOf != failed.ID {
		t.Fatalf("unexpected retry metadata: attempt=%d retry_of=%q", attempt, retryOf)
	}
}

func insertJobForTest(t *testing.T, database *sql.DB, job model.Job) model.Job {
	t.Helper()

	now := db.Now()
	if job.Attempt == 0 {
		job.Attempt = 1
	}

	if _, err := database.Exec(
		`INSERT INTO jobs (
			id, type, status, stage, progress, resource_id, library_id, source_type, source_path, target_path, quarantine_path, message, error_code, retryable, attempt, retry_of_job_id, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		job.ID,
		job.Type,
		job.Status,
		job.Stage,
		job.Progress,
		job.ResourceID,
		job.LibraryID,
		job.SourceType,
		job.SourcePath,
		job.TargetPath,
		job.QuarantinePath,
		job.Message,
		job.ErrorCode,
		job.Retryable,
		job.Attempt,
		job.RetryOfJobID,
		now,
		now,
	); err != nil {
		t.Fatalf("insert job: %v", err)
	}

	return job
}
