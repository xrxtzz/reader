package server

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/metadata"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

const metadataRefreshTimeout = 30 * time.Second

func (s *Server) handleRefreshBookMetadata(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}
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
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}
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
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}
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
		Message:  fmt.Sprintf("Applying metadata from %s using %s policy", meta.Source, lib.MetadataApplyPolicy),
	}); err != nil && s.log != nil {
		s.log.Error("failed to update metadata refresh stage", "job_id", jobID, "error", err)
	}
	coverPath := ""
	if lib.MetadataApplyPolicy == model.MetadataApplyOverwriteUnlocked || strings.TrimSpace(currentCoverPath.String) == "" {
		coverPath = s.storeMetadataCover(ctx, lib.Type, id, currentCoverPath.String, meta.CoverURL)
	}
	overwritePolicy := string(model.MetadataApplyOverwriteUnlocked)
	policy := string(lib.MetadataApplyPolicy)

	_, err = s.db.Exec(`UPDATE books SET
		title = CASE WHEN ? != '' AND (? = ? OR COALESCE(title, '') = '') THEN ? ELSE title END,
		author = CASE WHEN ? != '' AND (? = ? OR COALESCE(author, '') = '') THEN ? ELSE author END,
		publisher = CASE WHEN ? != '' AND (? = ? OR COALESCE(publisher, '') = '') THEN ? ELSE publisher END,
		isbn = CASE WHEN ? != '' AND (? = ? OR COALESCE(isbn, '') = '') THEN ? ELSE isbn END,
		description = CASE WHEN ? != '' AND (? = ? OR COALESCE(description, '') = '') THEN ? ELSE description END,
		language = CASE WHEN ? != '' AND (? = ? OR COALESCE(language, '') = '') THEN ? ELSE language END,
		publish_date = CASE WHEN ? != '' AND (? = ? OR COALESCE(publish_date, '') = '') THEN ? ELSE publish_date END,
		page_count = CASE WHEN ? > 0 AND (? = ? OR COALESCE(page_count, 0) = 0) THEN ? ELSE page_count END,
		cover_path = CASE WHEN ? != '' AND (? = ? OR COALESCE(cover_path, '') = '') THEN ? ELSE cover_path END,
		metadata_ref = CASE WHEN ? != '' AND (? = ? OR COALESCE(metadata_ref, '') = '') THEN ? ELSE metadata_ref END,
		rating_average = CASE WHEN ? > 0 AND (? = ? OR COALESCE(rating_average, 0) = 0) THEN ? ELSE rating_average END,
		rating_count = CASE WHEN ? > 0 AND (? = ? OR COALESCE(rating_count, 0) = 0) THEN ? ELSE rating_count END,
		metadata_source = CASE WHEN ? != '' AND (? = ? OR COALESCE(metadata_source, '') = '') THEN ? ELSE metadata_source END,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, policy, overwritePolicy, meta.Title,
		meta.Author, policy, overwritePolicy, meta.Author,
		meta.Publisher, policy, overwritePolicy, meta.Publisher,
		meta.ISBN, policy, overwritePolicy, meta.ISBN,
		meta.Description, policy, overwritePolicy, meta.Description,
		meta.Language, policy, overwritePolicy, meta.Language,
		meta.PublishDate, policy, overwritePolicy, meta.PublishDate,
		meta.PageCount, policy, overwritePolicy, meta.PageCount,
		coverPath, policy, overwritePolicy, coverPath,
		meta.ExternalID, policy, overwritePolicy, meta.ExternalID,
		meta.RatingAverage, policy, overwritePolicy, meta.RatingAverage,
		meta.RatingCount, policy, overwritePolicy, meta.RatingCount,
		meta.Source, policy, overwritePolicy, meta.Source,
		db.Now(), id,
	)
	if err != nil {
		return fmt.Errorf("failed to update metadata: %w", err)
	}

	s.reindexBook(id)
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
		Message:  fmt.Sprintf("Applying metadata from %s using %s policy", meta.Source, lib.MetadataApplyPolicy),
	}); err != nil && s.log != nil {
		s.log.Error("failed to update metadata refresh stage", "job_id", jobID, "error", err)
	}
	coverPath := ""
	if lib.MetadataApplyPolicy == model.MetadataApplyOverwriteUnlocked || strings.TrimSpace(currentCoverPath.String) == "" {
		coverPath = s.storeMetadataCover(ctx, lib.Type, id, currentCoverPath.String, meta.CoverURL)
	}
	overwritePolicy := string(model.MetadataApplyOverwriteUnlocked)
	policy := string(lib.MetadataApplyPolicy)

	_, err = s.db.Exec(`UPDATE manga_series SET
		title = CASE WHEN ? != '' AND (? = ? OR COALESCE(title, '') = '') THEN ? ELSE title END,
		title_original = CASE WHEN ? != '' AND (? = ? OR COALESCE(title_original, '') = '') THEN ? ELSE title_original END,
		author = CASE WHEN ? != '' AND (? = ? OR COALESCE(author, '') = '') THEN ? ELSE author END,
		artist = CASE WHEN ? != '' AND (? = ? OR COALESCE(artist, '') = '') THEN ? ELSE artist END,
		description = CASE WHEN ? != '' AND (? = ? OR COALESCE(description, '') = '') THEN ? ELSE description END,
		status = CASE WHEN ? != '' AND (? = ? OR COALESCE(status, '') = '') THEN ? ELSE status END,
		cover_path = CASE WHEN ? != '' AND (? = ? OR COALESCE(cover_path, '') = '') THEN ? ELSE cover_path END,
		metadata_source = CASE WHEN ? != '' AND (? = ? OR COALESCE(metadata_source, '') = '') THEN ? ELSE metadata_source END,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, policy, overwritePolicy, meta.Title,
		meta.TitleOriginal, policy, overwritePolicy, meta.TitleOriginal,
		meta.Author, policy, overwritePolicy, meta.Author,
		meta.Artist, policy, overwritePolicy, meta.Artist,
		meta.Description, policy, overwritePolicy, meta.Description,
		meta.Status, policy, overwritePolicy, meta.Status,
		coverPath, policy, overwritePolicy, coverPath,
		meta.Source, policy, overwritePolicy, meta.Source,
		db.Now(), id,
	)
	if err != nil {
		return fmt.Errorf("failed to update metadata: %w", err)
	}

	s.reindexManga(id)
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
		Message:  fmt.Sprintf("Applying metadata from %s using %s policy", meta.Source, lib.MetadataApplyPolicy),
	}); err != nil && s.log != nil {
		s.log.Error("failed to update metadata refresh stage", "job_id", jobID, "error", err)
	}
	overwritePolicy := string(model.MetadataApplyOverwriteUnlocked)
	policy := string(lib.MetadataApplyPolicy)

	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("failed to begin metadata update: %w", err)
	}
	defer tx.Rollback()

	_, err = tx.Exec(`UPDATE papers SET
		title = CASE WHEN ? != '' AND (? = ? OR COALESCE(title, '') = '') THEN ? ELSE title END,
		abstract = CASE WHEN ? != '' AND (? = ? OR COALESCE(abstract, '') = '') THEN ? ELSE abstract END,
		doi = CASE WHEN ? != '' AND (? = ? OR COALESCE(doi, '') = '') THEN ? ELSE doi END,
		arxiv_id = CASE WHEN ? != '' AND (? = ? OR COALESCE(arxiv_id, '') = '') THEN ? ELSE arxiv_id END,
		year = CASE WHEN ? > 0 AND (? = ? OR COALESCE(year, 0) = 0) THEN ? ELSE year END,
		venue = CASE WHEN ? != '' AND (? = ? OR COALESCE(venue, '') = '') THEN ? ELSE venue END,
		metadata_source = CASE WHEN ? != '' AND (? = ? OR COALESCE(metadata_source, '') = '') THEN ? ELSE metadata_source END,
		updated_at = ?
		WHERE id = ?`,
		meta.Title, policy, overwritePolicy, meta.Title,
		meta.Abstract, policy, overwritePolicy, meta.Abstract,
		meta.DOI, policy, overwritePolicy, meta.DOI,
		meta.ArxivID, policy, overwritePolicy, meta.ArxivID,
		meta.Year, policy, overwritePolicy, meta.Year,
		meta.Venue, policy, overwritePolicy, meta.Venue,
		meta.Source, policy, overwritePolicy, meta.Source,
		db.Now(), id,
	)
	if err != nil {
		return fmt.Errorf("failed to update metadata: %w", err)
	}

	shouldReplaceAuthors := lib.MetadataApplyPolicy == model.MetadataApplyOverwriteUnlocked
	if !shouldReplaceAuthors && len(meta.Authors) > 0 {
		var existingAuthors int
		if err := tx.QueryRow("SELECT COUNT(*) FROM paper_authors WHERE paper_id = ?", id).Scan(&existingAuthors); err != nil {
			return fmt.Errorf("failed to count paper authors: %w", err)
		}
		shouldReplaceAuthors = existingAuthors == 0
	}
	if shouldReplaceAuthors {
		if _, err := tx.Exec("DELETE FROM paper_authors WHERE paper_id = ?", id); err != nil {
			return fmt.Errorf("failed to clear paper authors: %w", err)
		}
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

	s.reindexPaper(id)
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
