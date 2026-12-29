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
	if message != "Library scan completed" {
		t.Fatalf("expected succeeded watcher job %q to record completion message, got %q", jobID, message)
	}

	var sourceType, sourcePath string
	if err := database.QueryRow("SELECT COALESCE(source_type, ''), COALESCE(source_path, '') FROM jobs WHERE id = ?", jobID).Scan(&sourceType, &sourcePath); err != nil {
		t.Fatalf("query watcher job source details: %v", err)
	}
	if sourceType != string(model.JobSourceWatchFolder) || sourcePath != triggerPath {
		t.Fatalf("unexpected watcher job source details: source_type=%q source_path=%q", sourceType, sourcePath)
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
	if message != "Library scan completed" {
		t.Fatalf("expected succeeded watcher job %q to record completion message, got %q", jobID, message)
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

func TestScannerReconcilesBookRenameByFingerprint(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	libraryPath := t.TempDir()
	originalPath := filepath.Join(libraryPath, "original.epub")
	if err := os.WriteFile(originalPath, []byte("same-bytes"), 0o644); err != nil {
		t.Fatalf("write original file: %v", err)
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Rename Books",
		Type:         model.LibraryTypeBook,
		Path:         libraryPath,
		ScanMode:     "manual",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})

	sc := New(database, logger, nil)
	if err := sc.ScanLibrary(lib); err != nil {
		t.Fatalf("initial scan: %v", err)
	}

	renamedPath := filepath.Join(libraryPath, "renamed.epub")
	if err := os.Rename(originalPath, renamedPath); err != nil {
		t.Fatalf("rename file: %v", err)
	}

	if err := sc.ScanLibrary(lib); err != nil {
		t.Fatalf("rescan after rename: %v", err)
	}

	var books int
	if err := database.QueryRow("SELECT COUNT(*) FROM books WHERE library_id = ?", lib.ID).Scan(&books); err != nil {
		t.Fatalf("count books: %v", err)
	}
	if books != 1 {
		t.Fatalf("expected renamed book to reconcile into one record, got %d", books)
	}

	var filePath string
	if err := database.QueryRow("SELECT file_path FROM books WHERE library_id = ?", lib.ID).Scan(&filePath); err != nil {
		t.Fatalf("query renamed book path: %v", err)
	}
	if filePath != renamedPath {
		t.Fatalf("expected reconciled file path %q, got %q", renamedPath, filePath)
	}
}

func TestScannerSkipsGeneratedDirectories(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	libraryPath := t.TempDir()
	if err := os.WriteFile(filepath.Join(libraryPath, "real-book.txt"), []byte("read me"), 0o644); err != nil {
		t.Fatalf("write real book: %v", err)
	}
	generatedPaths := []string{
		filepath.Join(libraryPath, "node_modules", "pkg"),
		filepath.Join(libraryPath, ".gomodcache", "module"),
		filepath.Join(libraryPath, "web", "node_modules", "pkg"),
	}
	for _, dir := range generatedPaths {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir generated dir: %v", err)
		}
		if err := os.WriteFile(filepath.Join(dir, "LICENSE.txt"), []byte("not a book"), 0o644); err != nil {
			t.Fatalf("write generated file: %v", err)
		}
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Repo Root",
		Type:         model.LibraryTypeBook,
		Path:         libraryPath,
		ScanMode:     "manual",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})

	sc := New(database, logger, nil)
	if err := sc.ScanLibrary(lib); err != nil {
		t.Fatalf("scan library: %v", err)
	}

	var books int
	if err := database.QueryRow("SELECT COUNT(*) FROM books WHERE library_id = ?", lib.ID).Scan(&books); err != nil {
		t.Fatalf("count books: %v", err)
	}
	if books != 1 {
		t.Fatalf("expected only the real content file to be indexed, got %d", books)
	}
}

func TestScannerScansBooksAcrossLibrarySources(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	primaryPath := t.TempDir()
	extraPath := t.TempDir()
	if err := os.WriteFile(filepath.Join(primaryPath, "primary.epub"), []byte("primary"), 0o644); err != nil {
		t.Fatalf("write primary book: %v", err)
	}
	if err := os.WriteFile(filepath.Join(extraPath, "extra.pdf"), []byte("extra"), 0o644); err != nil {
		t.Fatalf("write extra book: %v", err)
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Multi Source Books",
		Type:         model.LibraryTypeBook,
		Path:         primaryPath,
		ScanMode:     "manual",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})
	insertScannerTestLibrarySource(t, database, lib.ID, primaryPath, true)
	insertScannerTestLibrarySource(t, database, lib.ID, extraPath, false)

	sc := New(database, logger, nil)
	if err := sc.ScanLibrary(lib); err != nil {
		t.Fatalf("scan multi-source library: %v", err)
	}

	var books int
	if err := database.QueryRow("SELECT COUNT(*) FROM books WHERE library_id = ?", lib.ID).Scan(&books); err != nil {
		t.Fatalf("count books: %v", err)
	}
	if books != 2 {
		t.Fatalf("expected 2 scanned books across sources, got %d", books)
	}
}

func TestParseEpubOPFMetadataExtractsTitleISBNAndAuthor(t *testing.T) {
	title, isbn, author := parseEpubOPFMetadata([]byte(`
		<package xmlns:dc="http://purl.org/dc/elements/1.1/">
			<metadata>
				<dc:title>碟形世界</dc:title>
				<dc:creator>特里·普拉切特</dc:creator>
				<dc:identifier>urn:isbn:9787549621132</dc:identifier>
			</metadata>
		</package>
	`))
	if title != "碟形世界" || isbn != "9787549621132" || author != "特里·普拉切特" {
		t.Fatalf("unexpected OPF metadata: title=%q isbn=%q author=%q", title, isbn, author)
	}
}

