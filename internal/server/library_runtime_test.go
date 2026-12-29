package server

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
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

func TestCreateLibraryCreatesPrimaryIngestionSource(t *testing.T) {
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
		"scan_mode":     "auto",
		"writable":      true,
		"import_policy": "copy",
	})
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", resp.Code, resp.Body.String())
	}

	var created struct {
		ID      string                `json:"id"`
		Sources []model.LibrarySource `json:"sources"`
	}
	decodeJSONResponse(t, resp, &created)
	if len(created.Sources) != 1 {
		t.Fatalf("expected 1 primary source in response, got %+v", created.Sources)
	}
	source := created.Sources[0]
	if !source.IsPrimary || source.Path != libraryDir || !source.Writable || source.ImportPolicy != model.ImportCopy || !source.WatchEnabled {
		t.Fatalf("unexpected primary source in response: %+v", source)
	}

	var persisted int
	if err := database.QueryRow(
		"SELECT COUNT(*) FROM library_sources WHERE library_id = ? AND path = ? AND is_primary = 1",
		created.ID,
		libraryDir,
	).Scan(&persisted); err != nil {
		t.Fatalf("query primary source: %v", err)
	}
	if persisted != 1 {
		t.Fatalf("expected 1 persisted primary source, got %d", persisted)
	}

	listResp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/libraries/"+created.ID+"/sources", nil)
	if listResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", listResp.Code, listResp.Body.String())
	}

	var sources []model.LibrarySource
	decodeJSONResponse(t, listResp, &sources)
	if len(sources) != 1 || sources[0].ID != source.ID {
		t.Fatalf("unexpected sources list: %+v", sources)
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

func TestLibraryIngestionSourceLifecycleAndConflicts(t *testing.T) {
	root := t.TempDir()
	primaryDir := filepath.Join(root, "books")
	extraDir := filepath.Join(root, "books-extra")
	updatedDir := filepath.Join(root, "books-updated")
	nestedDir := filepath.Join(extraDir, "nested")
	for _, dir := range []string{primaryDir, extraDir, updatedDir, nestedDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	srv, _, token := newLibraryTestServer(t, []string{root}, nil)
	created := createLibraryForTest(t, srv, token, map[string]any{
		"name": "Books",
		"type": "book",
		"path": primaryDir,
	})

	createResp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/sources", map[string]any{
		"path":          extraDir,
		"writable":      true,
		"import_policy": "copy",
		"watch_enabled": true,
	})
	if createResp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", createResp.Code, createResp.Body.String())
	}

	var extraSource model.LibrarySource
	decodeJSONResponse(t, createResp, &extraSource)
	if extraSource.Path != extraDir || extraSource.IsPrimary || !extraSource.Writable || extraSource.ImportPolicy != model.ImportCopy {
		t.Fatalf("unexpected created source: %+v", extraSource)
	}

	conflictResp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/sources", map[string]any{
		"path": nestedDir,
	})
	if conflictResp.Code != http.StatusConflict {
		t.Fatalf("expected 409 for nested source conflict, got %d: %s", conflictResp.Code, conflictResp.Body.String())
	}

	updateResp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/libraries/"+created.ID+"/sources/"+extraSource.ID, map[string]any{
		"path":          updatedDir,
		"watch_enabled": false,
	})
	if updateResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", updateResp.Code, updateResp.Body.String())
	}
	var updatedSource model.LibrarySource
	decodeJSONResponse(t, updateResp, &updatedSource)
	if updatedSource.Path != updatedDir || updatedSource.WatchEnabled {
		t.Fatalf("unexpected updated source: %+v", updatedSource)
	}

	libraryResp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/libraries/"+created.ID, nil)
	if libraryResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", libraryResp.Code, libraryResp.Body.String())
	}
	var library model.Library
	decodeJSONResponse(t, libraryResp, &library)
	if len(library.Sources) != 2 {
		t.Fatalf("expected library detail to expose primary and extra sources, got %+v", library.Sources)
	}

	var primaryID string
	for _, source := range library.Sources {
		if source.IsPrimary {
			primaryID = source.ID
		}
	}
	if primaryID == "" {
		t.Fatalf("expected a primary source in %+v", library.Sources)
	}
	deletePrimaryResp := performJSONRequest(t, srv, token, http.MethodDelete, "/api/v1/libraries/"+created.ID+"/sources/"+primaryID, nil)
	if deletePrimaryResp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 deleting primary source, got %d: %s", deletePrimaryResp.Code, deletePrimaryResp.Body.String())
	}

	deleteResp := performJSONRequest(t, srv, token, http.MethodDelete, "/api/v1/libraries/"+created.ID+"/sources/"+extraSource.ID, nil)
	if deleteResp.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d: %s", deleteResp.Code, deleteResp.Body.String())
	}
	listResp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/libraries/"+created.ID+"/sources", nil)
	if listResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", listResp.Code, listResp.Body.String())
	}
	var sources []model.LibrarySource
	decodeJSONResponse(t, listResp, &sources)
	if len(sources) != 1 || !sources[0].IsPrimary {
		t.Fatalf("expected only primary source after delete, got %+v", sources)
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

func TestLibraryVisibilityAndAccessControl(t *testing.T) {
	root := t.TempDir()
	privateDir := filepath.Join(root, "private-books")
	otherDir := filepath.Join(root, "other-books")
	publicDir := filepath.Join(root, "public-books")
	for _, dir := range []string{privateDir, otherDir, publicDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	srv, _, adminToken := newLibraryTestServer(t, []string{root}, nil)
	reader, err := srv.auth.CreateUser("reader", "password", "user")
	if err != nil {
		t.Fatalf("create reader: %v", err)
	}
	tokenPair, err := srv.auth.Login("reader", "password")
	if err != nil {
		t.Fatalf("login reader: %v", err)
	}

	privateResp := performJSONRequest(t, srv, adminToken, http.MethodPost, "/api/v1/libraries", map[string]any{
		"name":                  "Private Books",
		"type":                  "book",
		"path":                  privateDir,
		"visibility":            "private",
		"access_user_ids":       []string{reader.ID},
		"metadata_apply_policy": "fill_missing",
	})
	if privateResp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", privateResp.Code, privateResp.Body.String())
	}
	var privateLibrary model.Library
	decodeJSONResponse(t, privateResp, &privateLibrary)
	if privateLibrary.Visibility != model.LibraryVisibilityPrivate || privateLibrary.MetadataApplyPolicy != model.MetadataApplyFillMissing {
		t.Fatalf("unexpected private library settings: %+v", privateLibrary)
	}
	if len(privateLibrary.AccessUserIDs) != 1 || privateLibrary.AccessUserIDs[0] != reader.ID {
		t.Fatalf("expected reader access binding, got %+v", privateLibrary.AccessUserIDs)
	}

	createLibraryForTest(t, srv, adminToken, map[string]any{
		"name":            "Other Private",
		"type":            "book",
		"path":            otherDir,
		"visibility":      "private",
		"access_user_ids": []string{},
	})
	createLibraryForTest(t, srv, adminToken, map[string]any{
		"name":       "Public Books",
		"type":       "book",
		"path":       publicDir,
		"visibility": "public",
	})

	readerListResp := performJSONRequest(t, srv, tokenPair.AccessToken, http.MethodGet, "/api/v1/libraries", nil)
	if readerListResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", readerListResp.Code, readerListResp.Body.String())
	}
	var readerLibraries []model.Library
	decodeJSONResponse(t, readerListResp, &readerLibraries)
	if len(readerLibraries) != 2 {
		t.Fatalf("expected reader to see bound private and public libraries, got %+v", readerLibraries)
	}

	accessResp := performJSONRequest(t, srv, adminToken, http.MethodPut, "/api/v1/libraries/"+privateLibrary.ID+"/access", map[string]any{
		"visibility":      "private",
		"access_user_ids": []string{},
	})
	if accessResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", accessResp.Code, accessResp.Body.String())
	}
	readerGetResp := performJSONRequest(t, srv, tokenPair.AccessToken, http.MethodGet, "/api/v1/libraries/"+privateLibrary.ID, nil)
	if readerGetResp.Code != http.StatusForbidden {
		t.Fatalf("expected 403 after access removal, got %d: %s", readerGetResp.Code, readerGetResp.Body.String())
	}
}

