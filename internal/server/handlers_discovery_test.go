package server

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/model"
)

func TestDashboardAndContinueReadingReturnSummaries(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	bookID := insertTestBookRecord(t, database, model.LibraryTypeBook, "epub")

	progressResp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/progress/book/"+bookID, map[string]any{
		"progress":    0.42,
		"position":    `{"kind":"epub_cfi","cfi":"epubcfi(/6/4!/4/2/1:0)"}`,
		"is_finished": false,
	})
	if progressResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on progress, got %d: %s", progressResp.Code, progressResp.Body.String())
	}

	continueResp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/progress/continue?limit=8", nil)
	if continueResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on continue reading, got %d: %s", continueResp.Code, continueResp.Body.String())
	}
	var continueItems []contentSummary
	if err := json.Unmarshal(continueResp.Body.Bytes(), &continueItems); err != nil {
		t.Fatalf("decode continue reading: %v", err)
	}
	if len(continueItems) != 1 || continueItems[0].ID != bookID || continueItems[0].Title == "" {
		t.Fatalf("unexpected continue reading payload: %+v", continueItems)
	}
	if continueItems[0].ResumeHref != "/books/"+bookID+"/read" {
		t.Fatalf("unexpected resume href: %s", continueItems[0].ResumeHref)
	}

	dashboardResp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/dashboard", nil)
	if dashboardResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on dashboard, got %d: %s", dashboardResp.Code, dashboardResp.Body.String())
	}
	var dashboard dashboardResponse
	if err := json.Unmarshal(dashboardResp.Body.Bytes(), &dashboard); err != nil {
		t.Fatalf("decode dashboard: %v", err)
	}
	if dashboard.Totals["book"] < 1 {
		t.Fatalf("expected dashboard book total, got %+v", dashboard.Totals)
	}
	if len(dashboard.ContinueReading) != 1 {
		t.Fatalf("expected one continue reading item, got %+v", dashboard.ContinueReading)
	}
}

func TestBatchProgressIncludesUpdatedAt(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	bookID := insertTestBookRecord(t, database, model.LibraryTypeBook, "txt")

	if resp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/progress/book/"+bookID, map[string]any{
		"progress": 0.2,
		"position": `{"kind":"scroll_ratio","scroll_ratio":0.2}`,
	}); resp.Code != http.StatusOK {
		t.Fatalf("expected 200 on progress, got %d: %s", resp.Code, resp.Body.String())
	}

	resp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/progress/batch/book?ids="+bookID, nil)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200 on batch progress, got %d: %s", resp.Code, resp.Body.String())
	}
	var payload map[string]map[string]any
	if err := json.Unmarshal(resp.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode batch progress: %v", err)
	}
	if payload[bookID]["updated_at"] == nil || payload[bookID]["updated_at"] == "" {
		t.Fatalf("expected updated_at in batch progress, got %+v", payload[bookID])
	}
}

func TestMangaChapterProgressRoundTrip(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	libraryID := insertTestLibrary(t, database, model.LibraryTypeManga)
	seriesID := uuid.New().String()
	chapterID := uuid.New().String()
	if _, err := database.Exec(
		`INSERT INTO manga_series (id, library_id, title) VALUES (?, ?, ?)`,
		seriesID, libraryID, "Fixture Manga",
	); err != nil {
		t.Fatalf("insert manga series: %v", err)
	}
	if _, err := database.Exec(
		`INSERT INTO manga_chapters (id, series_id, title, chapter_number, source_type, source_path, page_count, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		chapterID, seriesID, "Chapter 1", 1, "directory", "/tmp/manga/ch1", 3, 1,
	); err != nil {
		t.Fatalf("insert manga chapter: %v", err)
	}

	if resp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/progress/manga_chapter/"+chapterID, map[string]any{
		"progress": 0.5,
		"position": `{"kind":"manga_page","chapter_id":"` + chapterID + `","page":1}`,
	}); resp.Code != http.StatusOK {
		t.Fatalf("expected 200 on manga chapter progress, got %d: %s", resp.Code, resp.Body.String())
	}

	resp := performJSONRequest(t, srv, token, http.MethodGet, "/api/v1/progress/continue", nil)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200 on continue reading, got %d: %s", resp.Code, resp.Body.String())
	}
	var items []contentSummary
	if err := json.Unmarshal(resp.Body.Bytes(), &items); err != nil {
		t.Fatalf("decode continue reading: %v", err)
	}
	if len(items) != 1 || items[0].Type != "manga" || items[0].ResumeHref != "/manga/"+seriesID+"/chapters/"+chapterID+"/read" {
		t.Fatalf("unexpected manga continue payload: %+v", items)
	}
}
