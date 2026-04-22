package server

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"fmt"
	"html"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

var (
	processingStripTagsPattern  = regexp.MustCompile(`(?is)<[^>]+>`)
	processingWhitespacePattern = regexp.MustCompile(`\s+`)
	processingBlockTagPattern   = regexp.MustCompile(`(?i)<\s*/?\s*(p|div|section|article|li|blockquote|tr|h[1-6]|br)\b[^>]*>`)
	processingScriptPattern     = regexp.MustCompile(`(?is)<script[^>]*>.*?</script>`)
	processingStylePattern      = regexp.MustCompile(`(?is)<style[^>]*>.*?</style>`)
)

type bookProcessingRecord struct {
	ID        string
	LibraryID string
	Title     string
	Author    string
	Format    string
	FilePath  string
	CoverPath string
}

type paperProcessingRecord struct {
	ID        string
	LibraryID string
	Title     string
	Venue     string
	FilePath  string
	CoverPath string
}

type mangaProcessingRecord struct {
	ID         string
	LibraryID  string
	Title      string
	CoverPath  string
	SourceType string
	SourcePath string
}

func processingBucket(libraryType model.LibraryType) string {
	switch libraryType {
	case model.LibraryTypeBook:
		return "books"
	case model.LibraryTypePaper:
		return "papers"
	case model.LibraryTypeManga:
		return "manga"
	default:
		return "content"
	}
}

func textExtractSupported(format string) bool {
	switch strings.ToLower(format) {
	case "txt", "epub":
		return true
	default:
		return false
	}
}

func (s *Server) thumbnailRootPath() string {
	if s.thumbnailRoot != "" {
		return s.thumbnailRoot
	}
	return storage.ThumbnailRoot(s.runtimeRoot)
}

func (s *Server) derivedTextRoot() string {
	return storage.DerivedTextRoot(s.runtimeRoot)
}

func (s *Server) thumbnailPath(libraryType model.LibraryType, resourceID, ext string) string {
	if ext == "" {
		ext = ".svg"
	}
	return filepath.Join(s.thumbnailRootPath(), processingBucket(libraryType), resourceID+ext)
}

func (s *Server) textExtractPath(libraryType model.LibraryType, resourceID string) string {
	return filepath.Join(s.derivedTextRoot(), processingBucket(libraryType), resourceID+".txt")
}

func (s *Server) queuePendingProcessingForLibrary(lib model.Library) error {
	switch lib.Type {
	case model.LibraryTypeBook:
		return s.queuePendingBookProcessing(lib)
	case model.LibraryTypePaper:
		return s.queuePendingPaperProcessing(lib)
	case model.LibraryTypeManga:
		return s.queuePendingMangaProcessing(lib)
	default:
		return nil
	}
}

func (s *Server) queuePendingBookProcessing(lib model.Library) error {
	rows, err := s.db.Query(
		`SELECT id, title, COALESCE(author, ''), format, file_path, COALESCE(cover_path, '')
		 FROM books
		 WHERE library_id = ?`,
		lib.ID,
	)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var record bookProcessingRecord
		if err := rows.Scan(&record.ID, &record.Title, &record.Author, &record.Format, &record.FilePath, &record.CoverPath); err != nil {
			return err
		}

		if !serverPathExists(record.FilePath) {
			continue
		}

		targetCoverPath := s.thumbnailPath(lib.Type, record.ID, ".svg")
		if s.thumbnailNeedsRefresh(record.CoverPath, targetCoverPath, record.FilePath, false) {
			active, err := s.hasActiveJob(model.JobTypeThumbnail, record.ID)
			if err != nil {
				return err
			}
			if !active {
				if _, err := s.queueBookThumbnailJob(lib, record, model.JobSourceProcessingSweep, model.JobQueueOptions{Retryable: true}); err != nil {
					return err
				}
			}
		}

		if textExtractSupported(record.Format) {
			targetTextPath := s.textExtractPath(lib.Type, record.ID)
			if derivedAssetNeedsRefresh(record.FilePath, targetTextPath) {
				active, err := s.hasActiveJob(model.JobTypeTextExtract, record.ID)
				if err != nil {
					return err
				}
				if !active {
					if _, err := s.queueBookTextExtractJob(lib, record, model.JobSourceProcessingSweep, model.JobQueueOptions{Retryable: true}); err != nil {
						return err
					}
				}
			}
		}
	}

	return rows.Err()
}

