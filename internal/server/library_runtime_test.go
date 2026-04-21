package server

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/scanner"
)

func TestCreateLibraryRejectsPathOutsideConfiguredMediaRoots(t *testing.T) {
	srv, _, token := newLibraryTestServer(t, []string{t.TempDir()}, nil)
	outside := t.TempDir()

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries", map[string]any{
		"name": "Outside",
		"type": "book",
		"path": outside,
	})

	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
}

func TestCreateLibraryPersistsStorageSettings(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	srv, database, token := newLibraryTestServer(t, []string{root}, nil)

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries", map[string]any{
		"name":          "Books",
		"type":          "book",
		"path":          libraryDir,
		"scan_mode":     "manual",
		"writable":      true,
		"import_policy": "copy",
	})

	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", resp.Code, resp.Body.String())
	}

	var created struct {
		ID           string `json:"id"`
		Path         string `json:"path"`
		ScanMode     string `json:"scan_mode"`
		Writable     bool   `json:"writable"`
		ImportPolicy string `json:"import_policy"`
	}
	decodeJSONResponse(t, resp, &created)

	if created.Path != libraryDir {
		t.Fatalf("expected path %q, got %q", libraryDir, created.Path)
	}
	if created.ScanMode != "manual" {
		t.Fatalf("expected scan_mode manual, got %q", created.ScanMode)
	}
	if !created.Writable {
		t.Fatalf("expected writable true")
	}
	if created.ImportPolicy != "copy" {
		t.Fatalf("expected import policy copy, got %q", created.ImportPolicy)
	}

	var writable bool
	var importPolicy string
	var scanMode string
	err := database.QueryRow("SELECT scan_mode, writable, import_policy FROM libraries WHERE id = ?", created.ID).Scan(&scanMode, &writable, &importPolicy)
	if err != nil {
		t.Fatalf("query persisted library: %v", err)
	}
	if scanMode != "manual" || !writable || importPolicy != "copy" {
		t.Fatalf("unexpected persisted storage settings: scan_mode=%q writable=%v import_policy=%q", scanMode, writable, importPolicy)
	}
}

func TestCreateLibraryRejectsInvalidScanMode(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	srv, _, token := newLibraryTestServer(t, []string{root}, nil)

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries", map[string]any{
		"name":      "Books",
		"type":      "book",
		"path":      libraryDir,
		"scan_mode": "watched",
	})

	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
}

func TestListLibrarySourcesReportsConfiguredRoots(t *testing.T) {
	root := t.TempDir()
	srv, _, token := newLibraryTestServer(t, []string{root, filepath.Join(root, "missing")}, nil)

	resp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/libraries/sources", nil)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}

	var sources []struct {
		Path   string `json:"path"`
		Exists bool   `json:"exists"`
	}
	decodeJSONResponse(t, resp, &sources)

	if len(sources) != 2 {
		t.Fatalf("expected 2 sources, got %d", len(sources))
	}
	if sources[0].Path != root || !sources[0].Exists {
		t.Fatalf("unexpected first source: %+v", sources[0])
	}
	if sources[1].Exists {
		t.Fatalf("expected second source to be missing: %+v", sources[1])
	}
}

func TestListLibrarySourcesReportsHealthDetails(t *testing.T) {
	root := t.TempDir()
	missing := filepath.Join(t.TempDir(), "missing")
	fileSource := filepath.Join(t.TempDir(), "not-a-directory")
	if err := os.WriteFile(fileSource, []byte("data"), 0o644); err != nil {
		t.Fatalf("write file source: %v", err)
	}

	srv, _, token := newLibraryTestServer(t, []string{root, missing, fileSource}, nil)

	resp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/libraries/sources", nil)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}

	var sources []struct {
		Path        string `json:"path"`
		Exists      bool   `json:"exists"`
		IsDirectory bool   `json:"is_directory"`
		Accessible  bool   `json:"accessible"`
		Status      string `json:"status"`
		Error       string `json:"error"`
	}
	decodeJSONResponse(t, resp, &sources)

	if len(sources) != 3 {
		t.Fatalf("expected 3 sources, got %d", len(sources))
	}

	byPath := make(map[string]struct {
		Path        string `json:"path"`
		Exists      bool   `json:"exists"`
		IsDirectory bool   `json:"is_directory"`
		Accessible  bool   `json:"accessible"`
		Status      string `json:"status"`
		Error       string `json:"error"`
	}, len(sources))
	for _, source := range sources {
		byPath[source.Path] = source
	}

	if source := byPath[root]; !source.Exists || !source.IsDirectory || !source.Accessible || source.Status != "available" || source.Error != "" {
		t.Fatalf("unexpected healthy source: %+v", source)
	}
	if source := byPath[missing]; source.Exists || source.IsDirectory || source.Accessible || source.Status != "missing" || source.Error == "" {
		t.Fatalf("unexpected missing source: %+v", source)
	}
	if source := byPath[fileSource]; !source.Exists || source.IsDirectory || source.Accessible || source.Status != "invalid" || source.Error == "" {
		t.Fatalf("unexpected invalid source: %+v", source)
	}
}