func TestUpdateLibraryTypeRequiresEmptyLibrary(t *testing.T) {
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

	if _, err := database.Exec(
		"INSERT INTO books (id, library_id, title, format, file_path) VALUES (?, ?, ?, ?, ?)",
		"book-1", created.ID, "Existing", "epub", filepath.Join(libraryDir, "existing.epub"),
	); err != nil {
		t.Fatalf("insert book: %v", err)
	}

	resp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/libraries/"+created.ID, map[string]any{
		"type": "manga",
	})
	if resp.Code != http.StatusConflict {
		t.Fatalf("expected 409 for non-empty type change, got %d: %s", resp.Code, resp.Body.String())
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

func TestUploadLibraryStagesPublishesAndCleansUp(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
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

	resp := performMultipartRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/upload", "file", "uploaded.epub", []byte("epub-data"))
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack struct {
		Status     string `json:"status"`
		JobID      string `json:"job_id"`
		ResourceID string `json:"resource_id"`
		UploadID   string `json:"upload_id"`
	}
	decodeJSONResponse(t, resp, &ack)
	if ack.Status != "queued" || ack.JobID == "" || ack.ResourceID != created.ID || ack.UploadID == "" {
		t.Fatalf("unexpected upload ack: %+v", ack)
	}

	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	importedPath := filepath.Join(libraryDir, "uploaded.epub")
	if _, err := os.Stat(importedPath); err != nil {
		t.Fatalf("expected uploaded file at %q: %v", importedPath, err)
	}

	var filePath, title string
	if err := database.QueryRow("SELECT file_path, title FROM books WHERE library_id = ?", created.ID).Scan(&filePath, &title); err != nil {
		t.Fatalf("query uploaded book: %v", err)
	}
	if filePath != importedPath || title != "uploaded" {
		t.Fatalf("unexpected uploaded record: file_path=%q title=%q", filePath, title)
	}

	var jobType, message, sourcePath string
	if err := database.QueryRow("SELECT type, COALESCE(message, ''), COALESCE(source_path, '') FROM jobs WHERE id = ?", ack.JobID).Scan(&jobType, &message, &sourcePath); err != nil {
		t.Fatalf("query upload job: %v", err)
	}
	if jobType != string(model.JobTypeUpload) || message != "Uploaded uploaded.epub" {
		t.Fatalf("unexpected upload job state: type=%q message=%q", jobType, message)
	}
	if sourcePath == "" {
		t.Fatal("expected upload job to keep staged source path")
	}

	stagedPath := filepath.Join(srv.uploadStagingRoot(), created.ID, ack.UploadID, "uploaded.epub")
	if _, err := os.Stat(stagedPath); !os.IsNotExist(err) {
		t.Fatalf("expected staged upload to be cleaned up, got %v", err)
	}
}

func TestUploadLibraryRejectsUnsupportedFileTypes(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "papers")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	srv, _, token := newLibraryTestServer(t, []string{root}, func(model.Library) error { return nil })
	created := createLibraryForTest(t, srv, token, map[string]any{
		"name":          "Papers",
		"type":          "paper",
		"path":          libraryDir,
		"writable":      true,
		"import_policy": "copy",
	})

	resp := performMultipartRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/upload", "file", "notes.txt", []byte("plain-text"))
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte("unsupported paper import source")) {
		t.Fatalf("unexpected response body: %s", resp.Body.String())
	}

	entries, err := os.ReadDir(filepath.Join(srv.uploadStagingRoot(), created.ID))
	if err != nil && !os.IsNotExist(err) {
		t.Fatalf("read upload staging directory: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("expected rejected upload to cleanup staging, got %d entries", len(entries))
	}
}

