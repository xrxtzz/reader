package server

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/model"
)

func TestListQuarantineEntriesIncludesFilesystemState(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeBook)

	quarantinePath := filepath.Join(srv.quarantineRoot(), libraryID, "job-1", "guard.epub")
	if err := os.MkdirAll(filepath.Dir(quarantinePath), 0o755); err != nil {
		t.Fatalf("mkdir quarantine dir: %v", err)
	}
	if err := os.WriteFile(quarantinePath, []byte("quarantine-bytes"), 0o644); err != nil {
		t.Fatalf("write quarantine file: %v", err)
	}

	insertJobForTest(t, database, model.Job{
		ID:             uuid.New().String(),
		Type:           model.JobTypeUpload,
		Status:         model.JobStatusFailed,
		Stage:          model.JobStageFailed,
		LibraryID:      libraryID,
		SourceType:     model.JobSourceUpload,
		SourcePath:     "/data/staging/uploads/library-1/upload-1/guard.epub",
		TargetPath:     "/data/library/guard.epub",
		QuarantinePath: quarantinePath,
		Message:        "scan failed",
		ErrorCode:      "upload_scan_failed",
		Retryable:      true,
		Attempt:        1,
	})

	resp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/quarantine?library_id="+libraryID, nil)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}

	var entries []quarantineEntryResponse
	decodeJSONResponse(t, resp, &entries)
	if len(entries) != 1 {
		t.Fatalf("expected 1 quarantine entry, got %d", len(entries))
	}
	if !entries[0].Exists || entries[0].IsDirectory || entries[0].SizeBytes != int64(len("quarantine-bytes")) || entries[0].FileCount != 1 {
		t.Fatalf("unexpected quarantine filesystem state: %+v", entries[0])
	}
	if entries[0].LibraryID != libraryID || entries[0].LibraryName == "" || entries[0].JobType != model.JobTypeUpload {
		t.Fatalf("unexpected quarantine entry payload: %+v", entries[0])
	}
}