func (s *Server) queuePendingPaperProcessing(lib model.Library) error {
	rows, err := s.db.Query(
		`SELECT id, title, COALESCE(venue, ''), file_path, COALESCE(cover_path, '')
		 FROM papers
		 WHERE library_id = ?`,
		lib.ID,
	)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var record paperProcessingRecord
		if err := rows.Scan(&record.ID, &record.Title, &record.Venue, &record.FilePath, &record.CoverPath); err != nil {
			return err
		}

		if !serverPathExists(record.FilePath) {
			continue
		}

		targetCoverPath := s.thumbnailPath(lib.Type, record.ID, ".svg")
		if !s.thumbnailNeedsRefresh(record.CoverPath, targetCoverPath, record.FilePath, false) {
			continue
		}

		active, err := s.hasActiveJob(model.JobTypeThumbnail, record.ID)
		if err != nil {
			return err
		}
		if active {
			continue
		}

		if _, err := s.queuePaperThumbnailJob(lib, record, model.JobSourceProcessingSweep, model.JobQueueOptions{Retryable: true}); err != nil {
			return err
		}
	}

	return rows.Err()
}

func (s *Server) queuePendingMangaProcessing(lib model.Library) error {
	rows, err := s.db.Query(
		`SELECT
			s.id,
			s.title,
			COALESCE(s.cover_path, ''),
			COALESCE((
				SELECT source_type
				FROM manga_chapters c
				WHERE c.series_id = s.id
				ORDER BY c.sort_order ASC
				LIMIT 1
			), ''),
			COALESCE((
				SELECT source_path
				FROM manga_chapters c
				WHERE c.series_id = s.id
				ORDER BY c.sort_order ASC
				LIMIT 1
			), '')
		 FROM manga_series s
		 WHERE s.library_id = ?`,
		lib.ID,
	)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var record mangaProcessingRecord
		if err := rows.Scan(&record.ID, &record.Title, &record.CoverPath, &record.SourceType, &record.SourcePath); err != nil {
			return err
		}
		if record.SourcePath == "" || !serverPathExists(record.SourcePath) {
			continue
		}

		targetCoverPath := s.thumbnailPath(lib.Type, record.ID, filepath.Ext(record.CoverPath))
		requireManagedCover := record.SourceType == "zip"
		if !s.thumbnailNeedsRefresh(record.CoverPath, targetCoverPath, record.SourcePath, requireManagedCover) {
			continue
		}

		active, err := s.hasActiveJob(model.JobTypeThumbnail, record.ID)
		if err != nil {
			return err
		}
		if active {
			continue
		}

		if _, err := s.queueMangaThumbnailJob(lib, record, model.JobSourceProcessingSweep, model.JobQueueOptions{Retryable: true}); err != nil {
			return err
		}
	}

	return rows.Err()
}

func (s *Server) hasActiveJob(jobType model.JobType, resourceID string) (bool, error) {
	var count int
	err := s.db.QueryRow(
		`SELECT COUNT(*)
		 FROM jobs
		 WHERE type = ? AND resource_id = ? AND status IN (?, ?)`,
		jobType,
		resourceID,
		model.JobStatusQueued,
		model.JobStatusRunning,
	).Scan(&count)
	return count > 0, err
}

func (s *Server) thumbnailNeedsRefresh(currentPath, targetPath, sourcePath string, requireManaged bool) bool {
	if currentPath == "" {
		return true
	}
	if currentPath == targetPath {
		return derivedAssetNeedsRefresh(sourcePath, targetPath)
	}
	if !serverPathExists(currentPath) {
		return true
	}
	if requireManaged && !storage.IsWithinRoot(currentPath, s.thumbnailRootPath()) {
		return true
	}
	return false
}

func derivedAssetNeedsRefresh(sourcePath, targetPath string) bool {
	if !serverPathExists(sourcePath) || targetPath == "" {
		return false
	}

	sourceInfo, err := os.Stat(sourcePath)
	if err != nil {
		return false
	}
	targetInfo, err := os.Stat(targetPath)
	if err != nil {
		return os.IsNotExist(err)
	}
	return sourceInfo.ModTime().After(targetInfo.ModTime())
}

func (s *Server) queueBookThumbnailJob(lib model.Library, record bookProcessingRecord, sourceType model.JobSourceType, options model.JobQueueOptions) (string, error) {
	targetPath := s.thumbnailPath(lib.Type, record.ID, ".svg")
	return s.queueJob(model.JobTypeThumbnail, record.ID, lib.ID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: sourceType,
		SourcePath: record.FilePath,
		TargetPath: targetPath,
		Message:    "Queued thumbnail generation",
	}, options, func(jobID string) {
		s.runThumbnailJob(jobID, lib, record.ID, record.FilePath, targetPath, buildPosterThumbnail(string(lib.Type), record.Title, record.Author))
	})
}