func TestUploadLibraryFingerprintConflictQuarantinesDuplicate(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	existingPath := filepath.Join(libraryDir, "existing.epub")
	if err := os.WriteFile(existingPath, []byte("same-bytes"), 0o644); err != nil {
		t.Fatalf("write existing file: %v", err)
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
	library, err := srv.getLibraryByID(created.ID)
	if err != nil {
		t.Fatalf("get library: %v", err)
	}
	if err := sc.ScanLibrary(library); err != nil {
		t.Fatalf("initial scan: %v", err)
	}

	resp := performMultipartRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/upload", "file", "duplicate.epub", []byte("same-bytes"))
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack uploadLibraryResponse
	decodeJSONResponse(t, resp, &ack)
	job := waitForJobFailure(t, database, ack.JobID)
	if job.ErrorCode != "fingerprint_conflict" || job.QuarantinePath == "" {
		t.Fatalf("expected fingerprint conflict with quarantine path, got %+v", job)
	}
	if _, err := os.Stat(job.QuarantinePath); err != nil {
		t.Fatalf("expected quarantined upload at %q: %v", job.QuarantinePath, err)
	}

	var books int
	if err := database.QueryRow("SELECT COUNT(*) FROM books WHERE library_id = ?", created.ID).Scan(&books); err != nil {
		t.Fatalf("count books: %v", err)
	}
	if books != 1 {
		t.Fatalf("expected duplicate upload to avoid extra catalog rows, got %d", books)
	}
	if _, err := os.Stat(existingPath); err != nil {
		t.Fatalf("expected existing library content to remain: %v", err)
	}
	if _, err := os.Stat(filepath.Join(libraryDir, "duplicate.epub")); !os.IsNotExist(err) {
		t.Fatalf("expected duplicate target to stay out of library, got %v", err)
	}
}

func TestImportLibraryDirectoryFingerprintConflictRejectsDuplicateMangaSeries(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "manga-library")
	dropDir := filepath.Join(root, "drop")
	for _, dir := range []string{libraryDir, dropDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	sourceA := filepath.Join(dropDir, "Series Alpha")
	sourceB := filepath.Join(dropDir, "Series Clone")
	for _, path := range []string{filepath.Join(sourceA, "001"), filepath.Join(sourceB, "001")} {
		if err := os.MkdirAll(path, 0o755); err != nil {
			t.Fatalf("mkdir chapter dir %q: %v", path, err)
		}
		if err := os.WriteFile(filepath.Join(path, "001.jpg"), []byte("same-page"), 0o644); err != nil {
			t.Fatalf("write page for %q: %v", path, err)
		}
	}

	srv, database, token := newLibraryTestServer(t, []string{root}, nil)
	sc := scanner.New(database, slog.New(slog.NewTextHandler(ioDiscard{}, nil)), nil)
	srv.SetScanCallback(sc.ScanLibrary)

	created := createLibraryForTest(t, srv, token, map[string]any{
		"name":          "Manga",
		"type":          "manga",
		"path":          libraryDir,
		"writable":      true,
		"import_policy": "copy",
	})

	firstResp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/import", map[string]any{
		"source_path": sourceA,
	})
	if firstResp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", firstResp.Code, firstResp.Body.String())
	}

	var firstAck jobAcceptedResponse
	decodeJSONResponse(t, firstResp, &firstAck)
	waitForJobStatus(t, database, firstAck.JobID, model.JobStatusSucceeded)

	secondResp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/import", map[string]any{
		"source_path": sourceB,
	})
	if secondResp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", secondResp.Code, secondResp.Body.String())
	}

	var secondAck jobAcceptedResponse
	decodeJSONResponse(t, secondResp, &secondAck)
	failedJob := waitForJobFailure(t, database, secondAck.JobID)
	if failedJob.ErrorCode != "fingerprint_conflict" {
		t.Fatalf("expected fingerprint conflict, got %+v", failedJob)
	}
	if !strings.Contains(failedJob.Message, "manga series") {
		t.Fatalf("expected manga series conflict message, got %q", failedJob.Message)
	}

	var seriesCount int
	if err := database.QueryRow("SELECT COUNT(*) FROM manga_series WHERE library_id = ?", created.ID).Scan(&seriesCount); err != nil {
		t.Fatalf("count manga series: %v", err)
	}
	if seriesCount != 1 {
		t.Fatalf("expected duplicate manga import to keep one series, got %d", seriesCount)
	}
}

