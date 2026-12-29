package server

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
)

func TestContentMetadataUpdatesRequireAdminAndDoNotMutate(t *testing.T) {
	srv, database, _ := newLibraryTestServer(t, nil, nil)
	reader, err := srv.auth.CreateUser("reader", "password", "user")
	if err != nil {
		t.Fatalf("create reader: %v", err)
	}
	tokenPair, err := srv.auth.Login(reader.Username, "password")
	if err != nil {
		t.Fatalf("login reader: %v", err)
	}
	readerToken := tokenPair.AccessToken

	bookID := insertTestBookRecord(t, database, model.LibraryTypeBook, "epub")
	mangaLibraryID := insertTestLibrary(t, database, model.LibraryTypeManga)
	mangaID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO manga_series (id, library_id, title, added_at, updated_at) VALUES (?, ?, ?, ?, ?)",
		mangaID, mangaLibraryID, "Original Manga", db.Now(), db.Now(),
	); err != nil {
		t.Fatalf("insert manga: %v", err)
	}
	paperLibraryID := insertTestLibrary(t, database, model.LibraryTypePaper)
	paperID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO papers (id, library_id, title, file_path, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		paperID, paperLibraryID, "Original Paper", "/tmp/paper.pdf", db.Now(), db.Now(),
	); err != nil {
		t.Fatalf("insert paper: %v", err)
	}

	tests := []struct {
		name      string
		path      string
		table     string
		id        string
		original  string
		updateKey string
	}{
		{
			name:      "book",
			path:      "/api/v1/books/" + bookID,
			table:     "books",
			id:        bookID,
			original:  "Fixture Book",
			updateKey: "title",
		},
		{
			name:      "manga",
			path:      "/api/v1/manga/" + mangaID,
			table:     "manga_series",
			id:        mangaID,
			original:  "Original Manga",
			updateKey: "title",
		},
		{
			name:      "paper",
			path:      "/api/v1/papers/" + paperID,
			table:     "papers",
			id:        paperID,
			original:  "Original Paper",
			updateKey: "title",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			resp := performJSONRequest(t, srv, readerToken, http.MethodPut, tt.path, map[string]any{
				tt.updateKey: "Unauthorized Mutation",
			})
			if resp.Code != http.StatusForbidden {
				t.Fatalf("expected 403, got %d: %s", resp.Code, resp.Body.String())
			}

			var title string
			if err := database.QueryRow("SELECT title FROM "+tt.table+" WHERE id = ?", tt.id).Scan(&title); err != nil {
				t.Fatalf("query title: %v", err)
			}
			if title != tt.original {
				t.Fatalf("expected title to remain %q, got %q", tt.original, title)
			}
		})
	}
}

func TestPaperCitationsRequireLibraryAccess(t *testing.T) {
	srv, database, _ := newLibraryTestServer(t, nil, nil)
	reader, err := srv.auth.CreateUser("reader", "password", "user")
	if err != nil {
		t.Fatalf("create reader: %v", err)
	}
	tokenPair, err := srv.auth.Login(reader.Username, "password")
	if err != nil {
		t.Fatalf("login reader: %v", err)
	}

	libraryID := insertTestLibrary(t, database, model.LibraryTypePaper)
	if _, err := database.Exec("UPDATE libraries SET visibility = 'private' WHERE id = ?", libraryID); err != nil {
		t.Fatalf("make library private: %v", err)
	}
	paperID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO papers (id, library_id, title, file_path, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		paperID, libraryID, "Private Paper", "/tmp/private.pdf", db.Now(), db.Now(),
	); err != nil {
		t.Fatalf("insert paper: %v", err)
	}

	resp := performJSONRequest(t, srv, tokenPair.AccessToken, http.MethodGet, "/api/v1/papers/"+paperID+"/citations", nil)
	if resp.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d: %s", resp.Code, resp.Body.String())
	}
}

func TestMetadataRefreshRequiresAdmin(t *testing.T) {
	srv, database, _ := newLibraryTestServer(t, nil, nil)
	reader, err := srv.auth.CreateUser("reader", "password", "user")
	if err != nil {
		t.Fatalf("create reader: %v", err)
	}
	tokenPair, err := srv.auth.Login(reader.Username, "password")
	if err != nil {
		t.Fatalf("login reader: %v", err)
	}
	readerToken := tokenPair.AccessToken

	bookID := insertTestBookRecord(t, database, model.LibraryTypeBook, "epub")
	mangaLibraryID := insertTestLibrary(t, database, model.LibraryTypeManga)
	mangaID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO manga_series (id, library_id, title, added_at, updated_at) VALUES (?, ?, ?, ?, ?)",
		mangaID, mangaLibraryID, "Refresh Manga", db.Now(), db.Now(),
	); err != nil {
		t.Fatalf("insert manga: %v", err)
	}
	paperLibraryID := insertTestLibrary(t, database, model.LibraryTypePaper)
	paperID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO papers (id, library_id, title, file_path, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		paperID, paperLibraryID, "Refresh Paper", "/tmp/refresh-paper.pdf", db.Now(), db.Now(),
	); err != nil {
		t.Fatalf("insert paper: %v", err)
	}

	for _, path := range []string{
		"/api/v1/books/" + bookID + "/metadata/refresh",
		"/api/v1/manga/" + mangaID + "/metadata/refresh",
		"/api/v1/papers/" + paperID + "/metadata/refresh",
	} {
		resp := performJSONRequest(t, srv, readerToken, http.MethodPost, path, nil)
		if resp.Code != http.StatusForbidden {
			t.Fatalf("%s: expected 403, got %d: %s", path, resp.Code, resp.Body.String())
		}
	}

	var jobs int
	if err := database.QueryRow("SELECT COUNT(*) FROM jobs").Scan(&jobs); err != nil {
		t.Fatalf("count jobs: %v", err)
	}
	if jobs != 0 {
		t.Fatalf("expected no metadata refresh jobs to be queued, got %d", jobs)
	}
}
