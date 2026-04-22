package server

import (
	"database/sql"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/xrxtzz/reader/internal/intake"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

func (s *Server) queueLibraryScanJob(lib model.Library, runtime model.JobRuntimeDetails, options model.JobQueueOptions) (string, error) {
	return s.queueJob(model.JobTypeScan, lib.ID, lib.ID, runtime, options, func(jobID string) {
		s.runScanJob(jobID, lib)
	})
}

func (s *Server) queueUploadJob(plan intake.ManualImportPlan, runtime model.JobRuntimeDetails, options model.JobQueueOptions) (string, error) {
	return s.queueJob(model.JobTypeUpload, plan.Library.ID, plan.Library.ID, runtime, options, func(jobID string) {
		s.runUploadJob(jobID, plan)
	})
}

func (s *Server) queueManualImportJob(plan intake.ManualImportPlan, runtime model.JobRuntimeDetails, options model.JobQueueOptions) (string, error) {
	return s.queueJob(model.JobTypeManualImport, plan.Library.ID, plan.Library.ID, runtime, options, func(jobID string) {
		s.runImportJob(jobID, plan)
	})
}

func (s *Server) queueMetadataRefreshJob(lib model.Library, resourceID string, options model.JobQueueOptions) (string, error) {
	runtime := model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: model.JobSourceMetadataRefreshRequest,
		Message:    "Queued metadata refresh",
	}

	switch lib.Type {
	case model.LibraryTypeBook:
		return s.queueJob(model.JobTypeMetadataRefresh, resourceID, lib.ID, runtime, options, func(jobID string) {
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
					return s.refreshBookMetadata(jobID, resourceID)
				},
			)
		})
	case model.LibraryTypeManga:
		return s.queueJob(model.JobTypeMetadataRefresh, resourceID, lib.ID, runtime, options, func(jobID string) {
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
					return s.refreshMangaMetadata(jobID, resourceID)
				},
			)
		})
	case model.LibraryTypePaper:
		return s.queueJob(model.JobTypeMetadataRefresh, resourceID, lib.ID, runtime, options, func(jobID string) {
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
					return s.refreshPaperMetadata(jobID, resourceID)
				},
			)
		})
	default:
		return "", fmt.Errorf("unsupported library type %q", lib.Type)
	}
}