func TestRetryUploadJobReusesQuarantinedSource(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	shouldFailScan := true
	srv, database, token := newLibraryTestServer(t, []string{root}, func(model.Library) error {
		if shouldFailScan {
			return fmt.Errorf("scan boom")
		}
		return nil
	})

	created := createLibraryForTest(t, srv, token, map[string]any{
		"name":          "Books",
		"type":          "book",
		"path":          libraryDir,
		"writable":      true,
		"import_policy": "copy",
	})

	resp := performMultipartRequest(t, srv, token, http.MethodPost, "/api/v1/libraries/"+created.ID+"/upload", "file", "retry.epub", []byte("retry-bytes"))
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack uploadLibraryResponse
	decodeJSONResponse(t, resp, &ack)
	failedJob := waitForJobFailure(t, database, ack.JobID)
	if failedJob.ErrorCode != "upload_scan_failed" || failedJob.QuarantinePath == "" {
		t.Fatalf("expected upload scan failure with quarantine path, got %+v", failedJob)
	}

	shouldFailScan = false
	retryResp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/jobs/"+failedJob.ID+"/retry", nil)
	if retryResp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", retryResp.Code, retryResp.Body.String())
	}

	var retryAck jobAcceptedResponse
	decodeJSONResponse(t, retryResp, &retryAck)
	waitForJobStatus(t, database, retryAck.JobID, model.JobStatusSucceeded)

	importedPath := filepath.Join(libraryDir, "retry.epub")
	if _, err := os.Stat(importedPath); err != nil {
		t.Fatalf("expected retried upload to publish %q: %v", importedPath, err)
	}
	if _, err := os.Stat(failedJob.QuarantinePath); !os.IsNotExist(err) {
		t.Fatalf("expected quarantined source to be consumed on retry, got %v", err)
	}

	var attempt int
	var retryOf string
	if err := database.QueryRow("SELECT attempt, COALESCE(retry_of_job_id, '') FROM jobs WHERE id = ?", retryAck.JobID).Scan(&attempt, &retryOf); err != nil {
		t.Fatalf("query retried upload job: %v", err)
	}
	if attempt != 2 || retryOf != failedJob.ID {
		t.Fatalf("unexpected retried upload metadata: attempt=%d retry_of=%q", attempt, retryOf)
	}
}

