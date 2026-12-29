package server

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/search"
)

type accessFixture struct {
	srv         *Server
	db          *sql.DB
	adminToken  string
	readerToken string
	readerID    string
	publicLib   string
	privateLib  string
	publicBook  string
	privateBook string
}

func insertAccessTestBook(t *testing.T, database *sql.DB, libraryID, title string) string {
	t.Helper()
	id := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO books (id, library_id, title, format, file_path) VALUES (?, ?, ?, 'epub', ?)",
		id, libraryID, title, "/tmp/"+id+".epub",
	); err != nil {
		t.Fatalf("insert book: %v", err)
	}
	return id
}

func createAccessTestUser(t *testing.T, srv *Server, name string) (string, string) {
	t.Helper()
	user, err := srv.auth.CreateUser(name, "password", "user")
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	pair, err := srv.auth.Login(user.Username, "password")
	if err != nil {
		t.Fatalf("login user: %v", err)
	}
	return user.ID, pair.AccessToken
}

func newAccessFixture(t *testing.T) accessFixture {
	t.Helper()
	srv, database, adminToken := newLibraryTestServer(t, nil, nil)
	readerID, readerToken := createAccessTestUser(t, srv, "reader")
	f := accessFixture{srv: srv, db: database, adminToken: adminToken, readerID: readerID, readerToken: readerToken}
	f.publicLib = insertTestLibrary(t, database, model.LibraryTypeBook)
	f.privateLib = insertTestLibrary(t, database, model.LibraryTypeBook)
	if _, err := database.Exec("UPDATE libraries SET visibility = 'private' WHERE id = ?", f.privateLib); err != nil {
		t.Fatalf("make library private: %v", err)
	}
	f.publicBook = insertAccessTestBook(t, database, f.publicLib, "Public Book")
	f.privateBook = insertAccessTestBook(t, database, f.privateLib, "Private Book")
	return f
}

func expectStatus(t *testing.T, srv http.Handler, token, method, path string, body any, want int) {
	t.Helper()
	resp := performJSONRequest(t, srv, token, method, path, body)
	if resp.Code != want {
		t.Fatalf("%s %s: expected %d, got %d: %s", method, path, want, resp.Code, resp.Body.String())
	}
}

