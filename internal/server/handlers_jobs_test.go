package server

import (
	"database/sql"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
)

func TestListJobsFiltersByResourceID(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeBook)
	resourceID := uuid.New().String()

	matching := insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeMetadataRefresh,
		Status:     model.JobStatusSucceeded,
		ResourceID: resourceID,
		LibraryID:  libraryID,
		Message:    "matched",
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

func insertJobForTest(t *testing.T, database *sql.DB, job model.Job) model.Job {
	t.Helper()

	now := db.Now()

	if _, err := database.Exec(
		"INSERT INTO jobs (id, type, status, resource_id, library_id, message, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		job.ID,
		job.Type,
		job.Status,
		job.ResourceID,
		job.LibraryID,
		job.Message,
		now,
		now,
	); err != nil {
		t.Fatalf("insert job: %v", err)
	}

	return job
}