func TestRetryManualImportJobReusesQuarantinedTarget(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	dropDir := filepath.Join(root, "drop")
	for _, dir := range []string{libraryDir, dropDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	sourcePath := filepath.Join(dropDir, "retry.epub")
	if err := os.WriteFile(sourcePath, []byte("retry-bytes"), 0o644); err != nil {
		t.Fatalf("write source file: %v", err)
	}

	shouldFailScan := true
	srv, database, token := newLibraryTestServer(t, []string{root}, func(model.Library) error {
		if shouldFailScan {
			return fmt.Errorf("scan boom")
		}
		return nil
	})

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

	var ack jobAcceptedResponse
	decodeJSONResponse(t, resp, &ack)
	failedJob := waitForJobFailure(t, database, ack.JobID)
	if failedJob.ErrorCode != "import_scan_failed" || failedJob.QuarantinePath == "" || !failedJob.Retryable {
		t.Fatalf("expected retryable import scan failure with quarantine path, got %+v", failedJob)
	}

	importedPath := filepath.Join(libraryDir, "retry.epub")
	if _, err := os.Stat(importedPath); !os.IsNotExist(err) {
		t.Fatalf("expected failed import target to be quarantined, got %v", err)
	}
	if _, err := os.Stat(failedJob.QuarantinePath); err != nil {
		t.Fatalf("expected quarantined import target at %q: %v", failedJob.QuarantinePath, err)
	}
	if _, err := os.Stat(sourcePath); err != nil {
		t.Fatalf("expected original import source to remain readable: %v", err)
	}

	shouldFailScan = false
	retryResp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/jobs/"+failedJob.ID+"/retry", nil)
	if retryResp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", retryResp.Code, retryResp.Body.String())
	}

	var retryAck jobAcceptedResponse
	decodeJSONResponse(t, retryResp, &retryAck)
	waitForJobStatus(t, database, retryAck.JobID, model.JobStatusSucceeded)

	if _, err := os.Stat(importedPath); err != nil {
		t.Fatalf("expected retried import to publish %q: %v", importedPath, err)
	}
	if _, err := os.Stat(failedJob.QuarantinePath); !os.IsNotExist(err) {
		t.Fatalf("expected quarantined import target to be consumed on retry, got %v", err)
	}

	var attempt int
	var retryOf string
	if err := database.QueryRow("SELECT attempt, COALESCE(retry_of_job_id, '') FROM jobs WHERE id = ?", retryAck.JobID).Scan(&attempt, &retryOf); err != nil {
		t.Fatalf("query retried import job: %v", err)
	}
	if attempt != 2 || retryOf != failedJob.ID {
		t.Fatalf("unexpected retried import metadata: attempt=%d retry_of=%q", attempt, retryOf)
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
	srv.SetRuntimeRoot(t.TempDir())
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

func performMultipartRequest(t *testing.T, handler http.Handler, token, method, path, fieldName, filename string, body []byte) *httptest.ResponseRecorder {
	t.Helper()

	var payload bytes.Buffer
	writer := multipart.NewWriter(&payload)
	part, err := writer.CreateFormFile(fieldName, filename)
	if err != nil {
		t.Fatalf("create multipart form file: %v", err)
	}
	if _, err := part.Write(body); err != nil {
		t.Fatalf("write multipart payload: %v", err)
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}

	req := httptest.NewRequest(method, path, &payload)
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", writer.FormDataContentType())

	resp := httptest.NewRecorder()
	handler.ServeHTTP(resp, req)
	return resp
}

func waitForJobFailure(t *testing.T, database *sql.DB, jobID string) model.Job {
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
			WHERE id = ?`,
			jobID,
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
		if err != nil {
			t.Fatalf("query failed job %q: %v", jobID, err)
		}
		if job.Status == model.JobStatusFailed {
			return job
		}
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for job %q to fail, last status=%q", jobID, job.Status)
		}
		time.Sleep(20 * time.Millisecond)
	}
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

func TestSwitchingToPrivateRequiresAccessList(t *testing.T) {
	root := t.TempDir()
	srv, database, adminToken := newLibraryTestServer(t, []string{root}, nil)
	readerID, readerToken := createAccessTestUser(t, srv, "reader")
	created := createLibraryForTest(t, srv, adminToken, map[string]any{"name": "L", "type": "book", "path": root})
	if _, err := database.Exec("INSERT INTO library_access (user_id, library_id) VALUES (?, ?)", readerID, created.ID); err != nil {
		t.Fatalf("seed access: %v", err)
	}
	path := "/api/v1/libraries/" + created.ID
	expectStatus(t, srv, adminToken, http.MethodPut, path, map[string]any{"visibility": "private"}, http.StatusBadRequest)
	expectStatus(t, srv, adminToken, http.MethodPut, path, map[string]any{"visibility": "private", "access_user_ids": []string{}}, http.StatusOK)
	expectStatus(t, srv, readerToken, http.MethodGet, path, nil, http.StatusForbidden)
}