func TestProgressAndBookmarksRequireContentAccess(t *testing.T) {
	f := newAccessFixture(t)
	progress := map[string]any{"progress": 0.5, "position": "p"}
	bookmark := map[string]any{"position": "p"}

	expectStatus(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/progress/book/"+f.privateBook, nil, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodPut, "/api/v1/progress/book/"+f.privateBook, progress, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/bookmarks/book/"+f.privateBook, nil, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/bookmarks/book/"+f.privateBook, bookmark, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/progress/book/missing", nil, http.StatusNotFound)
	expectStatus(t, f.srv, f.adminToken, http.MethodPut, "/api/v1/progress/book/missing", progress, http.StatusNotFound)
	expectStatus(t, f.srv, f.adminToken, http.MethodPost, "/api/v1/bookmarks/book/missing", bookmark, http.StatusNotFound)
	expectStatus(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/progress/other/"+f.publicBook, nil, http.StatusBadRequest)

	expectStatus(t, f.srv, f.readerToken, http.MethodPut, "/api/v1/progress/book/"+f.publicBook, progress, http.StatusOK)
	resp := performJSONRequest(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/bookmarks/book/"+f.publicBook, bookmark)
	if resp.Code != http.StatusCreated {
		t.Fatalf("create bookmark: %d %s", resp.Code, resp.Body.String())
	}
	var created model.Bookmark
	decodeJSONResponse(t, resp, &created)

	// Grant access, write, then revoke it.
	if _, err := f.db.Exec("INSERT INTO library_access (user_id, library_id) VALUES (?, ?)", f.readerID, f.privateLib); err != nil {
		t.Fatalf("grant access: %v", err)
	}
	expectStatus(t, f.srv, f.readerToken, http.MethodPut, "/api/v1/progress/book/"+f.privateBook, progress, http.StatusOK)
	resp = performJSONRequest(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/bookmarks/book/"+f.privateBook, bookmark)
	var privateBookmark model.Bookmark
	decodeJSONResponse(t, resp, &privateBookmark)
	if _, err := f.db.Exec("DELETE FROM library_access WHERE user_id = ?", f.readerID); err != nil {
		t.Fatalf("revoke access: %v", err)
	}

	resp = performJSONRequest(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/progress/batch/book?ids="+f.publicBook+","+f.privateBook, nil)
	var batch map[string]model.ReadingProgress
	decodeJSONResponse(t, resp, &batch)
	if _, ok := batch[f.publicBook]; !ok || len(batch) != 1 {
		t.Fatalf("expected only the public book in batch progress, got %v", batch)
	}
	expectStatus(t, f.srv, f.readerToken, http.MethodDelete, "/api/v1/bookmarks/"+privateBookmark.ID, nil, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodDelete, "/api/v1/bookmarks/"+created.ID, nil, http.StatusNoContent)
}

func TestMangaChapterProgressIsAccepted(t *testing.T) {
	f := newAccessFixture(t)
	lib := insertTestLibrary(t, f.db, model.LibraryTypeManga)
	series, chapter := uuid.New().String(), uuid.New().String()
	if _, err := f.db.Exec("INSERT INTO manga_series (id, library_id, title, added_at, updated_at) VALUES (?, ?, 'Series', ?, ?)", series, lib, db.Now(), db.Now()); err != nil {
		t.Fatalf("insert series: %v", err)
	}
	if _, err := f.db.Exec("INSERT INTO manga_chapters (id, series_id, title, chapter_number, source_type, source_path, added_at) VALUES (?, ?, 'One', 1, 'zip', '/tmp/one.cbz', ?)", chapter, series, db.Now()); err != nil {
		t.Fatalf("insert chapter: %v", err)
	}
	expectStatus(t, f.srv, f.readerToken, http.MethodPut, "/api/v1/progress/manga/"+chapter, map[string]any{"progress": 0.2}, http.StatusOK)
	resp := performJSONRequest(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/progress/batch/manga?ids="+chapter, nil)
	var batch map[string]model.ReadingProgress
	decodeJSONResponse(t, resp, &batch)
	if _, ok := batch[chapter]; !ok {
		t.Fatalf("expected chapter progress in batch, got %s", resp.Body.String())
	}
}

func TestTagsRequireContentAccessAndAdminDelete(t *testing.T) {
	f := newAccessFixture(t)
	resp := performJSONRequest(t, f.srv, f.adminToken, http.MethodPost, "/api/v1/tags", map[string]any{"name": "shared"})
	var tag tagResponse
	decodeJSONResponse(t, resp, &tag)
	body := map[string]any{"tag_id": tag.ID}

	expectStatus(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/tags/book/"+f.privateBook, body, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/tags/book/"+f.privateBook, nil, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodDelete, "/api/v1/tags/book/"+f.privateBook+"/"+tag.ID, nil, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/tags/book/missing", body, http.StatusNotFound)
	expectStatus(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/tags/book/"+f.publicBook, body, http.StatusOK)

	expectStatus(t, f.srv, f.readerToken, http.MethodDelete, "/api/v1/tags/"+tag.ID, nil, http.StatusForbidden)
	expectStatus(t, f.srv, f.adminToken, http.MethodDelete, "/api/v1/tags/"+tag.ID, nil, http.StatusNoContent)
}

func TestShelvesFilterInaccessibleContent(t *testing.T) {
	f := newAccessFixture(t)

	resp := performJSONRequest(t, f.srv, f.adminToken, http.MethodPost, "/api/v1/shelves", map[string]any{"name": "Shared", "is_public": true})
	var shared shelfResponse
	decodeJSONResponse(t, resp, &shared)
	for _, id := range []string{f.publicBook, f.privateBook} {
		expectStatus(t, f.srv, f.adminToken, http.MethodPost, "/api/v1/shelves/"+shared.ID+"/items", map[string]any{"content_type": "book", "content_id": id}, http.StatusCreated)
	}
	resp = performJSONRequest(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/shelves/"+shared.ID, nil)
	var detail struct {
		Items []shelfItemResponse `json:"items"`
	}
	decodeJSONResponse(t, resp, &detail)
	if len(detail.Items) != 1 || detail.Items[0].ContentID != f.publicBook {
		t.Fatalf("expected only public item, got %s", resp.Body.String())
	}

	resp = performJSONRequest(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/shelves", map[string]any{"name": "Mine"})
	var mine shelfResponse
	decodeJSONResponse(t, resp, &mine)
	expectStatus(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/shelves/"+mine.ID+"/items", map[string]any{"content_type": "book", "content_id": f.privateBook}, http.StatusForbidden)
	expectStatus(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/shelves/"+mine.ID+"/items", map[string]any{"content_type": "book", "content_id": "missing"}, http.StatusNotFound)
	expectStatus(t, f.srv, f.readerToken, http.MethodPost, "/api/v1/shelves/"+mine.ID+"/items", map[string]any{"content_type": "book", "content_id": f.publicBook}, http.StatusCreated)

	_, otherToken := createAccessTestUser(t, f.srv, "other")
	expectStatus(t, f.srv, otherToken, http.MethodGet, "/api/v1/shelves/"+mine.ID, nil, http.StatusNotFound)
}

func TestNonAdminLibrariesHideStoragePaths(t *testing.T) {
	f := newAccessFixture(t)
	assertHidden := func(lib map[string]any) {
		t.Helper()
		for _, key := range []string{"path", "sources"} {
			if _, ok := lib[key]; ok {
				t.Fatalf("expected %q to be hidden, got %v", key, lib[key])
			}
		}
	}

	resp := performJSONRequest(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/libraries", nil)
	var libs []map[string]any
	decodeJSONResponse(t, resp, &libs)
	if len(libs) != 1 {
		t.Fatalf("expected 1 library, got %s", resp.Body.String())
	}
	assertHidden(libs[0])

	resp = performJSONRequest(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/libraries/"+f.publicLib, nil)
	var lib map[string]any
	decodeJSONResponse(t, resp, &lib)
	assertHidden(lib)

	resp = performJSONRequest(t, f.srv, f.adminToken, http.MethodGet, "/api/v1/libraries/"+f.publicLib, nil)
	var adminLib map[string]any
	decodeJSONResponse(t, resp, &adminLib)
	if adminLib["path"] == nil {
		t.Fatalf("expected admin to see path, got %s", resp.Body.String())
	}
}

func TestSearchFiltersAccessBeforePagination(t *testing.T) {
	f := newAccessFixture(t)
	idx, err := search.Open(filepath.Join(t.TempDir(), "index"), slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("open search index: %v", err)
	}
	t.Cleanup(func() { idx.Close() })
	f.srv.searchIndex = idx

	visible := map[string]bool{}
	for i := 0; i < 6; i++ {
		id := insertAccessTestBook(t, f.db, f.privateLib, "zebra zebra zebra")
		f.srv.reindexBook(id)
	}
	for i := 0; i < 3; i++ {
		id := insertAccessTestBook(t, f.db, f.publicLib, fmt.Sprintf("a long title about zebra number %d", i))
		visible[id] = true
		f.srv.reindexBook(id)
	}

	type searchPage struct {
		Results []search.SearchResult `json:"results"`
		Total   int                   `json:"total"`
	}
	seen := map[string]bool{}
	for page, want := range map[int]int{1: 2, 2: 1} {
		resp := performJSONRequest(t, f.srv, f.readerToken, http.MethodGet, fmt.Sprintf("/api/v1/search?q=zebra&limit=2&page=%d", page), nil)
		var result searchPage
		decodeJSONResponse(t, resp, &result)
		if result.Total != 3 || len(result.Results) != want {
			t.Fatalf("page %d: expected total 3 and %d results, got %s", page, want, resp.Body.String())
		}
		for _, r := range result.Results {
			if !visible[r.ID] {
				t.Fatalf("unexpected result %s", r.ID)
			}
			seen[r.ID] = true
		}
	}
	if len(seen) != 3 {
		t.Fatalf("expected all visible results across pages, got %d", len(seen))
	}

	resp := performJSONRequest(t, f.srv, f.readerToken, http.MethodGet, "/api/v1/search?q=zebra&type=paper", nil)
	var empty searchPage
	decodeJSONResponse(t, resp, &empty)
	if resp.Code != http.StatusOK || empty.Total != 0 || len(empty.Results) != 0 {
		t.Fatalf("expected empty paper search, got %d %s", resp.Code, resp.Body.String())
	}

	resp = performJSONRequest(t, f.srv, f.adminToken, http.MethodGet, "/api/v1/search?q=zebra", nil)
	var adminResult searchPage
	decodeJSONResponse(t, resp, &adminResult)
	if adminResult.Total != 9 {
		t.Fatalf("expected admin total 9, got %s", resp.Body.String())
	}
}

func TestOPDSCatalogAdminSeesPrivateLibraries(t *testing.T) {
	f := newAccessFixture(t)
	var accessRows int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM library_access WHERE library_id = ?", f.privateLib).Scan(&accessRows); err != nil {
		t.Fatal(err)
	}
	if accessRows != 0 {
		t.Fatalf("expected private library without library_access rows, got %d", accessRows)
	}

	listTotal := func(token, libraryID string) int {
		t.Helper()
		resp := performJSONRequest(t, f.srv, token, http.MethodGet, "/api/v1/books?library="+libraryID, nil)
		if resp.Code != http.StatusOK {
			t.Fatalf("list books: expected 200, got %d: %s", resp.Code, resp.Body.String())
		}
		var page struct {
			Total int `json:"total"`
		}
		decodeJSONResponse(t, resp, &page)
		return page.Total
	}
	if got := listTotal(f.adminToken, f.privateLib); got != 1 {
		t.Fatalf("admin book list should include the private library, got total %d", got)
	}
	if got := listTotal(f.readerToken, f.privateLib); got != 0 {
		t.Fatalf("reader book list should hide the private library, got total %d", got)
	}

	feed := func(username string) string {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/opds/v1.2/catalog.xml", nil)
		req.SetBasicAuth(username, "password")
		resp := httptest.NewRecorder()
		f.srv.ServeHTTP(resp, req)
		if resp.Code != http.StatusOK {
			t.Fatalf("opds %s: expected 200, got %d: %s", username, resp.Code, resp.Body.String())
		}
		return resp.Body.String()
	}

	adminFeed := feed("admin")
	if !strings.Contains(adminFeed, f.privateBook) || !strings.Contains(adminFeed, f.publicBook) {
		t.Fatalf("admin OPDS catalog missing books: %s", adminFeed)
	}
	readerFeed := feed("reader")
	if !strings.Contains(readerFeed, f.publicBook) || strings.Contains(readerFeed, f.privateBook) {
		t.Fatalf("reader OPDS catalog access mismatch: %s", readerFeed)
	}
}

func TestLibraryAndSourceChangesNotifyWatcher(t *testing.T) {
	root := t.TempDir()
	primary, extra := filepath.Join(root, "a"), filepath.Join(root, "b")
	for _, dir := range []string{primary, extra} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
	}
	srv, _, token := newLibraryTestServer(t, []string{root}, nil)
	calls := 0
	srv.SetLibrariesChangedCallback(func() { calls++ })
	step := func(method, path string, body any, want int) []byte {
		t.Helper()
		before := calls
		resp := performJSONRequest(t, srv, token, method, path, body)
		if resp.Code != want || calls != before+1 {
			t.Fatalf("%s %s: status %d, notified %d: %s", method, path, resp.Code, calls-before, resp.Body.String())
		}
		return resp.Body.Bytes()
	}

	var lib model.Library
	if err := json.Unmarshal(step(http.MethodPost, "/api/v1/libraries", map[string]any{"name": "L", "type": "book", "path": primary, "scan_mode": "manual"}, http.StatusCreated), &lib); err != nil {
		t.Fatalf("decode: %v", err)
	}
	base := "/api/v1/libraries/" + lib.ID
	var source model.LibrarySource
	if err := json.Unmarshal(step(http.MethodPost, base+"/sources", map[string]any{"path": extra}, http.StatusCreated), &source); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if !source.WatchEnabled {
		t.Fatalf("expected new source to enable watching by default")
	}
	step(http.MethodPut, base+"/sources/"+lib.Sources[0].ID, map[string]any{"watch_enabled": false}, http.StatusOK)
	var updated model.Library
	if err := json.Unmarshal(step(http.MethodPut, base, map[string]any{"scan_mode": "auto"}, http.StatusOK), &updated); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if updated.Sources[0].WatchEnabled {
		t.Fatalf("expected primary source watch setting to be preserved")
	}
	step(http.MethodDelete, base+"/sources/"+source.ID, nil, http.StatusNoContent)
	step(http.MethodDelete, base, nil, http.StatusNoContent)
}
