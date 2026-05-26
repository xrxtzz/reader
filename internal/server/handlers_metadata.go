package server

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/metadata"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

const metadataRefreshTimeout = 30 * time.Second

func (s *Server) handleRefreshBookMetadata(w http.ResponseWriter, r *http.Request) {
	if s.metadata == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"metadata service not configured"})
		return
	}

	id := chi.URLParam(r, "id")
	var libraryID string
	var locked int
	err := s.db.QueryRow("SELECT library_id, metadata_locked FROM books WHERE id = ?", id).Scan(&libraryID, &locked)
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusNotFound, errorResponse{"book not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"database error"})
		return
	}
	if locked == 1 {
		writeJSON(w, http.StatusConflict, errorResponse{"metadata is locked"})
		return
	}

	jobID, err := s.queueJob(model.JobTypeMetadataRefresh, id, libraryID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: model.JobSourceMetadataRefreshRequest,
		Message:    "Queued metadata refresh",
	}, model.JobQueueOptions{Retryable: true}, func(jobID string) {
		s.runJob(
			jobID,
			model.JobRuntimeDetails{
				Stage:    model.JobStageRefreshingMetadata,
				Progress: 0.35,
				Message:  "Fetching metadata from providers",
			},
			model.JobRuntimeDetails{
				Stage:    model.JobStagePublished,
				Progress: 1,
				Message:  "Metadata refresh completed",
			},
			"metadata_refresh_failed",
			func() error {
				return s.refreshBookMetadata(jobID, id)
			},
		)
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to queue metadata refresh"})
		return
	}

	writeJSON(w, http.StatusAccepted, jobAcceptedResponse{
		Status:     string(model.JobStatusQueued),
		JobID:      jobID,
		ResourceID: id,
	})
}

func (s *Server) handleRefreshMangaMetadata(w http.ResponseWriter, r *http.Request) {
	if s.metadata == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"metadata service not configured"})
		return
	}

	id := chi.URLParam(r, "id")
	var libraryID string
	var locked int
	err := s.db.QueryRow("SELECT library_id, metadata_locked FROM manga_series WHERE id = ?", id).
		Scan(&libraryID, &locked)
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusNotFound, errorResponse{"manga not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"database error"})
		return
	}
	if locked == 1 {
		writeJSON(w, http.StatusConflict, errorResponse{"metadata is locked"})
		return
	}

	jobID, err := s.queueJob(model.JobTypeMetadataRefresh, id, libraryID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: model.JobSourceMetadataRefreshRequest,
		Message:    "Queued metadata refresh",
	}, model.JobQueueOptions{Retryable: true}, func(jobID string) {
		s.runJob(
			jobID,
			model.JobRuntimeDetails{
				Stage:    model.JobStageRefreshingMetadata,
				Progress: 0.35,
				Message:  "Fetching metadata from providers",
			},
			model.JobRuntimeDetails{
				Stage:    model.JobStagePublished,
				Progress: 1,
				Message:  "Metadata refresh completed",
			},
			"metadata_refresh_failed",
			func() error {
				return s.refreshMangaMetadata(jobID, id)
			},
		)
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to queue metadata refresh"})
		return
	}

	writeJSON(w, http.StatusAccepted, jobAcceptedResponse{
		Status:     string(model.JobStatusQueued),
		JobID:      jobID,
		ResourceID: id,
	})
}

func (s *Server) handleRefreshPaperMetadata(w http.ResponseWriter, r *http.Request) {
	if s.metadata == nil {
		writeJSON(w, http.StatusServiceUnavailable, errorResponse{"metadata service not configured"})
		return
	}

	id := chi.URLParam(r, "id")
	var libraryID string
	var locked int
	err := s.db.QueryRow("SELECT library_id, metadata_locked FROM papers WHERE id = ?", id).Scan(&libraryID, &locked)
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusNotFound, errorResponse{"paper not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"database error"})
		return
	}
	if locked == 1 {
		writeJSON(w, http.StatusConflict, errorResponse{"metadata is locked"})
		return
	}

	jobID, err := s.queueJob(model.JobTypeMetadataRefresh, id, libraryID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: model.JobSourceMetadataRefreshRequest,
		Message:    "Queued metadata refresh",
	}, model.JobQueueOptions{Retryable: true}, func(jobID string) {
		s.runJob(
			jobID,
			model.JobRuntimeDetails{
				Stage:    model.JobStageRefreshingMetadata,
				Progress: 0.35,
				Message:  "Fetching metadata from providers",
			},
			model.JobRuntimeDetails{
				Stage:    model.JobStagePublished,
				Progress: 1,
				Message:  "Metadata refresh completed",
			},
			"metadata_refresh_failed",
			func() error {
				return s.refreshPaperMetadata(jobID, id)
			},
		)
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to queue metadata refresh"})
		return
	}

	writeJSON(w, http.StatusAccepted, jobAcceptedResponse{
		Status:     string(model.JobStatusQueued),
		JobID:      jobID,
		ResourceID: id,
	})
}