func (s *Server) queuePaperThumbnailJob(lib model.Library, record paperProcessingRecord, sourceType model.JobSourceType, options model.JobQueueOptions) (string, error) {
	targetPath := s.thumbnailPath(lib.Type, record.ID, ".svg")
	return s.queueJob(model.JobTypeThumbnail, record.ID, lib.ID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: sourceType,
		SourcePath: record.FilePath,
		TargetPath: targetPath,
		Message:    "Queued thumbnail generation",
	}, options, func(jobID string) {
		s.runThumbnailJob(jobID, lib, record.ID, record.FilePath, targetPath, buildPosterThumbnail(string(lib.Type), record.Title, record.Venue))
	})
}

func (s *Server) queueMangaThumbnailJob(lib model.Library, record mangaProcessingRecord, sourceType model.JobSourceType, options model.JobQueueOptions) (string, error) {
	targetPath := s.thumbnailPath(lib.Type, record.ID, ".svg")
	return s.queueJob(model.JobTypeThumbnail, record.ID, lib.ID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: sourceType,
		SourcePath: record.SourcePath,
		TargetPath: targetPath,
		Message:    "Queued thumbnail generation",
	}, options, func(jobID string) {
		s.runMangaThumbnailJob(jobID, lib, record)
	})
}

func (s *Server) queueBookTextExtractJob(lib model.Library, record bookProcessingRecord, sourceType model.JobSourceType, options model.JobQueueOptions) (string, error) {
	targetPath := s.textExtractPath(lib.Type, record.ID)
	return s.queueJob(model.JobTypeTextExtract, record.ID, lib.ID, model.JobRuntimeDetails{
		Stage:      model.JobStageAccepted,
		Progress:   0,
		SourceType: sourceType,
		SourcePath: record.FilePath,
		TargetPath: targetPath,
		Message:    "Queued text extraction",
	}, options, func(jobID string) {
		s.runBookTextExtractJob(jobID, lib, record, targetPath)
	})
}

func (s *Server) runThumbnailJob(jobID string, lib model.Library, resourceID, sourcePath, targetPath string, content []byte) {
	s.runJob(
		jobID,
		model.JobRuntimeDetails{
			Stage:      model.JobStageGeneratingThumbnail,
			Progress:   0.5,
			SourcePath: sourcePath,
			TargetPath: targetPath,
			Message:    "Generating derived thumbnail",
		},
		model.JobRuntimeDetails{
			Stage:      model.JobStagePublished,
			Progress:   1,
			SourcePath: sourcePath,
			TargetPath: targetPath,
			Message:    "Derived thumbnail generated",
		},
		"thumbnail_generation_failed",
		func() error {
			if err := writeDerivedFile(targetPath, content); err != nil {
				return err
			}

			switch lib.Type {
			case model.LibraryTypeBook:
				_, err := s.db.Exec("UPDATE books SET cover_path = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", targetPath, resourceID)
				return err
			case model.LibraryTypePaper:
				_, err := s.db.Exec("UPDATE papers SET cover_path = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", targetPath, resourceID)
				return err
			default:
				return nil
			}
		},
	)
}

func (s *Server) runMangaThumbnailJob(jobID string, lib model.Library, record mangaProcessingRecord) {
	running := model.JobRuntimeDetails{
		Stage:      model.JobStageGeneratingThumbnail,
		Progress:   0.4,
		SourcePath: record.SourcePath,
		Message:    "Generating derived thumbnail",
	}
	if err := s.setJobState(jobID, model.JobStatusRunning, running); err != nil && s.log != nil {
		s.log.Error("failed to update manga thumbnail job state", "job_id", jobID, "error", err)
	}

	targetPath, err := s.materializeMangaThumbnail(record)
	if err != nil {
		failed := running
		failed.Stage = model.JobStageFailed
		failed.Message = err.Error()
		failed.ErrorCode = "thumbnail_generation_failed"
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, failed); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed manga thumbnail job", "job_id", jobID, "error", updateErr)
		}
		return
	}

	if _, err := s.db.Exec("UPDATE manga_series SET cover_path = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", targetPath, record.ID); err != nil {
		failed := running
		failed.Stage = model.JobStageFailed
		failed.TargetPath = targetPath
		failed.Message = err.Error()
		failed.ErrorCode = "thumbnail_generation_failed"
		if updateErr := s.setJobState(jobID, model.JobStatusFailed, failed); updateErr != nil && s.log != nil {
			s.log.Error("failed to persist failed manga thumbnail update", "job_id", jobID, "error", updateErr)
		}
		return
	}

	if err := s.setJobState(jobID, model.JobStatusSucceeded, model.JobRuntimeDetails{
		Stage:      model.JobStagePublished,
		Progress:   1,
		SourcePath: record.SourcePath,
		TargetPath: targetPath,
		Message:    "Derived thumbnail generated",
	}); err != nil && s.log != nil {
		s.log.Error("failed to persist manga thumbnail success", "job_id", jobID, "error", err)
	}
}

