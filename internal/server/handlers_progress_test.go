package server

import (
	"net/http"
	"testing"

	"github.com/xrxtzz/reader/internal/model"
)

func TestUpdateProgressPersistsAndUpdatesReadingState(t *testing.T) {
	srv, database, token := newLibraryTestServer(t, nil, nil)
	bookID := insertTestBookRecord(t, database, model.LibraryTypeBook, "epub")

	insertResp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/progress/book/"+bookID, map[string]any{
		"progress":    0.42,
		"position":    `{"kind":"epub_cfi","cfi":"epubcfi(/6/4!/4/2/1:0)"}`,
		"is_finished": false,
	})
	if insertResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on insert, got %d: %s", insertResp.Code, insertResp.Body.String())
	}

	var storedProgress float64
	var storedPosition string
	var storedFinished bool
	if err := database.QueryRow(
		"SELECT progress, position, is_finished FROM reading_progress WHERE content_type = ? AND content_id = ?",
		"book", bookID,
	).Scan(&storedProgress, &storedPosition, &storedFinished); err != nil {
		t.Fatalf("query inserted progress: %v", err)
	}
	if storedProgress != 0.42 {
		t.Fatalf("expected progress 0.42, got %v", storedProgress)
	}
	if storedPosition == "" {
		t.Fatalf("expected stored position to be non-empty")
	}
	if storedFinished {
		t.Fatalf("expected unfinished progress after insert")
	}

	updateResp := performJSONRequest(t, srv, token, http.MethodPut, "/api/v1/progress/book/"+bookID, map[string]any{
		"progress":    1,
		"position":    `{"kind":"epub_cfi","cfi":"epubcfi(/6/8!/4/2/1:0)"}`,
		"is_finished": true,
	})
	if updateResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on update, got %d: %s", updateResp.Code, updateResp.Body.String())
	}

	var finishedAt string
	if err := database.QueryRow(
		"SELECT progress, position, is_finished, finished_at FROM reading_progress WHERE content_type = ? AND content_id = ?",
		"book", bookID,
	).Scan(&storedProgress, &storedPosition, &storedFinished, &finishedAt); err != nil {
		t.Fatalf("query updated progress: %v", err)
	}
	if storedProgress != 1 {
		t.Fatalf("expected progress 1, got %v", storedProgress)
	}
	if storedPosition != `{"kind":"epub_cfi","cfi":"epubcfi(/6/8!/4/2/1:0)"}` {
		t.Fatalf("unexpected updated position: %s", storedPosition)
	}
	if !storedFinished {
		t.Fatalf("expected finished progress after update")
	}
	if finishedAt == "" {
		t.Fatalf("expected finished_at to be set after finishing")
	}
}