func TestScannerReconcilesMangaSeriesRenameByFingerprint(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()

	libraryPath := t.TempDir()
	originalSeriesPath := filepath.Join(libraryPath, "Series A", "001")
	if err := os.MkdirAll(originalSeriesPath, 0o755); err != nil {
		t.Fatalf("mkdir original series: %v", err)
	}
	if err := os.WriteFile(filepath.Join(originalSeriesPath, "001.jpg"), []byte("same-page"), 0o644); err != nil {
		t.Fatalf("write original manga page: %v", err)
	}

	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Rename Manga",
		Type:         model.LibraryTypeManga,
		Path:         libraryPath,
		ScanMode:     "manual",
		Writable:     false,
		ImportPolicy: model.ImportReference,
	})

	sc := New(database, logger, nil)
	if err := sc.ScanLibrary(lib); err != nil {
		t.Fatalf("initial scan: %v", err)
	}

	var originalSeriesID string
	if err := database.QueryRow("SELECT id FROM manga_series WHERE library_id = ?", lib.ID).Scan(&originalSeriesID); err != nil {
		t.Fatalf("query original manga series: %v", err)
	}

	renamedSeriesPath := filepath.Join(libraryPath, "Series Renamed")
	if err := os.Rename(filepath.Join(libraryPath, "Series A"), renamedSeriesPath); err != nil {
		t.Fatalf("rename manga series: %v", err)
	}

	if err := sc.ScanLibrary(lib); err != nil {
		t.Fatalf("rescan after manga rename: %v", err)
	}

	var seriesCount int
	if err := database.QueryRow("SELECT COUNT(*) FROM manga_series WHERE library_id = ?", lib.ID).Scan(&seriesCount); err != nil {
		t.Fatalf("count manga series: %v", err)
	}
	if seriesCount != 1 {
		t.Fatalf("expected renamed manga series to reconcile into one record, got %d", seriesCount)
	}

	var seriesID string
	var title string
	var sourcePath string
	if err := database.QueryRow("SELECT id, title, COALESCE(source_path, '') FROM manga_series WHERE library_id = ?", lib.ID).Scan(&seriesID, &title, &sourcePath); err != nil {
		t.Fatalf("query renamed manga series: %v", err)
	}
	if seriesID != originalSeriesID {
		t.Fatalf("expected manga rename to preserve series id %q, got %q", originalSeriesID, seriesID)
	}
	if title != "Series Renamed" || sourcePath != renamedSeriesPath {
		t.Fatalf("unexpected reconciled manga series state: title=%q source_path=%q", title, sourcePath)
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

func insertScannerTestLibrarySource(t *testing.T, database *sql.DB, libraryID, path string, primary bool) {
	t.Helper()

	isPrimary := 0
	if primary {
		isPrimary = 1
	}
	_, err := database.Exec(
		`INSERT INTO library_sources (
			id, library_id, path, mode, writable, import_policy, watch_enabled, is_primary, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		uuid.New().String(),
		libraryID,
		path,
		"watch_folder",
		false,
		model.ImportReference,
		true,
		isPrimary,
		db.Now(),
		db.Now(),
	)
	if err != nil {
		t.Fatalf("insert library source: %v", err)
	}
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

func TestWatcherSyncFollowsSourcesAndWatchEnabled(t *testing.T) {
	database := openScannerTestDB(t)
	logger := newScannerTestLogger()
	w, err := NewWatcher(database, New(database, logger, nil), nil, logger)
	if err != nil {
		t.Fatalf("new watcher: %v", err)
	}
	defer w.Close()
	w.Start()
	w.WatchAllLibraries()

	watched := func(path string) bool {
		w.mu.Lock()
		defer w.mu.Unlock()
		_, ok := w.watched[filepath.Clean(path)]
		return ok
	}

	primaryPath, extraPath := t.TempDir(), t.TempDir()
	lib := insertScannerTestLibrary(t, database, model.Library{
		ID:           uuid.New().String(),
		Name:         "Sync",
		Type:         model.LibraryTypeBook,
		Path:         primaryPath,
		ScanMode:     "auto",
		ImportPolicy: model.ImportReference,
	})
	insertScannerTestLibrarySource(t, database, lib.ID, primaryPath, true)
	insertScannerTestLibrarySource(t, database, lib.ID, extraPath, false)
	w.Sync()
	if !watched(primaryPath) || !watched(extraPath) {
		t.Fatalf("expected both sources to be watched after sync")
	}

	if _, err := database.Exec("UPDATE library_sources SET watch_enabled = 0 WHERE path = ?", extraPath); err != nil {
		t.Fatalf("disable source: %v", err)
	}
	w.Sync()
	if watched(extraPath) || !watched(primaryPath) {
		t.Fatalf("expected only the disabled source to be unwatched")
	}
	if found, err := w.findLibraryContaining(filepath.Join(extraPath, "a.epub")); err != nil || found != nil {
		t.Fatalf("expected disabled source to be ignored, got %v %v", found, err)
	}

	if _, err := database.Exec("UPDATE libraries SET scan_mode = 'manual' WHERE id = ?", lib.ID); err != nil {
		t.Fatalf("set manual: %v", err)
	}
	w.Sync()
	if watched(primaryPath) {
		t.Fatalf("expected manual library to be unwatched")
	}
}
