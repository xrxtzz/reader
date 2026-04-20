package server

import (
	"context"
	"database/sql"
	"io"
	"log/slog"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/metadata"
	"github.com/xrxtzz/reader/internal/model"
)

type testBookProvider struct {
	name   string
	result *metadata.BookMetadata
}

func (p *testBookProvider) Name() string { return p.name }

func (p *testBookProvider) FetchByISBN(context.Context, string) (*metadata.BookMetadata, error) {
	if p.result == nil {
		return nil, nil
	}
	meta := *p.result
	return &meta, nil
}

func (p *testBookProvider) SearchByTitle(context.Context, string) (*metadata.BookMetadata, error) {
	if p.result == nil {
		return nil, nil
	}
	meta := *p.result
	return &meta, nil
}

type testMangaProvider struct {
	name   string
	result *metadata.MangaMetadata
}

func (p *testMangaProvider) Name() string { return p.name }

func (p *testMangaProvider) SearchByTitle(context.Context, string) (*metadata.MangaMetadata, error) {
	if p.result == nil {
		return nil, nil
	}
	meta := *p.result
	return &meta, nil
}

func (p *testMangaProvider) FetchByID(context.Context, string) (*metadata.MangaMetadata, error) {
	if p.result == nil {
		return nil, nil
	}
	meta := *p.result
	return &meta, nil
}

type testPaperProvider struct {
	name   string
	result *metadata.PaperMetadata
}

func (p *testPaperProvider) Name() string { return p.name }

func (p *testPaperProvider) FetchByDOI(context.Context, string) (*metadata.PaperMetadata, error) {
	if p.result == nil {
		return nil, nil
	}
	meta := *p.result
	return &meta, nil
}

func (p *testPaperProvider) SearchByTitle(context.Context, string) (*metadata.PaperMetadata, error) {
	if p.result == nil {
		return nil, nil
	}
	meta := *p.result
	return &meta, nil
}

func TestRefreshBookMetadataQueuesJobAndUpdatesRecord(t *testing.T) {
	srv, database, token := newMetadataRefreshTestServer(t)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeBook)
	bookID := uuid.New().String()
	_, err := database.Exec(
		"INSERT INTO books (id, library_id, title, format, file_path) VALUES (?, ?, ?, ?, ?)",
		bookID, libraryID, "Old Title", "epub", "/tmp/book.epub",
	)
	if err != nil {
		t.Fatalf("insert book: %v", err)
	}

	srv.metadata.RegisterBookProvider(&testBookProvider{
		name: "test_book",
		result: &metadata.BookMetadata{
			Title:     "New Title",
			Author:    "New Author",
			Publisher: "New Publisher",
		},
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/books/"+bookID+"/metadata/refresh", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack struct {
		Status     string `json:"status"`
		JobID      string `json:"job_id"`
		ResourceID string `json:"resource_id"`
	}
	decodeJSONResponse(t, resp, &ack)
	if ack.Status != "queued" || ack.JobID == "" || ack.ResourceID != bookID {
		t.Fatalf("unexpected metadata refresh ack: %+v", ack)
	}

	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	var title, author, publisher, source string
	err = database.QueryRow("SELECT title, author, publisher, COALESCE(metadata_source, '') FROM books WHERE id = ?", bookID).
		Scan(&title, &author, &publisher, &source)
	if err != nil {
		t.Fatalf("query updated book: %v", err)
	}
	if title != "New Title" || author != "New Author" || publisher != "New Publisher" || source != "test_book" {
		t.Fatalf("unexpected book metadata: title=%q author=%q publisher=%q source=%q", title, author, publisher, source)
	}
}

func TestRefreshMangaMetadataQueuesJobAndUpdatesRecord(t *testing.T) {
	srv, database, token := newMetadataRefreshTestServer(t)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeManga)
	seriesID := uuid.New().String()
	_, err := database.Exec(
		"INSERT INTO manga_series (id, library_id, title) VALUES (?, ?, ?)",
		seriesID, libraryID, "Old Series",
	)
	if err != nil {
		t.Fatalf("insert manga series: %v", err)
	}

	srv.metadata.RegisterMangaProvider(&testMangaProvider{
		name: "test_manga",
		result: &metadata.MangaMetadata{
			Title:       "New Series",
			Author:      "New Author",
			Description: "Updated description",
			Status:      "ongoing",
		},
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/manga/"+seriesID+"/metadata/refresh", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack struct {
		Status     string `json:"status"`
		JobID      string `json:"job_id"`
		ResourceID string `json:"resource_id"`
	}
	decodeJSONResponse(t, resp, &ack)
	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	var title, author, description, status, source string
	err = database.QueryRow("SELECT title, author, description, status, COALESCE(metadata_source, '') FROM manga_series WHERE id = ?", seriesID).
		Scan(&title, &author, &description, &status, &source)
	if err != nil {
		t.Fatalf("query updated manga: %v", err)
	}
	if title != "New Series" || author != "New Author" || description != "Updated description" || status != "ongoing" || source != "test_manga" {
		t.Fatalf("unexpected manga metadata: title=%q author=%q description=%q status=%q source=%q", title, author, description, status, source)
	}
}

