package server

import (
	"context"
	"database/sql"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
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
	err    error
}

func (p *testBookProvider) Name() string { return p.name }

func (p *testBookProvider) FetchByISBN(context.Context, string) (*metadata.BookMetadata, error) {
	if p.err != nil {
		return nil, p.err
	}
	if p.result == nil {
		return nil, nil
	}
	meta := *p.result
	return &meta, nil
}

func (p *testBookProvider) SearchByTitle(context.Context, string) (*metadata.BookMetadata, error) {
	if p.err != nil {
		return nil, p.err
	}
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

	coverServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte{0xff, 0xd8, 0xff, 0xd9})
	}))
	defer coverServer.Close()

	srv.metadata.RegisterBookProvider(&testBookProvider{
		name: "test_book",
		result: &metadata.BookMetadata{
			Title:         "New Title",
			Author:        "New Author",
			Publisher:     "New Publisher",
			ISBN:          "9781234567890",
			Language:      "zh",
			PublishDate:   "2024-01-01",
			PageCount:     320,
			ExternalID:    "test:book:123",
			RatingAverage: 8.6,
			RatingCount:   1200,
			CoverURL:      coverServer.URL + "/covers/new-title.jpg",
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

	var title, author, publisher, isbn, language, publishDate, source, metadataRef, coverPath string
	var pageCount int
	var ratingAverage float64
	var ratingCount int
	err = database.QueryRow(
		`SELECT title, author, publisher, COALESCE(isbn, ''), COALESCE(language, ''), COALESCE(publish_date, ''),
		        COALESCE(page_count, 0), COALESCE(metadata_source, ''), COALESCE(metadata_ref, ''),
		        COALESCE(rating_average, 0), COALESCE(rating_count, 0), COALESCE(cover_path, '')
		   FROM books WHERE id = ?`,
		bookID,
	).Scan(&title, &author, &publisher, &isbn, &language, &publishDate, &pageCount, &source, &metadataRef, &ratingAverage, &ratingCount, &coverPath)
	if err != nil {
		t.Fatalf("query updated book: %v", err)
	}
	if title != "New Title" || author != "New Author" || publisher != "New Publisher" || isbn != "9781234567890" || language != "zh" || publishDate != "2024-01-01" || pageCount != 320 || source != "test_book" {
		t.Fatalf("unexpected book metadata: title=%q author=%q publisher=%q isbn=%q language=%q publish_date=%q page_count=%d source=%q", title, author, publisher, isbn, language, publishDate, pageCount, source)
	}
	if metadataRef != "test:book:123" || ratingAverage != 8.6 || ratingCount != 1200 {
		t.Fatalf("unexpected rating metadata: ref=%q average=%v count=%d", metadataRef, ratingAverage, ratingCount)
	}
	if coverPath == "" {
		t.Fatal("expected managed cover path to be stored")
	}
	if !strings.HasPrefix(coverPath, srv.thumbnailRootPath()) {
		t.Fatalf("expected cover path %q to live under thumbnail root %q", coverPath, srv.thumbnailRootPath())
	}
	if _, err := os.Stat(coverPath); err != nil {
		t.Fatalf("expected downloaded cover file to exist: %v", err)
	}
}

func TestRefreshBookMetadataFillMissingPolicyPreservesExistingFields(t *testing.T) {
	srv, database, token := newMetadataRefreshTestServer(t)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeBook)
	if _, err := database.Exec("UPDATE libraries SET metadata_apply_policy = ? WHERE id = ?", model.MetadataApplyFillMissing, libraryID); err != nil {
		t.Fatalf("update library metadata policy: %v", err)
	}

	bookID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO books (id, library_id, title, author, publisher, format, file_path) VALUES (?, ?, ?, ?, ?, ?, ?)",
		bookID, libraryID, "Existing Title", "", "Existing Publisher", "epub", "/tmp/book.epub",
	); err != nil {
		t.Fatalf("insert book: %v", err)
	}

	srv.metadata.RegisterBookProvider(&testBookProvider{
		name: "test_book",
		result: &metadata.BookMetadata{
			Title:     "Provider Title",
			Author:    "Provider Author",
			Publisher: "Provider Publisher",
			ISBN:      "9781234567890",
		},
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/books/"+bookID+"/metadata/refresh", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}
	var ack struct {
		JobID string `json:"job_id"`
	}
	decodeJSONResponse(t, resp, &ack)
	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	var title, author, publisher, isbn string
	if err := database.QueryRow(
		"SELECT title, author, publisher, COALESCE(isbn, '') FROM books WHERE id = ?",
		bookID,
	).Scan(&title, &author, &publisher, &isbn); err != nil {
		t.Fatalf("query updated book: %v", err)
	}
	if title != "Existing Title" || publisher != "Existing Publisher" {
		t.Fatalf("expected existing fields to be preserved, got title=%q publisher=%q", title, publisher)
	}
	if author != "Provider Author" || isbn != "9781234567890" {
		t.Fatalf("expected missing fields to be filled, got author=%q isbn=%q", author, isbn)
	}
}

func TestRefreshBookMetadataUsesSeparateImageProviderOrder(t *testing.T) {
	srv, database, token := newMetadataRefreshTestServer(t)
	bookLibraryID := uuid.New().String()
	metadataOrder, err := model.EncodeProviderOrder([]string{"metadata_provider"})
	if err != nil {
		t.Fatalf("encode metadata order: %v", err)
	}
	imageOrder, err := model.EncodeProviderOrder([]string{"image_provider"})
	if err != nil {
		t.Fatalf("encode image order: %v", err)
	}
	_, err = database.Exec(
		`INSERT INTO libraries (
			id, name, type, path, scan_mode, writable, import_policy,
			metadata_auto_fetch, metadata_provider_order, image_provider_order, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		bookLibraryID, "Books", model.LibraryTypeBook, filepath.Join(t.TempDir(), "books"), "manual", 0, "reference", 1, metadataOrder, imageOrder, db.Now(),
	)
	if err != nil {
		t.Fatalf("insert library: %v", err)
	}

	bookID := uuid.New().String()
	if _, err := database.Exec(
		"INSERT INTO books (id, library_id, title, format, file_path) VALUES (?, ?, ?, ?, ?)",
		bookID, bookLibraryID, "Ordered Title", "epub", "/tmp/ordered.epub",
	); err != nil {
		t.Fatalf("insert book: %v", err)
	}

	coverServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte{0x89, 0x50, 0x4e, 0x47})
	}))
	defer coverServer.Close()

	srv.metadata.RegisterBookProvider(&testBookProvider{
		name: "metadata_provider",
		result: &metadata.BookMetadata{
			Title:     "Metadata Title",
			Author:    "Metadata Author",
			Publisher: "Metadata Publisher",
		},
	})
	srv.metadata.RegisterBookProvider(&testBookProvider{
		name: "image_provider",
		result: &metadata.BookMetadata{
			Title:    "Image Title",
			CoverURL: coverServer.URL + "/cover.png",
		},
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/books/"+bookID+"/metadata/refresh", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack struct {
		JobID string `json:"job_id"`
	}
	decodeJSONResponse(t, resp, &ack)
	waitForJobStatus(t, database, ack.JobID, model.JobStatusSucceeded)

	var title, author, source, coverPath string
	if err := database.QueryRow(
		"SELECT title, author, COALESCE(metadata_source, ''), COALESCE(cover_path, '') FROM books WHERE id = ?",
		bookID,
	).Scan(&title, &author, &source, &coverPath); err != nil {
		t.Fatalf("query updated book: %v", err)
	}
	if title != "Metadata Title" || author != "Metadata Author" || source != "metadata_provider" {
		t.Fatalf("unexpected metadata provider application: title=%q author=%q source=%q", title, author, source)
	}
	if coverPath == "" {
		t.Fatal("expected cover path from image provider")
	}
	if !strings.HasPrefix(coverPath, srv.thumbnailRootPath()) {
		t.Fatalf("expected managed cover path, got %q", coverPath)
	}
}

func TestRefreshBookMetadataPersistsProviderErrorCode(t *testing.T) {
	srv, database, token := newMetadataRefreshTestServer(t)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeBook)
	bookID := uuid.New().String()
	_, err := database.Exec(
		"INSERT INTO books (id, library_id, title, format, file_path) VALUES (?, ?, ?, ?, ?)",
		bookID, libraryID, "Blocked Book", "epub", "/tmp/blocked.epub",
	)
	if err != nil {
		t.Fatalf("insert book: %v", err)
	}

	srv.metadata.RegisterBookProvider(&testBookProvider{
		name: "blocked_provider",
		err:  metadata.NewProviderError("blocked_provider", metadata.ErrorCodeProviderBlocked, "provider blocked request", nil),
	})

	resp := performJSONRequest(t, srv, token, http.MethodPost, "/api/v1/books/"+bookID+"/metadata/refresh", nil)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d: %s", resp.Code, resp.Body.String())
	}

	var ack struct {
		JobID string `json:"job_id"`
	}
	decodeJSONResponse(t, resp, &ack)
	waitForJobStatusAllowFailure(t, database, ack.JobID, model.JobStatusFailed)

	var status, message, errorCode string
	if err := database.QueryRow("SELECT status, COALESCE(message, ''), COALESCE(error_code, '') FROM jobs WHERE id = ?", ack.JobID).Scan(&status, &message, &errorCode); err != nil {
		t.Fatalf("query job: %v", err)
	}
	if errorCode != metadata.ErrorCodeProviderBlocked {
		t.Fatalf("error_code = %q, want %q", errorCode, metadata.ErrorCodeProviderBlocked)
	}
	if !strings.Contains(message, "provider blocked request") {
		t.Fatalf("expected provider message, got %q", message)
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
			if expected == model.JobStatusSucceeded {
				waitForNoQueuedOrRunningJobs(t, database)
			}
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

func waitForNoQueuedOrRunningJobs(t *testing.T, database *sql.DB) {
	t.Helper()

	deadline := time.Now().Add(2 * time.Second)
	for {
		var active int
		if err := database.QueryRow(
			"SELECT COUNT(*) FROM jobs WHERE status IN (?, ?)",
			model.JobStatusQueued,
			model.JobStatusRunning,
		).Scan(&active); err != nil {
			t.Fatalf("count active jobs: %v", err)
		}
		if active == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for queued/running jobs to drain, active=%d", active)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func waitForJobStatusAllowFailure(t *testing.T, database *sql.DB, jobID string, expected model.JobStatus) {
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
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for job %q to reach %q, last status=%q message=%q", jobID, expected, status, message)
		}
		time.Sleep(20 * time.Millisecond)
	}
}