func TestCreateLibraryRejectsConflictingLibraryPaths(t *testing.T) {
	root := t.TempDir()
	primaryDir := filepath.Join(root, "books")
	childDir := filepath.Join(primaryDir, "nested")
	siblingDir := filepath.Join(root, "other")
	for _, dir := range []string{primaryDir, childDir, siblingDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	srv, _, token := newLibraryTestServer(t, []string{root}, nil)
	created := createLibraryForTest(t, srv, token, map[string]any{
		"name": "Primary",
		"type": "book",
		"path": primaryDir,
	})

	for _, tc := range []struct {
		name string
		path string
	}{
		{name: "exact duplicate", path: primaryDir},
		{name: "nested path", path: childDir},
		{name: "ancestor path", path: root},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries", map[string]any{
				"name": "Conflict",
				"type": "book",
				"path": tc.path,
			})
			if resp.Code != http.StatusConflict {
				t.Fatalf("expected 409, got %d: %s", resp.Code, resp.Body.String())
			}
			if !bytes.Contains(resp.Body.Bytes(), []byte(created.ID)) {
				t.Fatalf("expected conflict response to reference existing library id %q: %s", created.ID, resp.Body.String())
			}
		})
	}

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries", map[string]any{
		"name": "Sibling",
		"type": "book",
		"path": siblingDir,
	})
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected sibling library create to succeed, got %d: %s", resp.Code, resp.Body.String())
	}
}

func TestUpdateLibraryRejectsConflictingLibraryPaths(t *testing.T) {
	root := t.TempDir()
	firstDir := filepath.Join(root, "first")
	secondDir := filepath.Join(root, "second")
	nestedDir := filepath.Join(firstDir, "nested")
	for _, dir := range []string{firstDir, secondDir, nestedDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	srv, _, token := newLibraryTestServer(t, []string{root}, nil)
	first := createLibraryForTest(t, srv, token, map[string]any{
		"name": "First",
		"type": "book",
		"path": firstDir,
	})
	second := createLibraryForTest(t, srv, token, map[string]any{
		"name": "Second",
		"type": "paper",
		"path": secondDir,
	})

	resp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/libraries/"+second.ID, map[string]any{
		"path": nestedDir,
	})
	if resp.Code != http.StatusConflict {
		t.Fatalf("expected 409, got %d: %s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte(first.ID)) {
		t.Fatalf("expected conflict response to reference existing library id %q: %s", first.ID, resp.Body.String())
	}
}

func TestUpdateLibraryPersistsScanMode(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	srv, database, token := newLibraryTestServer(t, []string{root}, nil)
	created := createLibraryForTest(t, srv, token, map[string]any{
		"name": "Books",
		"type": "book",
		"path": libraryDir,
	})

	resp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/libraries/"+created.ID, map[string]any{
		"scan_mode": "manual",
	})
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}

	var updated struct {
		ScanMode string `json:"scan_mode"`
	}
	decodeJSONResponse(t, resp, &updated)
	if updated.ScanMode != "manual" {
		t.Fatalf("expected scan_mode manual, got %q", updated.ScanMode)
	}

	var scanMode string
	if err := database.QueryRow("SELECT scan_mode FROM libraries WHERE id = ?", created.ID).Scan(&scanMode); err != nil {
		t.Fatalf("query scan mode: %v", err)
	}
	if scanMode != "manual" {
		t.Fatalf("expected persisted scan mode manual, got %q", scanMode)
	}
}