func (s *Server) refreshBookMetadata(jobID string, id string) error {
	var title string
	var isbn sql.NullString
	var locked int
	var libraryID string
	var currentCoverPath sql.NullString
	err := s.db.QueryRow(
		"SELECT title, isbn, metadata_locked, library_id, COALESCE(cover_path, '') FROM books WHERE id = ?",
		id,
	).Scan(&title, &isbn, &locked, &libraryID, &currentCoverPath)
	if err == sql.ErrNoRows {
		return fmt.Errorf("book not found")
	}
	if err != nil {
		return fmt.Errorf("database error: %w", err)
	}
	if locked == 1 {
		return fmt.Errorf("metadata is locked")
	}

	ctx, cancel := context.WithTimeout(context.Background(), metadataRefreshTimeout)
	defer cancel()

	lib, err := s.getLibraryByID(libraryID)
	if err != nil {
		return fmt.Errorf("library not found")
	}

	meta, err := s.metadata.FetchBookMetadataWithOptions(ctx, isbn.String, title, metadata.FetchOptions{
		Providers:      lib.MetadataProviderOrder,
		ImageProviders: lib.ImageProviderOrder,
	})
	if err != nil {
		return err
	}
	if meta == nil {
		return fmt.Errorf("no metadata found")
	}
	if err := s.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:    model.JobStageApplyingMetadata,
		Progress: 0.8,
		Message:  fmt.Sprintf("Applying metadata from %s", meta.Source),
	}); err != nil && s.log != nil {
		s.log.Error("failed to update metadata refresh stage", "job_id", jobID, "error", err)
	}
	coverPath := s.storeMetadataCover(ctx, lib.Type, id, currentCoverPath.String, meta.CoverURL)

	_, err = s.db.Exec(`UPDATE books SET
		title = CASE WHEN ? != '' THEN ? ELSE title END,
		author = CASE WHEN ? != '' THEN ? ELSE author END,
		publisher = CASE WHEN ? != '' THEN ? ELSE publisher END,
		isbn = CASE WHEN ? != '' THEN ? ELSE isbn END,
		description = CASE WHEN ? != '' THEN ? ELSE description END,
		language = CASE WHEN ? != '' THEN ? ELSE language END,
		publish_date = CASE WHEN ? != '' THEN ? ELSE publish_date END,
		page_count = CASE WHEN ? > 0 THEN ? ELSE page_count END,
		cover_path = CASE WHEN ? != '' THEN ? ELSE cover_path END,
		metadata_ref = CASE WHEN ? != '' THEN ? ELSE metadata_ref END,
		rating_average = CASE WHEN ? > 0 THEN ? ELSE rating_average END,
		rating_count = CASE WHEN ? > 0 THEN ? ELSE rating_count END,
		metadata_source = ?,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, meta.Title,
		meta.Author, meta.Author,
		meta.Publisher, meta.Publisher,
		meta.ISBN, meta.ISBN,
		meta.Description, meta.Description,
		meta.Language, meta.Language,
		meta.PublishDate, meta.PublishDate,
		meta.PageCount, meta.PageCount,
		coverPath, coverPath,
		meta.ExternalID, meta.ExternalID,
		meta.RatingAverage, meta.RatingAverage,
		meta.RatingCount, meta.RatingCount,
		meta.Source, db.Now(), id,
	)
	if err != nil {
		return fmt.Errorf("failed to update metadata: %w", err)
	}

	return nil
}

func (s *Server) refreshMangaMetadata(jobID string, id string) error {
	var title, bangumiID, mangadexID sql.NullString
	var locked int
	var libraryID string
	var currentCoverPath sql.NullString
	err := s.db.QueryRow(
		"SELECT title, bangumi_id, mangadex_id, metadata_locked, library_id, COALESCE(cover_path, '') FROM manga_series WHERE id = ?",
		id,
	).Scan(&title, &bangumiID, &mangadexID, &locked, &libraryID, &currentCoverPath)
	if err == sql.ErrNoRows {
		return fmt.Errorf("manga not found")
	}
	if err != nil {
		return fmt.Errorf("database error: %w", err)
	}
	if locked == 1 {
		return fmt.Errorf("metadata is locked")
	}

	ctx, cancel := context.WithTimeout(context.Background(), metadataRefreshTimeout)
	defer cancel()

	lib, err := s.getLibraryByID(libraryID)
	if err != nil {
		return fmt.Errorf("library not found")
	}

	meta, err := s.metadata.FetchMangaMetadataWithOptions(ctx, title.String, bangumiID.String, mangadexID.String, metadata.FetchOptions{
		Providers:      lib.MetadataProviderOrder,
		ImageProviders: lib.ImageProviderOrder,
	})
	if err != nil {
		return err
	}
	if meta == nil {
		return fmt.Errorf("no metadata found")
	}
	if err := s.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:    model.JobStageApplyingMetadata,
		Progress: 0.8,
		Message:  fmt.Sprintf("Applying metadata from %s", meta.Source),
	}); err != nil && s.log != nil {
		s.log.Error("failed to update metadata refresh stage", "job_id", jobID, "error", err)
	}
	coverPath := s.storeMetadataCover(ctx, lib.Type, id, currentCoverPath.String, meta.CoverURL)

	_, err = s.db.Exec(`UPDATE manga_series SET
		title = CASE WHEN ? != '' THEN ? ELSE title END,
		title_original = CASE WHEN ? != '' THEN ? ELSE title_original END,
		author = CASE WHEN ? != '' THEN ? ELSE author END,
		artist = CASE WHEN ? != '' THEN ? ELSE artist END,
		description = CASE WHEN ? != '' THEN ? ELSE description END,
		status = CASE WHEN ? != '' THEN ? ELSE status END,
		cover_path = CASE WHEN ? != '' THEN ? ELSE cover_path END,
		metadata_source = ?,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, meta.Title,
		meta.TitleOriginal, meta.TitleOriginal,
		meta.Author, meta.Author,
		meta.Artist, meta.Artist,
		meta.Description, meta.Description,
		meta.Status, meta.Status,
		coverPath, coverPath,
		meta.Source, db.Now(), id,
	)
	if err != nil {
		return fmt.Errorf("failed to update metadata: %w", err)
	}

	return nil
}