func (s *Server) runBookTextExtractJob(jobID string, lib model.Library, record bookProcessingRecord, targetPath string) {
	s.runJob(
		jobID,
		model.JobRuntimeDetails{
			Stage:      model.JobStageExtractingText,
			Progress:   0.45,
			SourcePath: record.FilePath,
			TargetPath: targetPath,
			Message:    "Extracting text into derived asset",
		},
		model.JobRuntimeDetails{
			Stage:      model.JobStagePublished,
			Progress:   1,
			SourcePath: record.FilePath,
			TargetPath: targetPath,
			Message:    "Derived text extraction completed",
		},
		"text_extract_failed",
		func() error {
			text, err := extractBookText(record.Format, record.FilePath)
			if err != nil {
				return err
			}
			if strings.TrimSpace(text) == "" {
				return fmt.Errorf("no extractable text found")
			}
			return writeDerivedFile(targetPath, []byte(text))
		},
	)
}

func (s *Server) materializeMangaThumbnail(record mangaProcessingRecord) (string, error) {
	switch record.SourceType {
	case "directory":
		firstImage := firstDirectoryImage(record.SourcePath)
		if firstImage != "" {
			targetPath := s.thumbnailPath(model.LibraryTypeManga, record.ID, filepath.Ext(firstImage))
			_ = os.Remove(targetPath)
			if err := copyExistingPath(firstImage, targetPath, false); err == nil {
				return targetPath, nil
			}
		}
	case "zip":
		imageName, imageBytes, err := firstZipImage(record.SourcePath)
		if err == nil && len(imageBytes) > 0 {
			targetPath := s.thumbnailPath(model.LibraryTypeManga, record.ID, filepath.Ext(imageName))
			if err := writeDerivedFile(targetPath, imageBytes); err == nil {
				return targetPath, nil
			}
		}
	}

	targetPath := s.thumbnailPath(model.LibraryTypeManga, record.ID, ".svg")
	if err := writeDerivedFile(targetPath, buildPosterThumbnail("manga", record.Title, "")); err != nil {
		return "", err
	}
	return targetPath, nil
}

func (s *Server) loadBookProcessingRecord(id string) (bookProcessingRecord, error) {
	var record bookProcessingRecord
	err := s.db.QueryRow(
		`SELECT id, library_id, title, COALESCE(author, ''), format, file_path, COALESCE(cover_path, '')
		 FROM books
		 WHERE id = ?`,
		id,
	).Scan(&record.ID, &record.LibraryID, &record.Title, &record.Author, &record.Format, &record.FilePath, &record.CoverPath)
	return record, err
}

func (s *Server) loadPaperProcessingRecord(id string) (paperProcessingRecord, error) {
	var record paperProcessingRecord
	err := s.db.QueryRow(
		`SELECT id, library_id, title, COALESCE(venue, ''), file_path, COALESCE(cover_path, '')
		 FROM papers
		 WHERE id = ?`,
		id,
	).Scan(&record.ID, &record.LibraryID, &record.Title, &record.Venue, &record.FilePath, &record.CoverPath)
	return record, err
}

func (s *Server) loadMangaProcessingRecord(id string) (mangaProcessingRecord, error) {
	var record mangaProcessingRecord
	err := s.db.QueryRow(
		`SELECT
			s.id,
			s.library_id,
			s.title,
			COALESCE(s.cover_path, ''),
			COALESCE((
				SELECT source_type
				FROM manga_chapters c
				WHERE c.series_id = s.id
				ORDER BY c.sort_order ASC
				LIMIT 1
			), ''),
			COALESCE((
				SELECT source_path
				FROM manga_chapters c
				WHERE c.series_id = s.id
				ORDER BY c.sort_order ASC
				LIMIT 1
			), '')
		 FROM manga_series s
		 WHERE s.id = ?`,
		id,
	).Scan(&record.ID, &record.LibraryID, &record.Title, &record.CoverPath, &record.SourceType, &record.SourcePath)
	return record, err
}