func TestRefreshPaperMetadataQueuesJobAndUpdatesRecord(t *testing.T) {
	srv, database, token := newMetadataRefreshTestServer(t)
	libraryID := insertTestLibrary(t, database, model.LibraryTypePaper)
	paperID := uuid.New().String()
	_, err := database.Exec(
		"INSERT INTO papers (id, library_id, title, doi, file_path) VALUES (?, ?, ?, ?, ?)",
		paperID, libraryID, "Old Paper", "10.1000/old", "/tmp/paper.pdf",
	)
	if err != nil {
		t.Fatalf("insert paper: %v", err)
	}

	srv.metadata.RegisterPaperProvider(&testPaperProvider{
		name: "test_paper",
		result: &metadata.PaperMetadata{
			Title: "New Paper",
			DOI:   "10.1000/new",
			Year:  2024,
			Venue: "TestConf",
			Authors: []metadata.PaperAuthorMeta{
				{Name: "Alice", Affiliation: "Reader Lab"},
			},
		},
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/papers/"+paperID+"/metadata/refresh", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack struct {
		Status     string `json:"status"`
		JobID      string `json:"job_id"`
		ResourceID string `json:"resource_id"`
	}
	decodeJSONResponse(t, resp, &ack)
	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	var title, doi, venue, source string
	var year int
	err = database.QueryRow("SELECT title, doi, year, venue, COALESCE(metadata_source, '') FROM papers WHERE id = ?", paperID).
		Scan(&title, &doi, &year, &venue, &source)
	if err != nil {
		t.Fatalf("query updated paper: %v", err)
	}
	if title != "New Paper" || doi != "10.1000/new" || year != 2024 || venue != "TestConf" || source != "test_paper" {
		t.Fatalf("unexpected paper metadata: title=%q doi=%q year=%d venue=%q source=%q", title, doi, year, venue, source)
	}

	var authorName, affiliation string
	err = database.QueryRow("SELECT name, affiliation FROM paper_authors WHERE paper_id = ? ORDER BY position ASC LIMIT 1", paperID).
		Scan(&authorName, &affiliation)
	if err != nil {
		t.Fatalf("query paper author: %v", err)
	}
	if authorName != "Alice" || affiliation != "Reader Lab" {
		t.Fatalf("unexpected paper author: name=%q affiliation=%q", authorName, affiliation)
	}
}

func TestRefreshBookMetadataRejectsLockedContentBeforeQueue(t *testing.T) {
	srv, database, token := newMetadataRefreshTestServer(t)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeBook)
	bookID := uuid.New().String()
	_, err := database.Exec(
		"INSERT INTO books (id, library_id, title, format, file_path, metadata_locked) VALUES (?, ?, ?, ?, ?, 1)",
		bookID, libraryID, "Locked Book", "epub", "/tmp/locked.epub",
	)
	if err != nil {
		t.Fatalf("insert locked book: %v", err)
	}

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/books/"+bookID+"/metadata/refresh", nil)
	if resp.Code != http.StatusConflict {
		t.Fatalf("expected 409, got %d: %s", resp.Code, resp.Body.String())
	}

	var jobs int
	err = database.QueryRow("SELECT COUNT(*) FROM jobs").Scan(&jobs)
	if err != nil {
		t.Fatalf("count jobs: %v", err)
	}
	if jobs != 0 {
		t.Fatalf("expected no jobs to be queued, got %d", jobs)
	}
}

func newMetadataRefreshTestServer(t *testing.T) (*Server, *sql.DB, string) {
	t.Helper()

	srv, database, token := newLibraryTestServer(t, nil, nil)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv.metadata = metadata.NewService(database, logger)
	return srv, database, token
}

func insertTestLibrary(t *testing.T, database *sql.DB, libraryType model.LibraryType) string {
	t.Helper()

	libraryID := uuid.New().String()
	_, err := database.Exec(
		"INSERT INTO libraries (id, name, type, path, scan_mode, writable, import_policy, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		libraryID,
		"Test "+string(libraryType),
		libraryType,
		"/tmp/"+libraryID,
		"manual",
		0,
		"move",
		db.Now(),
	)
	if err != nil {
		t.Fatalf("insert library: %v", err)
	}
	return libraryID
}

func waitForJobStatus(t *testing.T, database *sql.DB, jobID string, expected model.JobStatus) {
	t.Helper()

	deadline := time.Now().Add(2 * time.Second)
	for {
		var status string
		var message string
		err := database.QueryRow("SELECT status, COALESCE(message, '') FROM jobs WHERE id = ?", jobID).Scan(&status, &message)
		if err != nil {
			t.Fatalf("query job %q: %v", jobID, err)
		}
		if status == string(expected) {
			return
		}
		if status == string(model.JobStatusFailed) {
			t.Fatalf("job %q failed unexpectedly: %s", jobID, message)
		}
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for job %q to reach %q, last status=%q", jobID, expected, status)
		}
		time.Sleep(20 * time.Millisecond)
	}
}