func (s *Server) refreshPaperMetadata(jobID string, id string) error {
	var title string
	var doi sql.NullString
	var locked int
	var libraryID string
	err := s.db.QueryRow("SELECT title, doi, metadata_locked, library_id FROM papers WHERE id = ?", id).Scan(&title, &doi, &locked, &libraryID)
	if err == sql.ErrNoRows {
		return fmt.Errorf("paper not found")
	}
	if err != nil {
		return fmt.Errorf("database error: %w", err)
	}
	if locked == 1 {
		return fmt.Errorf("metadata is locked")
	}

	ctx, cancel := context.WithTimeout(context.Background(), metadataRefreshTimeout)
	defer cancel()

	lib, err := s.getLibraryByID(libraryID)
	if err != nil {
		return fmt.Errorf("library not found")
	}

	meta, err := s.metadata.FetchPaperMetadataWithOptions(ctx, doi.String, title, metadata.FetchOptions{
		Providers: lib.MetadataProviderOrder,
	})
	if err != nil {
		return err
	}
	if meta == nil {
		return fmt.Errorf("no metadata found")
	}
	if err := s.setJobState(jobID, model.JobStatusRunning, model.JobRuntimeDetails{
		Stage:    model.JobStageApplyingMetadata,
		Progress: 0.8,
		Message:  fmt.Sprintf("Applying metadata from %s", meta.Source),
	}); err != nil && s.log != nil {
		s.log.Error("failed to update metadata refresh stage", "job_id", jobID, "error", err)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("failed to begin metadata update: %w", err)
	}
	defer tx.Rollback()

	_, err = tx.Exec(`UPDATE papers SET
		title = CASE WHEN ? != '' THEN ? ELSE title END,
		abstract = CASE WHEN ? != '' THEN ? ELSE abstract END,
		doi = CASE WHEN ? != '' THEN ? ELSE doi END,
		arxiv_id = CASE WHEN ? != '' THEN ? ELSE arxiv_id END,
		year = CASE WHEN ? > 0 THEN ? ELSE year END,
		venue = CASE WHEN ? != '' THEN ? ELSE venue END,
		metadata_source = ?,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, meta.Title,
		meta.Abstract, meta.Abstract,
		meta.DOI, meta.DOI,
		meta.ArxivID, meta.ArxivID,
		meta.Year, meta.Year,
		meta.Venue, meta.Venue,
		meta.Source, db.Now(), id,
	)
	if err != nil {
		return fmt.Errorf("failed to update metadata: %w", err)
	}

	if _, err := tx.Exec("DELETE FROM paper_authors WHERE paper_id = ?", id); err != nil {
		return fmt.Errorf("failed to clear paper authors: %w", err)
	}
	if len(meta.Authors) > 0 {
		for i, a := range meta.Authors {
			if _, err := tx.Exec("INSERT INTO paper_authors (id, paper_id, name, affiliation, position) VALUES (?, ?, ?, ?, ?)",
				uuid.New().String(), id, a.Name, a.Affiliation, i); err != nil {
				return fmt.Errorf("failed to insert paper author: %w", err)
			}
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit metadata update: %w", err)
	}

	return nil
}

func (s *Server) storeMetadataCover(ctx context.Context, libraryType model.LibraryType, resourceID, currentPath, coverURL string) string {
	if coverURL == "" {
		return ""
	}

	targetDir := filepath.Join(s.thumbnailRootPath(), processingBucket(libraryType))
	downloadedPath, err := storage.DownloadRemoteImage(ctx, coverURL, targetDir, resourceID)
	if err != nil {
		if s.log != nil {
			s.log.Warn("metadata cover download failed", "resource_id", resourceID, "library_type", libraryType, "url", coverURL, "error", err)
		}
		return ""
	}
	if currentPath != "" && currentPath != downloadedPath && storage.IsWithinRoot(currentPath, s.thumbnailRootPath()) {
		_ = os.Remove(currentPath)
	}
	return downloadedPath
}
