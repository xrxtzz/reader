package server

import (
	"database/sql"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/model"
)

func TestBookStreamServesEpubInline(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	bookID := insertTestBookRecord(t, database, model.LibraryTypeBook, "epub")
	bookPath := filepath.Join(t.TempDir(), "sample.epub")
	if err := os.WriteFile(bookPath, []byte("dummy-epub"), 0o644); err != nil {
		t.Fatalf("write epub fixture: %v", err)
	}

	if _, err := database.Exec("UPDATE books SET file_path = ? WHERE id = ?", bookPath, bookID); err != nil {
		t.Fatalf("update book file path: %v", err)
	}

	resp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/books/"+bookID+"/stream", nil)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}
	if got := resp.Header().Get("Content-Type"); !strings.Contains(got, "application/epub+zip") {
		t.Fatalf("expected EPUB content type, got %q", got)
	}
	if got := resp.Header().Get("Cache-Control"); got != "private, max-age=3600" {
		t.Fatalf("unexpected cache control header: %q", got)
	}
	if resp.Body.String() != "dummy-epub" {
		t.Fatalf("unexpected response body: %q", resp.Body.String())
	}
}

func insertTestBookRecord(t *testing.T, database *sql.DB, libraryType model.LibraryType, format string) string {
	t.Helper()

	libraryID := insertTestLibrary(t, database, libraryType)
	bookID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO books (id, library_id, title, format, file_path) VALUES (?, ?, ?, ?, ?)",
		bookID,
		libraryID,
		"Fixture Book",
		format,
		"/tmp/fixture."+format,
	); err != nil {
		t.Fatalf("insert book: %v", err)
	}

	return bookID
}
