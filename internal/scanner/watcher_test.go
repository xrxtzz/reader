package scanner

import (
	"database/sql"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
)

func TestWatcherRescanLibraryContainingQueuesSucceededJob(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	libraryPath := t.TempDir()
	triggerPath := filepath.Join(libraryPath, "incoming.txt")
	if err := os.WriteFile(triggerPath, []byte("watch me"), 0o644); err != nil {
		t.Fatalf("write trigger file: %v", err)
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Watched Books",
		Type:         model.LibraryTypeBook,
		Path:         libraryPath,
		ScanMode:     "auto",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})

	sc := New(database, logger, nil)
	jobRunner := NewScanJobRunner(database, logger, sc.ScanLibrary)
	w := &Watcher{db: database, scanner: sc, jobRunner: jobRunner, log: logger}

	w.rescanLibraryContaining(triggerPath)

	jobID, message := waitForScannerLibraryJob(t, database, lib.ID, model.JobStatusSucceeded)
	if message != "" {
		t.Fatalf("expected succeeded watcher job %q to have empty message, got %q", jobID, message)
	}

	var books int
	if err := database.QueryRow("SELECT COUNT(*) FROM books WHERE library_id = ?", lib.ID).Scan(&books); err != nil {
		t.Fatalf("count books: %v", err)
	}
	if books != 1 {
		t.Fatalf("expected 1 scanned book, got %d", books)
	}
}

func TestWatcherDetectsNestedFileCreateAndQueuesSucceededJob(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	libraryPath := t.TempDir()
	nestedPath := filepath.Join(libraryPath, "nested", "volume-1")
	if err := os.MkdirAll(nestedPath, 0o755); err != nil {
		t.Fatalf("mkdir nested path: %v", err)
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Watched Nested Books",
		Type:         model.LibraryTypeBook,
		Path:         libraryPath,
		ScanMode:     "auto",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})

	sc := New(database, logger, nil)
	jobRunner := NewScanJobRunner(database, logger, sc.ScanLibrary)
	w, err := NewWatcher(database, sc, jobRunner, logger)
	if err != nil {
		t.Fatalf("new watcher: %v", err)
	}
	defer w.Close()

	w.Start()
	w.WatchAllLibraries()

	triggerPath := filepath.Join(nestedPath, "opening-watch.epub")
	if err := os.WriteFile(triggerPath, []byte("watch me"), 0o644); err != nil {
		t.Fatalf("write nested trigger file: %v", err)
	}

	jobID, message := waitForScannerLibraryJob(t, database, lib.ID, model.JobStatusSucceeded)
	if message != "" {
		t.Fatalf("expected succeeded watcher job %q to have empty message, got %q", jobID, message)
	}

	var books int
	if err := database.QueryRow("SELECT COUNT(*) FROM books WHERE library_id = ?", lib.ID).Scan(&books); err != nil {
		t.Fatalf("count books: %v", err)
	}
	if books != 1 {
		t.Fatalf("expected 1 scanned book, got %d", books)
	}
}

func TestWatcherRescanLibraryContainingQueuesFailedJob(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	libraryPath := filepath.Join(t.TempDir(), "not-a-directory")
	if err := os.WriteFile(libraryPath, []byte("not a directory"), 0o644); err != nil {
		t.Fatalf("write non-directory path: %v", err)
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Broken Watch",
		Type:         model.LibraryTypeManga,
		Path:         libraryPath,
		ScanMode:     "auto",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})

	sc := New(database, logger, nil)
	jobRunner := NewScanJobRunner(database, logger, sc.ScanLibrary)
	w := &Watcher{db: database, scanner: sc, jobRunner: jobRunner, log: logger}

	w.rescanLibraryContaining(libraryPath)

	_, message := waitForScannerLibraryJob(t, database, lib.ID, model.JobStatusFailed)
	if message == "" {
		t.Fatal("expected failed watcher job to persist an error message")
	}
}