func (s *Server) retryJob(job model.Job) (string, string, error) {
	options := model.JobQueueOptions{
		Retryable:    job.Retryable,
		Attempt:      job.Attempt + 1,
		RetryOfJobID: job.ID,
	}

	switch job.Type {
	case model.JobTypeScan:
		if s.onScanRequest == nil {
			return "", "", fmt.Errorf("scan worker not configured")
		}
		lib, err := s.getLibraryByID(job.LibraryID)
		if err != nil {
			return "", "", fmt.Errorf("library not found")
		}
		jobID, err := s.queueLibraryScanJob(lib, model.JobRuntimeDetails{
			Stage:      model.JobStageAccepted,
			Progress:   0,
			SourceType: job.SourceType,
			SourcePath: lib.Path,
			Message:    "Retrying failed library scan",
		}, options)
		return jobID, lib.ID, err
	case model.JobTypeUpload:
		if s.onScanRequest == nil {
			return "", "", fmt.Errorf("scan worker not configured")
		}
		lib, err := s.getLibraryByID(job.LibraryID)
		if err != nil {
			return "", "", fmt.Errorf("library not found")
		}
		sourcePath := job.QuarantinePath
		if sourcePath == "" {
			sourcePath = job.SourcePath
		}
		plan, err := intake.PrepareManualImport(lib, sourcePath, s.uploadAllowedRoots())
		if err != nil {
			return "", "", err
		}
		jobID, err := s.queueUploadJob(plan, model.JobRuntimeDetails{
			Stage:      model.JobStageAccepted,
			Progress:   0,
			SourceType: model.JobSourceUpload,
			SourcePath: plan.SourcePath,
			TargetPath: plan.DestinationPath,
			Message:    "Retrying failed upload",
		}, options)
		return jobID, lib.ID, err
	case model.JobTypeManualImport:
		if s.onScanRequest == nil {
			return "", "", fmt.Errorf("scan worker not configured")
		}
		lib, err := s.getLibraryByID(job.LibraryID)
		if err != nil {
			return "", "", fmt.Errorf("library not found")
		}
		sourcePath := job.QuarantinePath
		if sourcePath == "" && job.TargetPath != "" && serverPathExists(job.TargetPath) {
			sourcePath = job.TargetPath
		}
		if sourcePath == "" {
			sourcePath = job.SourcePath
		}
		plan, err := intake.PrepareManualImport(lib, sourcePath, s.uploadAllowedRoots())
		if err != nil {
			return "", "", err
		}
		jobID, err := s.queueManualImportJob(plan, model.JobRuntimeDetails{
			Stage:      model.JobStageAccepted,
			Progress:   0,
			SourceType: model.JobSourceManualImport,
			SourcePath: plan.SourcePath,
			TargetPath: plan.DestinationPath,
			Message:    "Retrying failed manual import",
		}, options)
		return jobID, lib.ID, err
	case model.JobTypeMetadataRefresh:
		if s.metadata == nil {
			return "", "", fmt.Errorf("metadata service not configured")
		}
		lib, err := s.getLibraryByID(job.LibraryID)
		if err != nil {
			return "", "", fmt.Errorf("library not found")
		}
		jobID, err := s.queueMetadataRefreshJob(lib, job.ResourceID, options)
		return jobID, job.ResourceID, err
	case model.JobTypeThumbnail:
		lib, err := s.getLibraryByID(job.LibraryID)
		if err != nil {
			return "", "", fmt.Errorf("library not found")
		}
		switch lib.Type {
		case model.LibraryTypeBook:
			record, err := s.loadBookProcessingRecord(job.ResourceID)
			if err != nil {
				return "", "", fmt.Errorf("book not found")
			}
			jobID, err := s.queueBookThumbnailJob(lib, record, job.SourceType, options)
			return jobID, record.ID, err
		case model.LibraryTypePaper:
			record, err := s.loadPaperProcessingRecord(job.ResourceID)
			if err != nil {
				return "", "", fmt.Errorf("paper not found")
			}
			jobID, err := s.queuePaperThumbnailJob(lib, record, job.SourceType, options)
			return jobID, record.ID, err
		case model.LibraryTypeManga:
			record, err := s.loadMangaProcessingRecord(job.ResourceID)
			if err != nil {
				return "", "", fmt.Errorf("manga series not found")
			}
			jobID, err := s.queueMangaThumbnailJob(lib, record, job.SourceType, options)
			return jobID, record.ID, err
		default:
			return "", "", fmt.Errorf("thumbnail retry is not supported for %s libraries", lib.Type)
		}
	case model.JobTypeTextExtract:
		lib, err := s.getLibraryByID(job.LibraryID)
		if err != nil {
			return "", "", fmt.Errorf("library not found")
		}
		if lib.Type != model.LibraryTypeBook {
			return "", "", fmt.Errorf("text extraction retry is only supported for book libraries")
		}
		record, err := s.loadBookProcessingRecord(job.ResourceID)
		if err != nil {
			return "", "", fmt.Errorf("book not found")
		}
		jobID, err := s.queueBookTextExtractJob(lib, record, job.SourceType, options)
		return jobID, record.ID, err
	default:
		return "", "", fmt.Errorf("retry is not supported for %s jobs", job.Type)
	}
}