func extractBookText(format, sourcePath string) (string, error) {
	switch strings.ToLower(format) {
	case "txt":
		data, err := os.ReadFile(sourcePath)
		if err != nil {
			return "", fmt.Errorf("read text source: %w", err)
		}
		return normalizeExtractedText(string(data)), nil
	case "epub":
		return extractEpubText(sourcePath)
	default:
		return "", fmt.Errorf("text extraction is not supported for %s", format)
	}
}

func extractEpubText(sourcePath string) (string, error) {
	reader, err := zip.OpenReader(sourcePath)
	if err != nil {
		return "", fmt.Errorf("open epub: %w", err)
	}
	defer reader.Close()

	candidates := make([]*zip.File, 0, len(reader.File))
	for _, file := range reader.File {
		if file.FileInfo().IsDir() {
			continue
		}
		name := strings.ToLower(file.Name)
		switch filepath.Ext(name) {
		case ".xhtml", ".html", ".htm", ".txt":
			if strings.Contains(name, "meta-inf/") || strings.HasSuffix(name, ".opf") || strings.HasSuffix(name, ".ncx") {
				continue
			}
			candidates = append(candidates, file)
		}
	}
	sort.Slice(candidates, func(i, j int) bool {
		return candidates[i].Name < candidates[j].Name
	})

	var sections []string
	for _, candidate := range candidates {
		rc, err := candidate.Open()
		if err != nil {
			continue
		}
		data, readErr := io.ReadAll(rc)
		_ = rc.Close()
		if readErr != nil {
			continue
		}
		text := strings.TrimSpace(stripMarkup(string(data)))
		if text == "" {
			continue
		}
		sections = append(sections, text)
	}

	if len(sections) == 0 {
		return "", fmt.Errorf("no extractable text found in epub")
	}

	return normalizeExtractedText(strings.Join(sections, "\n\n")), nil
}

func stripMarkup(value string) string {
	value = processingScriptPattern.ReplaceAllString(value, " ")
	value = processingStylePattern.ReplaceAllString(value, " ")
	value = processingBlockTagPattern.ReplaceAllString(value, "\n")
	value = processingStripTagsPattern.ReplaceAllString(value, " ")
	value = html.UnescapeString(value)
	return value
}

func normalizeExtractedText(value string) string {
	lines := strings.Split(value, "\n")
	out := make([]string, 0, len(lines))
	for _, line := range lines {
		line = processingWhitespacePattern.ReplaceAllString(line, " ")
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		out = append(out, line)
	}
	return strings.Join(out, "\n")
}

