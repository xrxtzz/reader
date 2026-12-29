package scanner

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"encoding/xml"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/metadata"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/search"
	"github.com/xrxtzz/reader/internal/storage"
)

var (
	bookExtensions  = map[string]string{".epub": "epub", ".pdf": "pdf", ".mobi": "mobi", ".txt": "txt"}
	imageExtensions = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".webp": true, ".gif": true, ".bmp": true}
	numberRegex     = regexp.MustCompile(`(\d+(?:\.\d+)?)`)
	doiRegex        = regexp.MustCompile(`10\.\d{4,}/[^\s"<>]+`)
	isbnRegex       = regexp.MustCompile(`(?:ISBN[-: ]?(?:13|10)?[-: ]?)?(97[89][-\s]?\d[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d)`)
)

type metadataFetcher interface {
	FetchBookMetadataWithOptions(ctx context.Context, isbn, title string, options metadata.FetchOptions) (*metadata.BookMetadata, error)
	FetchMangaMetadataWithOptions(ctx context.Context, title, bangumiID, mangadexID string, options metadata.FetchOptions) (*metadata.MangaMetadata, error)
	FetchPaperMetadataWithOptions(ctx context.Context, doi, title string, options metadata.FetchOptions) (*metadata.PaperMetadata, error)
}

type Scanner struct {
	db            *sql.DB
	log           *slog.Logger
	search        *search.Index
	metaSvc       metadataFetcher
	autoFetchMeta bool
	thumbnailRoot string
}

func New(db *sql.DB, logger *slog.Logger, searchIdx *search.Index) *Scanner {
	return &Scanner{db: db, log: logger, search: searchIdx}
}

func (s *Scanner) SetMetadataService(svc metadataFetcher, autoFetch bool) {
	s.metaSvc = svc
	s.autoFetchMeta = autoFetch
}

func (s *Scanner) SetThumbnailRoot(root string) {
	s.thumbnailRoot = root
}

func (s *Scanner) ScanLibrary(lib model.Library) error {
	s.log.Info("starting scan", "library", lib.Name, "type", lib.Type, "path", lib.Path)
	start := time.Now()

	var err error
	switch lib.Type {
	case model.LibraryTypeBook:
		err = s.scanBooks(lib)
	case model.LibraryTypeManga:
		err = s.scanManga(lib)
	case model.LibraryTypePaper:
		err = s.scanPapers(lib)
	default:
		err = fmt.Errorf("unknown library type: %s", lib.Type)
	}

	if err != nil {
		s.log.Error("scan failed", "library", lib.Name, "error", err)
		return err
	}

	s.log.Info("scan completed", "library", lib.Name, "duration", time.Since(start))
	return nil
}

func (s *Scanner) libraryScanRoots(lib model.Library) ([]string, error) {
	sources := lib.Sources
	if len(sources) == 0 {
		rows, err := s.db.Query(
			`SELECT id, library_id, path, mode, writable, import_policy, watch_enabled, is_primary, created_at, updated_at
			 FROM library_sources
			 WHERE library_id = ?
			 ORDER BY is_primary DESC, created_at ASC`,
			lib.ID,
		)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var source model.LibrarySource
				if scanErr := rows.Scan(
					&source.ID,
					&source.LibraryID,
					&source.Path,
					&source.Mode,
					&source.Writable,
					&source.ImportPolicy,
					&source.WatchEnabled,
					&source.IsPrimary,
					&source.CreatedAt,
					&source.UpdatedAt,
				); scanErr != nil {
					return nil, scanErr
				}
				sources = append(sources, source)
			}
			if err := rows.Err(); err != nil {
				return nil, err
			}
		}
	}

	roots := make([]string, 0, len(sources)+1)
	seen := make(map[string]struct{})
	for _, source := range sources {
		if strings.TrimSpace(source.Path) == "" {
			continue
		}
		root := filepath.Clean(source.Path)
		if _, ok := seen[root]; ok {
			continue
		}
		seen[root] = struct{}{}
		roots = append(roots, root)
	}
	if len(roots) == 0 && strings.TrimSpace(lib.Path) != "" {
		roots = append(roots, filepath.Clean(lib.Path))
	}
	if len(roots) == 0 {
		return nil, fmt.Errorf("library has no source paths")
	}

	for _, root := range roots {
		info, err := os.Stat(root)
		if err != nil {
			return nil, fmt.Errorf("library source %s is not accessible: %w", root, err)
		}
		if !info.IsDir() {
			return nil, fmt.Errorf("library source %s is not a directory", root)
		}
	}
	return roots, nil
}