func (s *Server) detectFingerprintConflict(lib model.Library, sourcePath string, isDirectory bool) (string, error) {
	if isDirectory {
		if lib.Type != model.LibraryTypeManga {
			return "", nil
		}

		fingerprint, err := storage.DirectoryFingerprint(sourcePath)
		if err != nil {
			return "", fmt.Errorf("hash source directory for fingerprint: %w", err)
		}

		var seriesTitle, existingSourcePath string
		err = s.db.QueryRow(
			`SELECT title, COALESCE(source_path, '')
			 FROM manga_series
			 WHERE library_id = ? AND COALESCE(file_hash, '') = ? AND COALESCE(file_size, 0) = ? AND COALESCE(source_path, '') != ?
			 LIMIT 1`,
			lib.ID,
			fingerprint.Hash,
			fingerprint.TotalSize,
			sourcePath,
		).Scan(&seriesTitle, &existingSourcePath)
		if err == nil {
			return fmt.Sprintf("content fingerprint already exists as manga series %q (%s)", seriesTitle, existingSourcePath), nil
		}
		if err != nil && err != sql.ErrNoRows {
			return "", err
		}
		return "", nil
	}

	info, err := os.Stat(sourcePath)
	if err != nil {
		return "", fmt.Errorf("stat source for fingerprint: %w", err)
	}
	hash, err := storage.FileHash(sourcePath)
	if err != nil {
		return "", fmt.Errorf("hash source for fingerprint: %w", err)
	}

	switch lib.Type {
	case model.LibraryTypeBook:
		var id, title, filePath string
		err := s.db.QueryRow(
			`SELECT id, title, file_path
			 FROM books
			 WHERE library_id = ? AND COALESCE(file_hash, '') = ? AND COALESCE(file_size, 0) = ? AND file_path != ?
			 LIMIT 1`,
			lib.ID,
			hash,
			info.Size(),
			sourcePath,
		).Scan(&id, &title, &filePath)
		if err == nil {
			return fmt.Sprintf("content fingerprint already exists as book %q (%s)", title, filePath), nil
		}
		if err != nil && err != sql.ErrNoRows {
			return "", err
		}
	case model.LibraryTypePaper:
		var id, title, filePath string
		err := s.db.QueryRow(
			`SELECT id, title, file_path
			 FROM papers
			 WHERE library_id = ? AND COALESCE(file_hash, '') = ? AND COALESCE(file_size, 0) = ? AND file_path != ?
			 LIMIT 1`,
			lib.ID,
			hash,
			info.Size(),
			sourcePath,
		).Scan(&id, &title, &filePath)
		if err == nil {
			return fmt.Sprintf("content fingerprint already exists as paper %q (%s)", title, filePath), nil
		}
		if err != nil && err != sql.ErrNoRows {
			return "", err
		}
	case model.LibraryTypeManga:
		var seriesTitle, chapterTitle, existingSourcePath string
		err := s.db.QueryRow(
			`SELECT s.title, c.title, c.source_path
			 FROM manga_chapters c
			 JOIN manga_series s ON s.id = c.series_id
			 WHERE s.library_id = ? AND c.source_type = 'zip' AND COALESCE(c.file_hash, '') = ? AND COALESCE(c.file_size, 0) = ? AND c.source_path != ?
			 LIMIT 1`,
			lib.ID,
			hash,
			info.Size(),
			sourcePath,
		).Scan(&seriesTitle, &chapterTitle, &existingSourcePath)
		if err == nil {
			return fmt.Sprintf("content fingerprint already exists as manga chapter %q in %q (%s)", chapterTitle, seriesTitle, existingSourcePath), nil
		}
		if err != nil && err != sql.ErrNoRows {
			return "", err
		}
	}

	return "", nil
}

func (s *Server) quarantineUploadPlan(jobID string, plan intake.ManualImportPlan) (string, error) {
	var quarantineSource string
	if s.isManagedUploadPath(plan.SourcePath) && serverPathExists(plan.SourcePath) {
		quarantineSource = plan.SourcePath
	}

	if plan.DestinationPath != "" && serverPathExists(plan.DestinationPath) {
		if quarantineSource != "" {
			if err := os.RemoveAll(plan.DestinationPath); err != nil {
				return "", err
			}
		} else {
			quarantineSource = plan.DestinationPath
		}
	}

	if quarantineSource == "" {
		return "", nil
	}

	quarantinePath, err := s.movePathToQuarantine(plan.Library.ID, jobID, quarantineSource)
	if err != nil {
		return "", err
	}
	_ = s.cleanupManagedUploadPath(plan.SourcePath)
	return quarantinePath, nil
}

func (s *Server) currentQuarantinePath(path string) string {
	if storage.IsWithinRoot(path, s.quarantineRoot()) && serverPathExists(path) {
		return path
	}
	return ""
}

