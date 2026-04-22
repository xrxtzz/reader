package server

import (
	"archive/zip"
	"database/sql"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/scanner"
)

func TestQueuePendingBookProcessingGeneratesThumbnailAndTextExtract(t *testing.T) {
	srv, database, _ := newLibraryTestServer(t, nil, nil)
	libraryDir := t.TempDir()
	libraryID := insertProcessingTestLibrary(t, database, model.LibraryTypeBook, libraryDir)

	bookPath := filepath.Join(libraryDir, "field-guide.txt")
	if err := os.WriteFile(bookPath, []byte("Chapter One\nHello reader.\n\nChapter Two\nKeep going."), 0o644); err != nil {
		t.Fatalf("write book source: %v", err)
	}

	bookID := uuid.New().String()
	if _, err := database.Exec(
		`INSERT INTO books (id, library_id, title, author, format, file_path, file_size, added_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		bookID,
		libraryID,
		"Field Guide",
		"Reader One",
		"txt",
		bookPath,
		52,
		db.Now(),
		db.Now(),
	); err != nil {
		t.Fatalf("insert book: %v", err)
	}

	library, err := srv.getLibraryByID(libraryID)
	if err != nil {
		t.Fatalf("get library: %v", err)
	}
	if err := srv.queuePendingProcessingForLibrary(library); err != nil {
		t.Fatalf("queue pending processing: %v", err)
	}

	thumbnailJob := waitForResourceJobStatus(t, database, model.JobTypeThumbnail, bookID, model.JobStatusSucceeded)
	textJob := waitForResourceJobStatus(t, database, model.JobTypeTextExtract, bookID, model.JobStatusSucceeded)

	if thumbnailJob.TargetPath == "" || !strings.HasSuffix(thumbnailJob.TargetPath, ".svg") {
		t.Fatalf("expected svg thumbnail target path, got %+v", thumbnailJob)
	}
	if textJob.TargetPath == "" || !strings.HasSuffix(textJob.TargetPath, ".txt") {
		t.Fatalf("expected txt extraction target path, got %+v", textJob)
	}

	var coverPath string
	if err := database.QueryRow("SELECT COALESCE(cover_path, '') FROM books WHERE id = ?", bookID).Scan(&coverPath); err != nil {
		t.Fatalf("query book cover path: %v", err)
	}
	if coverPath != thumbnailJob.TargetPath {
		t.Fatalf("book cover path = %q, want %q", coverPath, thumbnailJob.TargetPath)
	}

	coverBytes, err := os.ReadFile(coverPath)
	if err != nil {
		t.Fatalf("read cover file: %v", err)
	}
	if !strings.Contains(string(coverBytes), "<svg") || !strings.Contains(string(coverBytes), "Field Guide") {
		t.Fatalf("unexpected cover contents: %s", string(coverBytes))
	}

	extractBytes, err := os.ReadFile(textJob.TargetPath)
	if err != nil {
		t.Fatalf("read text extract: %v", err)
	}
	if got := string(extractBytes); !strings.Contains(got, "Hello reader.") || !strings.Contains(got, "Keep going.") {
		t.Fatalf("unexpected extracted text: %q", got)
	}
}

func TestRetryFailedTextExtractJobQueuesNewAttempt(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	libraryDir := t.TempDir()
	libraryID := insertProcessingTestLibrary(t, database, model.LibraryTypeBook, libraryDir)

	bookPath := filepath.Join(libraryDir, "retry.txt")
	if err := os.WriteFile(bookPath, []byte("Retry me"), 0o644); err != nil {
		t.Fatalf("write book source: %v", err)
	}

	bookID := uuid.New().String()
	if _, err := database.Exec(
		`INSERT INTO books (id, library_id, title, author, format, file_path, file_size, added_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		bookID,
		libraryID,
		"Retry",
		"",
		"txt",
		bookPath,
		8,
		db.Now(),
		db.Now(),
	); err != nil {
		t.Fatalf("insert book: %v", err)
	}

	failed := insertJobForTest(t, database, model.Job{
		ID:         uuid.New().String(),
		Type:       model.JobTypeTextExtract,
		Status:     model.JobStatusFailed,
		Stage:      model.JobStageFailed,
		Progress:   0.45,
		ResourceID: bookID,
		LibraryID:  libraryID,
		SourceType: model.JobSourceProcessingSweep,
		SourcePath: bookPath,
		TargetPath: srv.textExtractPath(model.LibraryTypeBook, bookID),
		Message:    "previous extraction failed",
		ErrorCode:  "text_extract_failed",
		Retryable:  true,
		Attempt:    1,
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/jobs/"+failed.ID+"/retry", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack jobAcceptedResponse
	decodeJSONResponse(t, resp, &ack)
	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	var attempt int
	var retryOf string
	if err := database.QueryRow("SELECT attempt, COALESCE(retry_of_job_id, '') FROM jobs WHERE id = ?", ack.JobID).Scan(&attempt, &retryOf); err != nil {
		t.Fatalf("query retry metadata: %v", err)
	}
	if attempt != 2 || retryOf != failed.ID {
		t.Fatalf("unexpected retry metadata: attempt=%d retry_of=%q", attempt, retryOf)
	}

	extractBytes, err := os.ReadFile(srv.textExtractPath(model.LibraryTypeBook, bookID))
	if err != nil {
		t.Fatalf("read extracted text: %v", err)
	}
	if string(extractBytes) != "Retry me" {
		t.Fatalf("unexpected extracted text: %q", string(extractBytes))
	}
}

func TestRunScanJobQueuesProcessingForScannedBook(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	bookPath := filepath.Join(libraryDir, "scan.txt")
	if err := os.WriteFile(bookPath, []byte("Scanned content"), 0o644); err != nil {
		t.Fatalf("write scanned book: %v", err)
	}

	srv, database, token := newLibraryTestServer(t, []string{root}, nil)
	sc := scanner.New(database, slog.New(slog.NewTextHandler(ioDiscard{}, nil)), nil)
	srv.SetScanCallback(sc.ScanLibrary)

	created := createLibraryForTest(t, srv, token, map[string]any{
		"name": "Scanned Books",
		"type": "book",
		"path": libraryDir,
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/scan", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack jobAcceptedResponse
	decodeJSONResponse(t, resp, &ack)
	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	var bookID string
	if err := database.QueryRow("SELECT id FROM books WHERE library_id = ?", created.ID).Scan(&bookID); err != nil {
		t.Fatalf("query scanned book: %v", err)
	}

	thumbnailJob := waitForResourceJobStatus(t, database, model.JobTypeThumbnail, bookID, model.JobStatusSucceeded)
	textJob := waitForResourceJobStatus(t, database, model.JobTypeTextExtract, bookID, model.JobStatusSucceeded)

	if !strings.HasPrefix(thumbnailJob.TargetPath, srv.thumbnailRootPath()) {
		t.Fatalf("expected thumbnail under runtime root, got %q", thumbnailJob.TargetPath)
	}
	if !strings.HasPrefix(textJob.TargetPath, srv.derivedTextRoot()) {
		t.Fatalf("expected text extract under derived root, got %q", textJob.TargetPath)
	}
}

func TestQueuePendingMangaProcessingMaterializesManagedCover(t *testing.T) {
	srv, database, _ := newLibraryTestServer(t, nil, nil)
	libraryDir := t.TempDir()
	libraryID := insertProcessingTestLibrary(t, database, model.LibraryTypeManga, libraryDir)

	seriesID := uuid.New().String()
	chapterID := uuid.New().String()
	chapterPath := filepath.Join(libraryDir, "chapter-1.cbz")
	writeTestZip(t, chapterPath, map[string][]byte{
		"001.jpg": []byte("jpeg-data"),
	})

	if _, err := database.Exec(
		`INSERT INTO manga_series (id, library_id, title, added_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
		seriesID,
		libraryID,
		"Managed Cover",
		db.Now(),
		db.Now(),
	); err != nil {
		t.Fatalf("insert series: %v", err)
	}
	if _, err := database.Exec(
		`INSERT INTO manga_chapters (id, series_id, title, chapter_number, source_type, source_path, page_count, file_size, sort_order, added_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		chapterID,
		seriesID,
		"Chapter 1",
		1,
		"zip",
		chapterPath,
		1,
		9,
		1000,
		db.Now(),
	); err != nil {
		t.Fatalf("insert chapter: %v", err)
	}

	library, err := srv.getLibraryByID(libraryID)
	if err != nil {
		t.Fatalf("get library: %v", err)
	}
	if err := srv.queuePendingProcessingForLibrary(library); err != nil {
		t.Fatalf("queue pending processing: %v", err)
	}

	job := waitForResourceJobStatus(t, database, model.JobTypeThumbnail, seriesID, model.JobStatusSucceeded)
	if !strings.HasSuffix(job.TargetPath, ".jpg") {
		t.Fatalf("expected zip-derived jpg thumbnail, got %q", job.TargetPath)
	}

	var coverPath string
	if err := database.QueryRow("SELECT COALESCE(cover_path, '') FROM manga_series WHERE id = ?", seriesID).Scan(&coverPath); err != nil {
		t.Fatalf("query manga cover path: %v", err)
	}
	if coverPath != job.TargetPath {
		t.Fatalf("manga cover path = %q, want %q", coverPath, job.TargetPath)
	}

	coverBytes, err := os.ReadFile(coverPath)
	if err != nil {
		t.Fatalf("read manga cover: %v", err)
	}
	if string(coverBytes) != "jpeg-data" {
		t.Fatalf("unexpected manga cover bytes: %q", string(coverBytes))
	}
}

func insertProcessingTestLibrary(t *testing.T, database *sql.DB, libraryType model.LibraryType, path string) string {
	t.Helper()

	libraryID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO libraries (id, name, type, path, scan_mode, writable, import_policy, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		libraryID,
		fmt.Sprintf("Test %s", libraryType),
		libraryType,
		path,
		"manual",
		1,
		"copy",
		db.Now(),
	); err != nil {
		t.Fatalf("insert processing test library: %v", err)
	}
	return libraryID
}

func waitForResourceJobStatus(t *testing.T, database *sql.DB, jobType model.JobType, resourceID string, expected model.JobStatus) model.Job {
	t.Helper()

	deadline := time.Now().Add(2 * time.Second)
	for {
		var job model.Job
		err := database.QueryRow(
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
			 WHERE type = ? AND resource_id = ?
			 ORDER BY created_at DESC
			 LIMIT 1`,
			jobType,
			resourceID,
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
		if err == nil {
			if job.Status == expected {
				return job
			}
			if job.Status == model.JobStatusFailed {
				t.Fatalf("job %q for resource %q failed unexpectedly: %s", job.Type, resourceID, job.Message)
			}
		} else if err != sql.ErrNoRows {
			t.Fatalf("query resource job: %v", err)
		}

		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s job on resource %q", jobType, resourceID)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func writeTestZip(t *testing.T, targetPath string, files map[string][]byte) {
	t.Helper()

	file, err := os.Create(targetPath)
	if err != nil {
		t.Fatalf("create zip: %v", err)
	}
	defer file.Close()

	writer := zip.NewWriter(file)
	for name, body := range files {
		entry, err := writer.Create(name)
		if err != nil {
			t.Fatalf("create zip entry: %v", err)
		}
		if _, err := entry.Write(body); err != nil {
			t.Fatalf("write zip entry: %v", err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("close zip writer: %v", err)
	}
}