func (s *Scanner) scanBooks(lib model.Library) error {
	roots, err := s.libraryScanRoots(lib)
	if err != nil {
		return err
	}

	var count int
	seenPaths := make(map[string]struct{})
	for _, root := range roots {
		err := filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
			if err != nil {
				return nil // skip inaccessible files
			}
			if d.IsDir() {
				if path != root && shouldSkipScannedDir(d.Name()) {
					return filepath.SkipDir
				}
				return nil
			}

			ext := strings.ToLower(filepath.Ext(path))
			format, ok := bookExtensions[ext]
			if !ok {
				return nil
			}

			info, err := d.Info()
			if err != nil {
				return nil
			}
			seenPaths[path] = struct{}{}

			hash, err := storage.FileHash(path)
			if err != nil {
				s.log.Warn("hash failed", "path", path, "error", err)
				hash = ""
			}

			var existingID string
			var existingSize int64
			var existingHash string
			err = s.db.QueryRow(
				"SELECT id, COALESCE(file_size, 0), COALESCE(file_hash, '') FROM books WHERE file_path = ?",
				path,
			).Scan(&existingID, &existingSize, &existingHash)
			if err == nil {
				if existingSize != info.Size() || existingHash != hash {
					_, err = s.db.Exec(
						"UPDATE books SET file_size = ?, file_hash = ?, updated_at = ? WHERE id = ?",
						info.Size(), hash, db.Now(), existingID,
					)
				}
				return nil
			}
			if err != nil && err != sql.ErrNoRows {
				return nil
			}

			if hash != "" {
				matchedID, matchedPath, err := s.findBookByFingerprint(lib.ID, path, info.Size(), hash)
				if err == nil && matchedID != "" {
					if pathExists(matchedPath) {
						s.log.Info("skipping duplicate book fingerprint", "library", lib.Name, "path", path, "existing_path", matchedPath)
						return nil
					}

					_, err = s.db.Exec(
						"UPDATE books SET file_path = ?, format = ?, file_size = ?, file_hash = ?, updated_at = ? WHERE id = ?",
						path, format, info.Size(), hash, db.Now(), matchedID,
					)
					return nil
				}
			}

			title := strings.TrimSuffix(filepath.Base(path), ext)

			var isbn, author string
			if format == "epub" {
				epubTitle, extractedISBN, extractedAuthor := extractEpubMetadata(path)
				if epubTitle != "" {
					title = epubTitle
				}
				isbn = extractedISBN
				author = extractedAuthor
				if isbn != "" {
					s.log.Info("extracted ISBN from EPUB", "path", path, "isbn", isbn)
				}
			}

			now := db.Now()
			book := model.Book{
				ID:        uuid.New().String(),
				LibraryID: lib.ID,
				Title:     title,
				Author:    author,
				ISBN:      isbn,
				Format:    format,
				FilePath:  path,
				FileSize:  info.Size(),
				FileHash:  hash,
				AddedAt:   db.NowTime(),
				UpdatedAt: db.NowTime(),
			}

			_, err = s.db.Exec(
				`INSERT INTO books (id, library_id, title, author, isbn, format, file_path, file_size, file_hash, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				book.ID, book.LibraryID, book.Title, book.Author, book.ISBN, book.Format, book.FilePath, book.FileSize, book.FileHash, now, now,
			)
			if err != nil {
				s.log.Warn("insert book failed", "path", path, "error", err)
				return nil
			}

			if s.search != nil {
				s.search.IndexDoc(search.SearchDoc{
					ID:     book.ID,
					Type:   search.DocTypeBook,
					Title:  book.Title,
					Author: book.Author,
					ISBN:   book.ISBN,
				})
			}

			if s.autoFetchMeta && lib.MetadataAutoFetch && s.metaSvc != nil && (isbn != "" || title != "") {
				go s.fetchBookMetadataAsync(lib, book.ID, isbn, title)
			}

			count++
			return nil
		})
		if err != nil {
			return err
		}
	}

	if cleanupErr := s.cleanupMissingBooks(lib.ID, seenPaths); cleanupErr != nil && err == nil {
		err = cleanupErr
	}
	s.log.Info("book scan done", "new_books", count)
	return err
}

func (s *Scanner) fetchBookMetadataAsync(lib model.Library, bookID, isbn, title string) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	meta, err := s.metaSvc.FetchBookMetadataWithOptions(ctx, isbn, title, metadata.FetchOptions{
		Providers:      lib.MetadataProviderOrder,
		ImageProviders: lib.ImageProviderOrder,
	})
	if err != nil || meta == nil {
		return
	}
	s.log.Info("auto-fetched book metadata", "book", bookID, "source", meta.Source, "title", meta.Title)

	var currentCoverPath sql.NullString
	_ = s.db.QueryRow("SELECT COALESCE(cover_path, '') FROM books WHERE id = ?", bookID).Scan(&currentCoverPath)
	coverPath := ""
	if lib.MetadataApplyPolicy == model.MetadataApplyOverwriteUnlocked || strings.TrimSpace(currentCoverPath.String) == "" {
		coverPath = s.storeMetadataCover(ctx, model.LibraryTypeBook, bookID, currentCoverPath.String, meta.CoverURL)
	}
	overwritePolicy := string(model.MetadataApplyOverwriteUnlocked)
	policy := string(lib.MetadataApplyPolicy)

	s.db.Exec(`UPDATE books SET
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
		updated_at = ? WHERE id = ? AND metadata_locked = 0`,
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
		db.Now(), bookID,
	)
}

func (s *Scanner) scanManga(lib model.Library) error {
	roots, err := s.libraryScanRoots(lib)
	if err != nil {
		return err
	}

	var seriesCount, chapterCount int
	seenSeriesIDs := make(map[string]struct{})
	seenChapterPaths := make(map[string]struct{})

	for _, root := range roots {
		entries, err := os.ReadDir(root)
		if err != nil {
			return fmt.Errorf("read manga root %s: %w", root, err)
		}

		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			if shouldSkipScannedDir(entry.Name()) {
				continue
			}

			seriesPath := filepath.Join(root, entry.Name())
			seriesName := entry.Name()
			isNew := false
			seriesFingerprint, err := storage.DirectoryFingerprint(seriesPath)
			if err != nil {
				s.log.Warn("fingerprint manga series failed", "path", seriesPath, "error", err)
				seriesFingerprint = storage.DirectoryFingerprintInfo{}
			}

			var seriesID string
			var existingSize int64
			var existingHash string
			err = s.db.QueryRow(
				"SELECT id, COALESCE(file_size, 0), COALESCE(file_hash, '') FROM manga_series WHERE library_id = ? AND COALESCE(source_path, '') = ?",
				lib.ID,
				seriesPath,
			).Scan(&seriesID, &existingSize, &existingHash)
			if err == nil {
				if existingSize != seriesFingerprint.TotalSize || existingHash != seriesFingerprint.Hash {
					_, _ = s.db.Exec(
						"UPDATE manga_series SET title = ?, file_size = ?, file_hash = ?, updated_at = ? WHERE id = ?",
						seriesName, seriesFingerprint.TotalSize, seriesFingerprint.Hash, db.Now(), seriesID,
					)
					s.reindexMangaSeries(seriesID, seriesName)
				}
			} else if err == sql.ErrNoRows {
				if seriesFingerprint.Hash != "" {
					matchedID, matchedPath, err := s.findMangaSeriesByFingerprint(lib.ID, seriesPath, seriesFingerprint.TotalSize, seriesFingerprint.Hash)
					if err == nil && matchedID != "" {
						if pathExists(matchedPath) {
							s.log.Info("skipping duplicate manga series fingerprint", "library", lib.Name, "path", seriesPath, "existing_path", matchedPath)
							continue
						}

						_, _ = s.db.Exec(
							"UPDATE manga_series SET title = ?, source_path = ?, file_size = ?, file_hash = ?, updated_at = ? WHERE id = ?",
							seriesName, seriesPath, seriesFingerprint.TotalSize, seriesFingerprint.Hash, db.Now(), matchedID,
						)
						seriesID = matchedID
						s.reindexMangaSeries(seriesID, seriesName)
					}
				}

				if seriesID == "" {
					seriesID = uuid.New().String()
					mangaNow := db.Now()
					_, err = s.db.Exec(
						"INSERT INTO manga_series (id, library_id, title, source_path, file_size, file_hash, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
						seriesID, lib.ID, seriesName, seriesPath, seriesFingerprint.TotalSize, seriesFingerprint.Hash, mangaNow, mangaNow,
					)
					if err != nil {
						s.log.Warn("insert manga series failed", "title", seriesName, "error", err)
						continue
					}
					seriesCount++
					isNew = true

					if s.search != nil {
						s.search.IndexDoc(search.SearchDoc{
							ID:    seriesID,
							Type:  search.DocTypeManga,
							Title: seriesName,
						})
					}
				}
			} else if err != nil {
				continue
			}
			seenSeriesIDs[seriesID] = struct{}{}

			// Scan chapters inside series directory
			chapterEntries, err := os.ReadDir(seriesPath)
			if err != nil {
				continue
			}

			for _, ce := range chapterEntries {
				if shouldSkipScannedDir(ce.Name()) {
					continue
				}
				chapterPath := filepath.Join(seriesPath, ce.Name())
				var sourceType string
				var pageCount int

				if ce.IsDir() {
					// Directory mode: check if it contains images
					pages := listImageFiles(chapterPath)
					if len(pages) == 0 {
						continue
					}
					sourceType = "directory"
					pageCount = len(pages)
				} else {
					ext := strings.ToLower(filepath.Ext(ce.Name()))
					if ext != ".zip" && ext != ".cbz" {
						continue
					}
					sourceType = "zip"
					// Count pages later on first read
				}
				seenChapterPaths[chapterPath] = struct{}{}

				chapterNum := extractNumber(ce.Name())
				var fileSize int64
				if info, err := ce.Info(); err == nil {
					fileSize = info.Size()
				}
				fileHash := ""
				if sourceType == "zip" {
					if hash, err := storage.FileHash(chapterPath); err == nil {
						fileHash = hash
					}
				}

				var existingID string
				var existingPages int
				var existingSize int64
				var existingHash string
				err = s.db.QueryRow(
					"SELECT id, COALESCE(page_count, 0), COALESCE(file_size, 0), COALESCE(file_hash, '') FROM manga_chapters WHERE source_path = ?",
					chapterPath,
				).Scan(&existingID, &existingPages, &existingSize, &existingHash)
				if err == nil {
					if existingPages != pageCount || existingSize != fileSize || existingHash != fileHash {
						_, _ = s.db.Exec(
							"UPDATE manga_chapters SET title = ?, chapter_number = ?, page_count = ?, file_size = ?, file_hash = ?, sort_order = ? WHERE id = ?",
							ce.Name(), chapterNum, pageCount, fileSize, fileHash, int(chapterNum*1000), existingID,
						)
					}
					continue
				}
				if err != nil && err != sql.ErrNoRows {
					continue
				}

				chapterID := uuid.New().String()
				_, err := s.db.Exec(
					"INSERT INTO manga_chapters (id, series_id, title, chapter_number, source_type, source_path, page_count, file_size, file_hash, sort_order, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
					chapterID, seriesID, ce.Name(), chapterNum, sourceType, chapterPath, pageCount, fileSize, fileHash, int(chapterNum*1000), db.Now(),
				)
				if err != nil {
					s.log.Warn("insert manga chapter failed", "path", chapterPath, "error", err)
					continue
				}
				chapterCount++
			}

			// Set series cover from first chapter's first image
			s.setMangaSeriesCover(seriesID)

			if isNew && s.autoFetchMeta && lib.MetadataAutoFetch && s.metaSvc != nil {
				go s.fetchMangaMetadataAsync(lib, seriesID, seriesName)
			}
		}
	}

	if cleanupErr := s.cleanupMissingManga(lib.ID, seenSeriesIDs, seenChapterPaths); cleanupErr != nil {
		return cleanupErr
	}
	s.log.Info("manga scan done", "new_series", seriesCount, "new_chapters", chapterCount)
	return nil
}

func (s *Scanner) fetchMangaMetadataAsync(lib model.Library, seriesID, title string) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	meta, err := s.metaSvc.FetchMangaMetadataWithOptions(ctx, title, "", "", metadata.FetchOptions{
		Providers:      lib.MetadataProviderOrder,
		ImageProviders: lib.ImageProviderOrder,
	})
	if err != nil || meta == nil {
		return
	}
	s.log.Info("auto-fetched manga metadata", "series", seriesID, "source", meta.Source, "title", meta.Title)

	var currentCoverPath sql.NullString
	_ = s.db.QueryRow("SELECT COALESCE(cover_path, '') FROM manga_series WHERE id = ?", seriesID).Scan(&currentCoverPath)
	coverPath := ""
	if lib.MetadataApplyPolicy == model.MetadataApplyOverwriteUnlocked || strings.TrimSpace(currentCoverPath.String) == "" {
		coverPath = s.storeMetadataCover(ctx, model.LibraryTypeManga, seriesID, currentCoverPath.String, meta.CoverURL)
	}
	overwritePolicy := string(model.MetadataApplyOverwriteUnlocked)
	policy := string(lib.MetadataApplyPolicy)

	s.db.Exec(`UPDATE manga_series SET
		title = CASE WHEN ? != '' AND (? = ? OR COALESCE(title, '') = '') THEN ? ELSE title END,
		title_original = CASE WHEN ? != '' AND (? = ? OR COALESCE(title_original, '') = '') THEN ? ELSE title_original END,
		author = CASE WHEN ? != '' AND (? = ? OR COALESCE(author, '') = '') THEN ? ELSE author END,
		artist = CASE WHEN ? != '' AND (? = ? OR COALESCE(artist, '') = '') THEN ? ELSE artist END,
		description = CASE WHEN ? != '' AND (? = ? OR COALESCE(description, '') = '') THEN ? ELSE description END,
		status = CASE WHEN ? != '' AND (? = ? OR COALESCE(status, '') = '') THEN ? ELSE status END,
		cover_path = CASE WHEN ? != '' AND (? = ? OR COALESCE(cover_path, '') = '') THEN ? ELSE cover_path END,
		metadata_source = CASE WHEN ? != '' AND (? = ? OR COALESCE(metadata_source, '') = '') THEN ? ELSE metadata_source END,
		updated_at = ? WHERE id = ? AND metadata_locked = 0`,
		meta.Title, policy, overwritePolicy, meta.Title,
		meta.TitleOriginal, policy, overwritePolicy, meta.TitleOriginal,
		meta.Author, policy, overwritePolicy, meta.Author,
		meta.Artist, policy, overwritePolicy, meta.Artist,
		meta.Description, policy, overwritePolicy, meta.Description,
		meta.Status, policy, overwritePolicy, meta.Status,
		coverPath, policy, overwritePolicy, coverPath,
		meta.Source, policy, overwritePolicy, meta.Source,
		db.Now(), seriesID,
	)
}

func (s *Scanner) scanPapers(lib model.Library) error {
	roots, err := s.libraryScanRoots(lib)
	if err != nil {
		return err
	}

	var count int
	seenPaths := make(map[string]struct{})
	for _, root := range roots {
		err := filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if d.IsDir() {
				if path != root && shouldSkipScannedDir(d.Name()) {
					return filepath.SkipDir
				}
				return nil
			}

			ext := strings.ToLower(filepath.Ext(path))
			if ext != ".pdf" {
				return nil
			}

			info, err := d.Info()
			if err != nil {
				return nil
			}
			seenPaths[path] = struct{}{}

			hash, err := storage.FileHash(path)
			if err != nil {
				hash = ""
			}

			var existingID string
			var existingSize int64
			var existingHash string
			err = s.db.QueryRow(
				"SELECT id, COALESCE(file_size, 0), COALESCE(file_hash, '') FROM papers WHERE file_path = ?",
				path,
			).Scan(&existingID, &existingSize, &existingHash)
			if err == nil {
				if existingSize != info.Size() || existingHash != hash {
					_, _ = s.db.Exec(
						"UPDATE papers SET file_size = ?, file_hash = ?, updated_at = ? WHERE id = ?",
						info.Size(), hash, db.Now(), existingID,
					)
				}
				return nil
			}
			if err != nil && err != sql.ErrNoRows {
				return nil
			}

			if hash != "" {
				matchedID, matchedPath, err := s.findPaperByFingerprint(lib.ID, path, info.Size(), hash)
				if err == nil && matchedID != "" {
					if pathExists(matchedPath) {
						s.log.Info("skipping duplicate paper fingerprint", "library", lib.Name, "path", path, "existing_path", matchedPath)
						return nil
					}

					_, _ = s.db.Exec(
						"UPDATE papers SET file_path = ?, file_size = ?, file_hash = ?, updated_at = ? WHERE id = ?",
						path, info.Size(), hash, db.Now(), matchedID,
					)
					return nil
				}
			}

			title := strings.TrimSuffix(filepath.Base(path), ext)

			doi := extractDOI(path)

			paperID := uuid.New().String()
			paperNow := db.Now()
			_, err = s.db.Exec(
				"INSERT INTO papers (id, library_id, title, doi, file_path, file_size, file_hash, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
				paperID, lib.ID, title, doi, path, info.Size(), hash, paperNow, paperNow,
			)
			if err != nil {
				s.log.Warn("insert paper failed", "path", path, "error", err)
				return nil
			}

			if s.search != nil {
				s.search.IndexDoc(search.SearchDoc{
					ID:    paperID,
					Type:  search.DocTypePaper,
					Title: title,
					DOI:   doi,
				})
			}

			if s.autoFetchMeta && lib.MetadataAutoFetch && s.metaSvc != nil && (doi != "" || title != "") {
				go s.fetchPaperMetadataAsync(lib, paperID, doi, title)
			}

			count++
			return nil
		})
		if err != nil {
			return err
		}
	}

	if cleanupErr := s.cleanupMissingPapers(lib.ID, seenPaths); cleanupErr != nil && err == nil {
		err = cleanupErr
	}
	s.log.Info("paper scan done", "new_papers", count)
	return err
}

func (s *Scanner) cleanupMissingBooks(libraryID string, seenPaths map[string]struct{}) error {
	rows, err := s.db.Query("SELECT id, file_path FROM books WHERE library_id = ?", libraryID)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var id, filePath string
		if err := rows.Scan(&id, &filePath); err != nil {
			return err
		}
		if _, ok := seenPaths[filePath]; ok {
			continue
		}
		if _, err := s.db.Exec("DELETE FROM books WHERE id = ?", id); err != nil {
			return err
		}
		s.purgeContentState("book", id)
		if s.search != nil {
			_ = s.search.DeleteDoc(search.DocTypeBook, id)
		}
	}

	return rows.Err()
}

func (s *Scanner) cleanupMissingPapers(libraryID string, seenPaths map[string]struct{}) error {
	rows, err := s.db.Query("SELECT id, file_path FROM papers WHERE library_id = ?", libraryID)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var id, filePath string
		if err := rows.Scan(&id, &filePath); err != nil {
			return err
		}
		if _, ok := seenPaths[filePath]; ok {
			continue
		}
		if _, err := s.db.Exec("DELETE FROM papers WHERE id = ?", id); err != nil {
			return err
		}
		s.purgeContentState("paper", id)
		if s.search != nil {
			_ = s.search.DeleteDoc(search.DocTypePaper, id)
		}
	}

	return rows.Err()
}

func (s *Scanner) cleanupMissingManga(libraryID string, seenSeriesIDs, seenChapterPaths map[string]struct{}) error {
	chapterRows, err := s.db.Query(
		`SELECT c.id, c.source_path
		 FROM manga_chapters c
		 JOIN manga_series s ON s.id = c.series_id
		 WHERE s.library_id = ?`,
		libraryID,
	)
	if err != nil {
		return err
	}
	defer chapterRows.Close()

	for chapterRows.Next() {
		var id, sourcePath string
		if err := chapterRows.Scan(&id, &sourcePath); err != nil {
			return err
		}
		if _, ok := seenChapterPaths[sourcePath]; ok {
			continue
		}
		if _, err := s.db.Exec("DELETE FROM manga_chapters WHERE id = ?", id); err != nil {
			return err
		}
	}
	if err := chapterRows.Err(); err != nil {
		return err
	}

	seriesRows, err := s.db.Query(
		`SELECT s.id, COUNT(c.id)
		 FROM manga_series s
		 LEFT JOIN manga_chapters c ON c.series_id = s.id
		 WHERE s.library_id = ?
		 GROUP BY s.id`,
		libraryID,
	)
	if err != nil {
		return err
	}
	defer seriesRows.Close()

	for seriesRows.Next() {
		var id string
		var chapterCount int
		if err := seriesRows.Scan(&id, &chapterCount); err != nil {
			return err
		}
		_, exists := seenSeriesIDs[id]
		if exists && chapterCount > 0 {
			continue
		}
		if _, err := s.db.Exec("DELETE FROM manga_series WHERE id = ?", id); err != nil {
			return err
		}
		s.purgeContentState("manga", id)
		if s.search != nil {
			_ = s.search.DeleteDoc(search.DocTypeManga, id)
		}
	}

	return seriesRows.Err()
}

func (s *Scanner) purgeContentState(contentType, contentID string) {
	_, _ = s.db.Exec("DELETE FROM reading_progress WHERE content_type = ? AND content_id = ?", contentType, contentID)
	_, _ = s.db.Exec("DELETE FROM bookmarks WHERE content_type = ? AND content_id = ?", contentType, contentID)
	_, _ = s.db.Exec("DELETE FROM shelf_items WHERE content_type = ? AND content_id = ?", contentType, contentID)
}

func (s *Scanner) fetchPaperMetadataAsync(lib model.Library, paperID, doi, title string) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	meta, err := s.metaSvc.FetchPaperMetadataWithOptions(ctx, doi, title, metadata.FetchOptions{
		Providers: lib.MetadataProviderOrder,
	})
	if err != nil || meta == nil {
		return
	}
	s.log.Info("auto-fetched paper metadata", "paper", paperID, "source", meta.Source, "title", meta.Title)
	overwritePolicy := string(model.MetadataApplyOverwriteUnlocked)
	policy := string(lib.MetadataApplyPolicy)
	s.db.Exec(`UPDATE papers SET
		title = CASE WHEN ? != '' AND (? = ? OR COALESCE(title, '') = '') THEN ? ELSE title END,
		abstract = CASE WHEN ? != '' AND (? = ? OR COALESCE(abstract, '') = '') THEN ? ELSE abstract END,
		doi = CASE WHEN ? != '' AND (? = ? OR COALESCE(doi, '') = '') THEN ? ELSE doi END,
		arxiv_id = CASE WHEN ? != '' AND (? = ? OR COALESCE(arxiv_id, '') = '') THEN ? ELSE arxiv_id END,
		year = CASE WHEN ? > 0 AND (? = ? OR COALESCE(year, 0) = 0) THEN ? ELSE year END,
		venue = CASE WHEN ? != '' AND (? = ? OR COALESCE(venue, '') = '') THEN ? ELSE venue END,
		metadata_source = CASE WHEN ? != '' AND (? = ? OR COALESCE(metadata_source, '') = '') THEN ? ELSE metadata_source END,
		updated_at = ? WHERE id = ? AND metadata_locked = 0`,
		meta.Title, policy, overwritePolicy, meta.Title,
		meta.Abstract, policy, overwritePolicy, meta.Abstract,
		meta.DOI, policy, overwritePolicy, meta.DOI,
		meta.ArxivID, policy, overwritePolicy, meta.ArxivID,
		meta.Year, policy, overwritePolicy, meta.Year,
		meta.Venue, policy, overwritePolicy, meta.Venue,
		meta.Source, policy, overwritePolicy, meta.Source,
		db.Now(), paperID,
	)

	if len(meta.Authors) > 0 {
		var existingAuthors int
		_ = s.db.QueryRow("SELECT COUNT(*) FROM paper_authors WHERE paper_id = ?", paperID).Scan(&existingAuthors)
		if lib.MetadataApplyPolicy == model.MetadataApplyFillMissing && existingAuthors > 0 {
			return
		}
		if lib.MetadataApplyPolicy == model.MetadataApplyOverwriteUnlocked {
			_, _ = s.db.Exec("DELETE FROM paper_authors WHERE paper_id = ?", paperID)
		}
		for i, a := range meta.Authors {
			s.db.Exec("INSERT OR IGNORE INTO paper_authors (id, paper_id, name, affiliation, position) VALUES (?, ?, ?, ?, ?)",
				uuid.New().String(), paperID, a.Name, a.Affiliation, i)
		}
	}
}

func (s *Scanner) metadataCoverRoot() string {
	if s.thumbnailRoot != "" {
		return s.thumbnailRoot
	}
	return storage.ThumbnailRoot("")
}

func (s *Scanner) metadataCoverPath(libraryType model.LibraryType, resourceID string) string {
	bucket := "content"
	switch libraryType {
	case model.LibraryTypeBook:
		bucket = "books"
	case model.LibraryTypeManga:
		bucket = "manga"
	case model.LibraryTypePaper:
		bucket = "papers"
	}
	return filepath.Join(s.metadataCoverRoot(), bucket, resourceID)
}

func (s *Scanner) storeMetadataCover(ctx context.Context, libraryType model.LibraryType, resourceID, currentPath, coverURL string) string {
	if strings.TrimSpace(coverURL) == "" {
		return ""
	}

	downloadedPath, err := storage.DownloadRemoteImage(ctx, coverURL, filepath.Dir(s.metadataCoverPath(libraryType, resourceID)), resourceID)
	if err != nil {
		s.log.Warn("metadata cover download failed", "resource_id", resourceID, "library_type", libraryType, "url", coverURL, "error", err)
		return ""
	}
	if currentPath != "" && currentPath != downloadedPath && storage.IsWithinRoot(currentPath, s.metadataCoverRoot()) {
		_ = os.Remove(currentPath)
	}
	return downloadedPath
}

func (s *Scanner) setMangaSeriesCover(seriesID string) {
	var existingCover sql.NullString
	s.db.QueryRow("SELECT cover_path FROM manga_series WHERE id = ?", seriesID).Scan(&existingCover)
	if existingCover.Valid && existingCover.String != "" {
		if _, err := os.Stat(existingCover.String); err == nil {
			return
		}
	}

	var sourceType, sourcePath string
	err := s.db.QueryRow(
		"SELECT source_type, source_path FROM manga_chapters WHERE series_id = ? ORDER BY sort_order ASC LIMIT 1",
		seriesID,
	).Scan(&sourceType, &sourcePath)
	if err != nil {
		return
	}

	var coverPath string
	if sourceType == "directory" {
		images := listImageFiles(sourcePath)
		if len(images) > 0 {
			coverPath = filepath.Join(sourcePath, images[0])
		}
	} else if sourceType == "zip" {
		coverPath = extractFirstZipImage(sourcePath, seriesID)
	}

	if coverPath != "" {
		s.db.Exec("UPDATE manga_series SET cover_path = ? WHERE id = ?", coverPath, seriesID)
		s.log.Info("set manga cover", "series", seriesID, "cover", coverPath)
	}
}

func extractFirstZipImage(zipPath, seriesID string) string {
	imageExts := map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".webp": true}
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return ""
	}
	defer zr.Close()

	var names []string
	for _, f := range zr.File {
		ext := strings.ToLower(filepath.Ext(f.Name))
		if imageExts[ext] && !strings.HasPrefix(filepath.Base(f.Name), ".") {
			names = append(names, f.Name)
		}
	}
	if len(names) == 0 {
		return ""
	}
	sort.Strings(names)

	for _, f := range zr.File {
		if f.Name != names[0] {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return ""
		}
		defer rc.Close()

		tmpDir := os.TempDir()
		ext := filepath.Ext(f.Name)
		outPath := filepath.Join(tmpDir, "manga_cover_"+seriesID+ext)

		out, err := os.Create(outPath)
		if err != nil {
			return ""
		}
		io.Copy(out, rc)
		out.Close()
		return outPath
	}
	return ""
}

func (s *Scanner) reindexMangaSeries(seriesID, title string) {
	if s.search == nil {
		return
	}
	s.search.IndexDoc(search.SearchDoc{
		ID:    seriesID,
		Type:  search.DocTypeManga,
		Title: title,
	})
}

func (s *Scanner) findMangaSeriesByFingerprint(libraryID, currentPath string, size int64, hash string) (string, string, error) {
	var id string
	var sourcePath string
	err := s.db.QueryRow(
		`SELECT id, COALESCE(source_path, '')
		 FROM manga_series
		 WHERE library_id = ? AND COALESCE(file_hash, '') = ? AND COALESCE(file_size, 0) = ? AND COALESCE(source_path, '') != ?
		 ORDER BY updated_at DESC
		 LIMIT 1`,
		libraryID,
		hash,
		size,
		currentPath,
	).Scan(&id, &sourcePath)
	if err == sql.ErrNoRows {
		return "", "", nil
	}
	return id, sourcePath, err
}

func (s *Scanner) findBookByFingerprint(libraryID, currentPath string, size int64, hash string) (string, string, error) {
	var id string
	var filePath string
	err := s.db.QueryRow(
		`SELECT id, file_path
		 FROM books
		 WHERE library_id = ? AND COALESCE(file_hash, '') = ? AND COALESCE(file_size, 0) = ? AND file_path != ?
		 ORDER BY updated_at DESC
		 LIMIT 1`,
		libraryID,
		hash,
		size,
		currentPath,
	).Scan(&id, &filePath)
	if err == sql.ErrNoRows {
		return "", "", nil
	}
	return id, filePath, err
}

func (s *Scanner) findPaperByFingerprint(libraryID, currentPath string, size int64, hash string) (string, string, error) {
	var id string
	var filePath string
	err := s.db.QueryRow(
		`SELECT id, file_path
		 FROM papers
		 WHERE library_id = ? AND COALESCE(file_hash, '') = ? AND COALESCE(file_size, 0) = ? AND file_path != ?
		 ORDER BY updated_at DESC
		 LIMIT 1`,
		libraryID,
		hash,
		size,
		currentPath,
	).Scan(&id, &filePath)
	if err == sql.ErrNoRows {
		return "", "", nil
	}
	return id, filePath, err
}

func pathExists(path string) bool {
	if path == "" {
		return false
	}
	_, err := os.Stat(path)
	return err == nil
}

func extractNumber(name string) float64 {
	matches := numberRegex.FindAllString(name, -1)
	if len(matches) == 0 {
		return 0
	}
	// Use the first number found
	n, err := strconv.ParseFloat(matches[0], 64)
	if err != nil {
		return 0
	}
	return n
}

func listImageFiles(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var images []string
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		ext := strings.ToLower(filepath.Ext(e.Name()))
		if imageExtensions[ext] {
			images = append(images, e.Name())
		}
	}
	sort.Strings(images)
	return images
}

func shouldSkipScannedDir(name string) bool {
	name = strings.TrimSpace(name)
	if name == "" {
		return false
	}
	if strings.HasPrefix(name, ".") {
		return true
	}
	switch strings.ToLower(name) {
	case "node_modules",
		"vendor",
		"dist",
		"build",
		"coverage",
		"deriveddata",
		".gomodcache",
		".gocache",
		".gradle",
		".next",
		".nuxt",
		".vite",
		".turbo":
		return true
	default:
		return false
	}
}

// extractDOI tries to find a DOI in the filename and the first 64KB of the PDF.
func extractDOI(pdfPath string) string {
	// Try filename first
	if m := doiRegex.FindString(filepath.Base(pdfPath)); m != "" {
		return strings.TrimRight(m, ".,;)")
	}

	f, err := os.Open(pdfPath)
	if err != nil {
		return ""
	}
	defer f.Close()

	buf := make([]byte, 64*1024)
	n, _ := f.Read(buf)
	if m := doiRegex.FindString(string(buf[:n])); m != "" {
		return strings.TrimRight(m, ".,;)")
	}
	return ""
}

// extractEpubMetadata reads the OPF metadata from an EPUB to get title, ISBN and author.
func extractEpubMetadata(epubPath string) (title, isbn, author string) {
	zr, err := zip.OpenReader(epubPath)
	if err != nil {
		return "", "", ""
	}
	defer zr.Close()

	for _, f := range zr.File {
		name := strings.ToLower(f.Name)
		if !strings.HasSuffix(name, ".opf") && !strings.HasSuffix(name, "content.opf") {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			continue
		}
		data, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			continue
		}
		title, isbn, author = parseEpubOPFMetadata(data)

		break
	}
	return title, isbn, author
}

func parseEpubOPFMetadata(data []byte) (title, isbn, author string) {
	decoder := xml.NewDecoder(bytes.NewReader(data))
	for {
		token, err := decoder.Token()
		if err != nil {
			break
		}
		start, ok := token.(xml.StartElement)
		if !ok {
			continue
		}
		name := strings.ToLower(start.Name.Local)
		if name != "title" && name != "creator" && name != "identifier" {
			continue
		}

		var value string
		if err := decoder.DecodeElement(&value, &start); err != nil {
			continue
		}
		value = strings.Join(strings.Fields(value), " ")
		switch name {
		case "title":
			if title == "" {
				title = value
			}
		case "creator":
			if author == "" {
				author = value
			}
		case "identifier":
			if isbn == "" {
				isbn = cleanISBN(value)
			}
		}
	}

	if isbn == "" {
		isbn = cleanISBN(string(data))
	}
	return title, isbn, author
}

func cleanISBN(value string) string {
	m := isbnRegex.FindString(value)
	if m == "" {
		return ""
	}
	var clean strings.Builder
	for _, c := range m {
		if c >= '0' && c <= '9' {
			clean.WriteRune(c)
		}
	}
	out := clean.String()
	if len(out) == 10 || len(out) == 13 {
		return out
	}
	return ""
}