func (s *Server) quarantineManualImportPlan(jobID string, plan intake.ManualImportPlan) (string, error) {
	quarantineSource := s.currentQuarantinePath(plan.SourcePath)

	if !plan.Noop && plan.DestinationPath != "" && serverPathExists(plan.DestinationPath) {
		if quarantineSource != "" {
			if err := os.RemoveAll(plan.DestinationPath); err != nil {
				return "", err
			}
		} else {
			quarantineSource = plan.DestinationPath
		}
	}

	if quarantineSource == "" {
		return "", nil
	}

	return s.movePathToQuarantine(plan.Library.ID, jobID, quarantineSource)
}

func (s *Server) movePathToQuarantine(libraryID, jobID, sourcePath string) (string, error) {
	info, err := os.Stat(sourcePath)
	if err != nil {
		return "", err
	}

	targetDir := filepath.Join(s.quarantineRoot(), libraryID, jobID)
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return "", fmt.Errorf("create quarantine directory: %w", err)
	}

	targetPath := filepath.Join(targetDir, filepath.Base(sourcePath))
	if err := relocatePath(sourcePath, targetPath, info.IsDir()); err != nil {
		return "", err
	}
	return targetPath, nil
}

func (s *Server) cleanupManagedUploadPath(path string) error {
	switch {
	case path == "":
		return nil
	case storage.IsWithinRoot(path, s.uploadStagingRoot()):
		return cleanupPathUnderRoot(path, s.uploadStagingRoot())
	case storage.IsWithinRoot(path, s.quarantineRoot()):
		return cleanupPathUnderRoot(path, s.quarantineRoot())
	default:
		return nil
	}
}

func (s *Server) isManagedUploadPath(path string) bool {
	return storage.IsWithinRoot(path, s.uploadStagingRoot()) || storage.IsWithinRoot(path, s.quarantineRoot())
}

func cleanupPathUnderRoot(path string, root string) error {
	if err := os.RemoveAll(path); err != nil && !os.IsNotExist(err) {
		return err
	}

	parent := filepath.Dir(path)
	for parent != root && parent != "." && parent != string(filepath.Separator) {
		if err := os.Remove(parent); err != nil {
			if os.IsNotExist(err) {
				return nil
			}
			break
		}
		parent = filepath.Dir(parent)
	}
	return nil
}

func serverPathExists(path string) bool {
	if path == "" {
		return false
	}
	_, err := os.Stat(path)
	return err == nil
}

func relocatePath(sourcePath, destinationPath string, isDirectory bool) error {
	if err := os.MkdirAll(filepath.Dir(destinationPath), 0o755); err != nil {
		return fmt.Errorf("create destination parent: %w", err)
	}
	if err := os.Rename(sourcePath, destinationPath); err == nil {
		return nil
	}

	if err := copyExistingPath(sourcePath, destinationPath, isDirectory); err != nil {
		return err
	}
	if err := os.RemoveAll(sourcePath); err != nil {
		return fmt.Errorf("remove source after relocate fallback: %w", err)
	}
	return nil
}

func copyExistingPath(sourcePath, destinationPath string, isDirectory bool) error {
	if isDirectory {
		return filepath.Walk(sourcePath, func(path string, info os.FileInfo, err error) error {
			if err != nil {
				return err
			}
			relativePath, err := filepath.Rel(sourcePath, path)
			if err != nil {
				return err
			}
			targetPath := filepath.Join(destinationPath, relativePath)
			if info.IsDir() {
				return os.MkdirAll(targetPath, info.Mode().Perm())
			}
			return copyExistingFile(path, targetPath, info.Mode().Perm())
		})
	}
	info, err := os.Stat(sourcePath)
	if err != nil {
		return err
	}
	return copyExistingFile(sourcePath, destinationPath, info.Mode().Perm())
}

func copyExistingFile(sourcePath, destinationPath string, perm os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(destinationPath), 0o755); err != nil {
		return fmt.Errorf("create destination parent: %w", err)
	}
	source, err := os.Open(sourcePath)
	if err != nil {
		return fmt.Errorf("open source: %w", err)
	}
	defer source.Close()

	target, err := os.OpenFile(destinationPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, perm)
	if err != nil {
		return fmt.Errorf("create destination: %w", err)
	}
	defer target.Close()

	if _, err := io.Copy(target, source); err != nil {
		return fmt.Errorf("copy file: %w", err)
	}
	return nil
}