func TestListLibraryDirectoriesReturnsChildDirectoriesAndFiles(t *testing.T) {
	root := t.TempDir()
	alphaDir := filepath.Join(root, "alpha")
	betaDir := filepath.Join(root, "beta")
	if err := os.MkdirAll(alphaDir, 0o755); err != nil {
		t.Fatalf("mkdir alpha: %v", err)
	}
	if err := os.MkdirAll(betaDir, 0o755); err != nil {
		t.Fatalf("mkdir beta: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "note.txt"), []byte("ignore"), 0o644); err != nil {
		t.Fatalf("write file: %v", err)
	}
	pdfPath := filepath.Join(root, "paper.pdf")
	if err := os.WriteFile(pdfPath, []byte("pdf"), 0o644); err != nil {
		t.Fatalf("write pdf file: %v", err)
	}

	srv, _, token := newLibraryTestServer(t, []string{root}, nil)

	resp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/libraries/directories?path="+root, nil)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}

	var listing struct {
		Path        string `json:"path"`
		Directories []struct {
			Name string `json:"name"`
			Path string `json:"path"`
		} `json:"directories"`
		Files []struct {
			Name string `json:"name"`
			Path string `json:"path"`
			Size int64  `json:"size"`
		} `json:"files"`
	}
	decodeJSONResponse(t, resp, &listing)

	if listing.Path != root {
		t.Fatalf("expected listing path %q, got %q", root, listing.Path)
	}
	if len(listing.Directories) != 2 {
		t.Fatalf("expected 2 directories, got %d", len(listing.Directories))
	}
	if listing.Directories[0].Path != alphaDir || listing.Directories[1].Path != betaDir {
		t.Fatalf("unexpected directories: %+v", listing.Directories)
	}
	if len(listing.Files) != 2 {
		t.Fatalf("expected 2 files, got %d", len(listing.Files))
	}
	if listing.Files[0].Name != "note.txt" || listing.Files[1].Path != pdfPath {
		t.Fatalf("unexpected files: %+v", listing.Files)
	}
	if listing.Files[1].Size != 3 {
		t.Fatalf("expected pdf size 3, got %d", listing.Files[1].Size)
	}
}

func TestScanLibraryCreatesAndCompletesJob(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	done := make(chan string, 1)
	srv, database, token := newLibraryTestServer(t, []string{root}, func(lib model.Library) error {
		done <- lib.ID
		return nil
	})

	createResp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries", map[string]any{
		"name": "Books",
		"type": "book",
		"path": libraryDir,
	})
	if createResp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", createResp.Code, createResp.Body.String())
	}

	var created struct {
		ID string `json:"id"`
	}
	decodeJSONResponse(t, createResp, &created)

	scanResp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/scan", nil)
	if scanResp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", scanResp.Code, scanResp.Body.String())
	}

	var ack struct {
		Status     string `json:"status"`
		JobID      string `json:"job_id"`
		ResourceID string `json:"resource_id"`
	}
	decodeJSONResponse(t, scanResp, &ack)

	if ack.Status != "queued" || ack.JobID == "" || ack.ResourceID != created.ID {
		t.Fatalf("unexpected scan ack: %+v", ack)
	}

	select {
	case got := <-done:
		if got != created.ID {
			t.Fatalf("expected callback for %q, got %q", created.ID, got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for scan callback")
	}

	deadline := time.Now().Add(2 * time.Second)
	for {
		var status string
		err := database.QueryRow("SELECT status FROM jobs WHERE id = ?", ack.JobID).Scan(&status)
		if err != nil {
			t.Fatalf("query job status: %v", err)
		}
		if status == "succeeded" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for job completion, last status=%q", status)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestImportLibraryCopiesBookAndCreatesCatalogRecord(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	dropDir := filepath.Join(root, "drop")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}
	if err := os.MkdirAll(dropDir, 0o755); err != nil {
		t.Fatalf("mkdir drop dir: %v", err)
	}

	sourcePath := filepath.Join(dropDir, "guard.epub")
	if err := os.WriteFile(sourcePath, []byte("epub-data"), 0o644); err != nil {
		t.Fatalf("write source file: %v", err)
	}

	srv, database, token := newLibraryTestServer(t, []string{root}, nil)
	sc := scanner.New(database, slog.New(slog.NewTextHandler(ioDiscard{}, nil)), nil)
	srv.SetScanCallback(sc.ScanLibrary)

	created := createLibraryForTest(t, srv, token, map[string]any{
		"name":          "Books",
		"type":          "book",
		"path":          libraryDir,
		"writable":      true,
		"import_policy": "copy",
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/import", map[string]any{
		"source_path": sourcePath,
	})
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack struct {
		Status     string `json:"status"`
		JobID      string `json:"job_id"`
		ResourceID string `json:"resource_id"`
	}
	decodeJSONResponse(t, resp, &ack)
	if ack.Status != "queued" || ack.JobID == "" || ack.ResourceID != created.ID {
		t.Fatalf("unexpected import ack: %+v", ack)
	}

	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	importedPath := filepath.Join(libraryDir, "guard.epub")
	if _, err := os.Stat(sourcePath); err != nil {
		t.Fatalf("expected source to remain after copy import: %v", err)
	}
	if _, err := os.Stat(importedPath); err != nil {
		t.Fatalf("expected imported file at %q: %v", importedPath, err)
	}

	var filePath, title string
	err := database.QueryRow("SELECT file_path, title FROM books WHERE library_id = ?", created.ID).Scan(&filePath, &title)
	if err != nil {
		t.Fatalf("query imported book: %v", err)
	}
	if filePath != importedPath || title != "guard" {
		t.Fatalf("unexpected imported record: file_path=%q title=%q", filePath, title)
	}

	var jobType, message string
	err = database.QueryRow("SELECT type, COALESCE(message, '') FROM jobs WHERE id = ?", ack.JobID).Scan(&jobType, &message)
	if err != nil {
		t.Fatalf("query import job: %v", err)
	}
	if jobType != string(model.JobTypeManualImport) || message != "Imported guard.epub" {
		t.Fatalf("unexpected import job state: type=%q message=%q", jobType, message)
	}
}

func TestImportLibraryRejectsReferencePolicyForExternalSource(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	dropDir := filepath.Join(root, "drop")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}
	if err := os.MkdirAll(dropDir, 0o755); err != nil {
		t.Fatalf("mkdir drop dir: %v", err)
	}

	sourcePath := filepath.Join(dropDir, "guard.epub")
	if err := os.WriteFile(sourcePath, []byte("epub-data"), 0o644); err != nil {
		t.Fatalf("write source file: %v", err)
	}

	srv, _, token := newLibraryTestServer(t, []string{root}, func(model.Library) error { return nil })
	created := createLibraryForTest(t, srv, token, map[string]any{
		"name":          "Books",
		"type":          "book",
		"path":          libraryDir,
		"import_policy": "reference",
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/import", map[string]any{
		"source_path": sourcePath,
	})
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte("reference import policy can only index files already inside the library path")) {
		t.Fatalf("unexpected response body: %s", resp.Body.String())
	}
}