func buildPosterThumbnail(kind, title, subtitle string) []byte {
	lines := wrapPosterText(strings.TrimSpace(title), 18, 4)
	if len(lines) == 0 {
		lines = []string{"Untitled"}
	}
	subtitle = strings.TrimSpace(subtitle)
	if subtitle == "" {
		subtitle = strings.ToUpper(kind)
	}

	var text bytes.Buffer
	text.WriteString(`<?xml version="1.0" encoding="UTF-8"?>`)
	text.WriteString(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900" fill="none">`)
	text.WriteString(`<rect width="600" height="900" rx="36" fill="#10131A"/>`)
	text.WriteString(`<rect x="36" y="36" width="528" height="828" rx="28" fill="#171C26" stroke="#252C39" stroke-width="2"/>`)
	text.WriteString(`<text x="68" y="110" fill="#8FA2C8" font-family="'Helvetica Neue', Helvetica, Arial, sans-serif" font-size="26" font-weight="700" letter-spacing="0.16em">`)
	text.WriteString(html.EscapeString(strings.ToUpper(kind)))
	text.WriteString(`</text>`)
	text.WriteString(`<text x="68" y="220" fill="#F4F7FB" font-family="'Helvetica Neue', Helvetica, Arial, sans-serif" font-size="48" font-weight="700">`)
	for index, line := range lines {
		if index == 0 {
			text.WriteString(`<tspan x="68" dy="0">`)
		} else {
			text.WriteString(`<tspan x="68" dy="60">`)
		}
		text.WriteString(html.EscapeString(line))
		text.WriteString(`</tspan>`)
	}
	text.WriteString(`</text>`)
	text.WriteString(`<text x="68" y="760" fill="#C8D1E1" font-family="'Helvetica Neue', Helvetica, Arial, sans-serif" font-size="28" font-weight="500">`)
	text.WriteString(html.EscapeString(subtitle))
	text.WriteString(`</text>`)
	text.WriteString(`<rect x="68" y="795" width="196" height="8" rx="4" fill="#44516A"/>`)
	text.WriteString(`</svg>`)
	return text.Bytes()
}

func wrapPosterText(value string, runeLimit, maxLines int) []string {
	if strings.TrimSpace(value) == "" {
		return nil
	}

	words := strings.Fields(value)
	if len(words) == 0 {
		return []string{strings.TrimSpace(value)}
	}

	lines := make([]string, 0, maxLines)
	current := ""
	for _, word := range words {
		word = strings.TrimSpace(word)
		if word == "" {
			continue
		}
		candidate := word
		if current != "" {
			candidate = current + " " + word
		}
		if utf8.RuneCountInString(candidate) <= runeLimit {
			current = candidate
			continue
		}
		if current != "" {
			lines = append(lines, current)
		} else {
			lines = append(lines, truncatePosterWord(word, runeLimit))
		}
		if len(lines) == maxLines {
			lines[maxLines-1] = truncatePosterWord(lines[maxLines-1], runeLimit)
			return lines
		}
		current = word
	}

	if current != "" && len(lines) < maxLines {
		lines = append(lines, current)
	}
	if len(lines) > maxLines {
		lines = lines[:maxLines]
	}
	if len(lines) == maxLines {
		lines[maxLines-1] = truncatePosterWord(lines[maxLines-1], runeLimit)
	}
	return lines
}

func truncatePosterWord(value string, limit int) string {
	if utf8.RuneCountInString(value) <= limit {
		return value
	}
	runes := []rune(value)
	if limit <= 1 {
		return string(runes[:limit])
	}
	if limit <= 3 {
		return string(runes[:limit])
	}
	return string(runes[:limit-3]) + "..."
}

func writeDerivedFile(targetPath string, content []byte) error {
	if err := os.MkdirAll(filepath.Dir(targetPath), 0o755); err != nil {
		return fmt.Errorf("create derived asset directory: %w", err)
	}

	tempFile, err := os.CreateTemp(filepath.Dir(targetPath), ".reader-derived-*")
	if err != nil {
		return fmt.Errorf("create derived temp file: %w", err)
	}
	tempPath := tempFile.Name()
	defer os.Remove(tempPath)

	if _, err := tempFile.Write(content); err != nil {
		_ = tempFile.Close()
		return fmt.Errorf("write derived temp file: %w", err)
	}
	if err := tempFile.Close(); err != nil {
		return fmt.Errorf("close derived temp file: %w", err)
	}

	if err := os.Rename(tempPath, targetPath); err != nil {
		return fmt.Errorf("promote derived temp file: %w", err)
	}
	return nil
}

func firstDirectoryImage(dir string) string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}

	imageNames := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		switch strings.ToLower(filepath.Ext(entry.Name())) {
		case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp":
			imageNames = append(imageNames, entry.Name())
		}
	}
	sort.Strings(imageNames)
	if len(imageNames) == 0 {
		return ""
	}
	return filepath.Join(dir, imageNames[0])
}

func firstZipImage(zipPath string) (string, []byte, error) {
	reader, err := zip.OpenReader(zipPath)
	if err != nil {
		return "", nil, fmt.Errorf("open zip source: %w", err)
	}
	defer reader.Close()

	imageNames := make([]string, 0, len(reader.File))
	for _, file := range reader.File {
		switch strings.ToLower(filepath.Ext(file.Name)) {
		case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp":
			imageNames = append(imageNames, file.Name)
		}
	}
	sort.Strings(imageNames)
	if len(imageNames) == 0 {
		return "", nil, fmt.Errorf("no image entries found")
	}

	targetName := imageNames[0]
	for _, file := range reader.File {
		if file.Name != targetName {
			continue
		}
		rc, err := file.Open()
		if err != nil {
			return "", nil, fmt.Errorf("open zip image: %w", err)
		}
		defer rc.Close()
		data, err := io.ReadAll(rc)
		if err != nil {
			return "", nil, fmt.Errorf("read zip image: %w", err)
		}
		return targetName, data, nil
	}

	return "", nil, sql.ErrNoRows
}