func TestWatcherRescanLibraryContainingSkipsManualLibraries(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	libraryPath := t.TempDir()
	triggerPath := filepath.Join(libraryPath, "incoming.txt")
	if err := os.WriteFile(triggerPath, []byte("watch me"), 0o644); err != nil {
		t.Fatalf("write trigger file: %v", err)
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Manual Books",
		Type:         model.LibraryTypeBook,
		Path:         libraryPath,
		ScanMode:     "manual",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})

	sc := New(database, logger, nil)
	jobRunner := NewScanJobRunner(database, logger, sc.ScanLibrary)
	w := &Watcher{db: database, scanner: sc, jobRunner: jobRunner, log: logger}

	w.rescanLibraryContaining(triggerPath)

	var jobs int
	if err := database.QueryRow("SELECT COUNT(*) FROM jobs WHERE library_id = ?", lib.ID).Scan(&jobs); err != nil {
		t.Fatalf("count jobs: %v", err)
	}
	if jobs != 0 {
		t.Fatalf("expected manual library to ignore watcher rescans, got %d jobs", jobs)
	}
}

func TestWatcherDeleteEventRemovesMissingBookRecord(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	libraryPath := t.TempDir()
	triggerPath := filepath.Join(libraryPath, "gone.epub")
	if err := os.WriteFile(triggerPath, []byte("watch me"), 0o644); err != nil {
		t.Fatalf("write trigger file: %v", err)
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Delete Watch",
		Type:         model.LibraryTypeBook,
		Path:         libraryPath,
		ScanMode:     "auto",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})

	sc := New(database, logger, nil)
	if err := sc.ScanLibrary(lib); err != nil {
		t.Fatalf("initial scan: %v", err)
	}

	var books int
	if err := database.QueryRow("SELECT COUNT(*) FROM books WHERE library_id = ?", lib.ID).Scan(&books); err != nil {
		t.Fatalf("count books: %v", err)
	}
	if books != 1 {
		t.Fatalf("expected 1 scanned book before delete, got %d", books)
	}

	jobRunner := NewScanJobRunner(database, logger, sc.ScanLibrary)
	w, err := NewWatcher(database, sc, jobRunner, logger)
	if err != nil {
		t.Fatalf("new watcher: %v", err)
	}
	defer w.Close()

	w.Start()
	w.WatchAllLibraries()

	if err := os.Remove(triggerPath); err != nil {
		t.Fatalf("remove trigger file: %v", err)
	}

	waitForScannerLibraryJob(t, database, lib.ID, model.JobStatusSucceeded)

	if err := database.QueryRow("SELECT COUNT(*) FROM books WHERE library_id = ?", lib.ID).Scan(&books); err != nil {
		t.Fatalf("count books after delete: %v", err)
	}
	if books != 0 {
		t.Fatalf("expected missing book to be removed after watcher rescan, got %d", books)
	}
}

func openScannerTestDB(t *testing.T) *sql.DB {
	t.Helper()

	dbPath := filepath.Join(t.TempDir(), "reader.db")
	database, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() {
		database.Close()
	})

	if err := db.Migrate(database); err != nil {
		t.Fatalf("migrate db: %v", err)
	}

	return database
}

func insertScannerTestLibrary(t *testing.T, database *sql.DB, lib model.Library) model.Library {
	t.Helper()

	if lib.ID == "" {
		lib.ID = uuid.New().String()
	}
	if lib.ScanMode == "" {
		lib.ScanMode = "auto"
	}
	if lib.ImportPolicy == "" {
		lib.ImportPolicy = model.ImportReference
	}

	_, err := database.Exec(
		"INSERT INTO libraries (id, name, type, path, scan_mode, writable, import_policy, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		lib.ID, lib.Name, lib.Type, lib.Path, lib.ScanMode, lib.Writable, lib.ImportPolicy, db.Now(),
	)
	if err != nil {
		t.Fatalf("insert library: %v", err)
	}

	return lib
}

func waitForScannerLibraryJob(t *testing.T, database *sql.DB, libraryID string, expected model.JobStatus) (string, string) {
	t.Helper()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var jobID, status, message string
		err := database.QueryRow(
			"SELECT id, status, COALESCE(message, '') FROM jobs WHERE type = ? AND library_id = ? ORDER BY created_at DESC LIMIT 1",
			model.JobTypeScan, libraryID,
		).Scan(&jobID, &status, &message)
		if err == nil && status == string(expected) {
			return jobID, message
		}
		if err != nil && err != sql.ErrNoRows {
			t.Fatalf("query watcher job: %v", err)
		}
		time.Sleep(25 * time.Millisecond)
	}

	t.Fatalf("timed out waiting for watcher job %q to reach status %q", libraryID, expected)
	return "", ""
}

func newScannerTestLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}