func TestImportLibraryRejectsSourceManagedByAnotherLibrary(t *testing.T) {
	root := t.TempDir()
	sourceLibraryDir := filepath.Join(root, "drop")
	targetLibraryDir := filepath.Join(root, "books")
	for _, dir := range []string{sourceLibraryDir, targetLibraryDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	sourcePath := filepath.Join(sourceLibraryDir, "guard.epub")
	if err := os.WriteFile(sourcePath, []byte("epub-data"), 0o644); err != nil {
		t.Fatalf("write source file: %v", err)
	}

	srv, _, token := newLibraryTestServer(t, []string{root}, func(model.Library) error { return nil })
	createLibraryForTest(t, srv, token, map[string]any{
		"name": "Drop zone",
		"type": "book",
		"path": sourceLibraryDir,
	})
	target := createLibraryForTest(t, srv, token, map[string]any{
		"name":          "Books",
		"type":          "book",
		"path":          targetLibraryDir,
		"writable":      true,
		"import_policy": "copy",
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+target.ID+"/import", map[string]any{
		"source_path": sourcePath,
	})
	if resp.Code != http.StatusConflict {
		t.Fatalf("expected 409, got %d: %s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte("source path is already managed by library")) {
		t.Fatalf("unexpected response body: %s", resp.Body.String())
	}
}

func newLibraryTestServer(t *testing.T, mediaRoots []string, scanFn func(model.Library) error) (*Server, *sql.DB, string) {
	t.Helper()

	dbPath := filepath.Join(t.TempDir(), "reader-test.db")
	database, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { database.Close() })

	if err := db.Migrate(database); err != nil {
		t.Fatalf("migrate db: %v", err)
	}

	authService := auth.NewService(database, "test-secret", time.Hour, 24*time.Hour)
	if _, err := authService.CreateUser("admin", "password", "admin"); err != nil {
		t.Fatalf("create admin: %v", err)
	}

	tokenPair, err := authService.Login("admin", "password")
	if err != nil {
		t.Fatalf("login admin: %v", err)
	}

	srv := New(database, authService, nil, nil)
	srv.SetAllowedMediaRoots(mediaRoots)
	if scanFn != nil {
		srv.SetScanCallback(scanFn)
	}
	srv.SetLogger(slog.New(slog.NewTextHandler(ioDiscard{}, nil)))

	return srv, database, tokenPair.AccessToken
}

func performJSONRequest(t *testing.T, handler http.Handler, token, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()

	var payload []byte
	var err error
	if body != nil {
		payload, err = json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
	}

	req := httptest.NewRequest(method, path, bytes.NewReader(payload))
	req.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp := httptest.NewRecorder()
	handler.ServeHTTP(resp, req)
	return resp
}

func decodeJSONResponse(t *testing.T, resp *httptest.ResponseRecorder, dst any) {
	t.Helper()
	if err := json.Unmarshal(resp.Body.Bytes(), dst); err != nil {
		t.Fatalf("decode response: %v; body=%s", err, resp.Body.String())
	}
}

func createLibraryForTest(t *testing.T, handler http.Handler, token string, body map[string]any) struct {
	ID string `json:"id"`
} {
	t.Helper()

	resp := performJSONRequest(t, handler, token, http.MethodPost, "/api/v1/libraries", body)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", resp.Code, resp.Body.String())
	}

	var created struct {
		ID string `json:"id"`
	}
	decodeJSONResponse(t, resp, &created)
	return created
}

type ioDiscard struct{}

func (ioDiscard) Write(p []byte) (int, error) {
	return len(p), nil
}
