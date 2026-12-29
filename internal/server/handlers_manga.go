package server

import (
	"archive/zip"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/model"
)

func (s *Server) handleListManga(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	q := r.URL.Query()
	libraryID := q.Get("library")
	page, _ := strconv.Atoi(q.Get("page"))
	limit, _ := strconv.Atoi(q.Get("limit"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 50
	}
	offset := (page - 1) * limit

	query := `SELECT s.id, s.library_id, s.title, COALESCE(s.title_original,''), COALESCE(s.author,''), COALESCE(s.artist,''), COALESCE(s.description,''), COALESCE(s.status,''), s.cover_path, COALESCE(s.bangumi_id,''), COALESCE(s.mal_id,''), COALESCE(s.mangadex_id,''), COALESCE(s.metadata_source,''), COALESCE(s.metadata_locked,0), s.added_at, s.updated_at, (SELECT COUNT(*) FROM manga_chapters c WHERE c.series_id = s.id) as chapter_count FROM manga_series s`
	args := []interface{}{}
	conditions := []string{}

	if libraryID != "" {
		conditions = append(conditions, "s.library_id = ?")
		args = append(args, libraryID)
	}
	if status := q.Get("status"); status != "" {
		conditions = append(conditions, "s.status = ?")
		args = append(args, status)
	}
	if search := q.Get("search"); search != "" {
		conditions = append(conditions, "s.title LIKE ?")
		args = append(args, "%"+search+"%")
	}
	if claims.Role != "admin" {
		conditions = append(conditions, libraryAccessCondition("s.library_id"))
		args = append(args, claims.UserID)
	}
	if len(conditions) > 0 {
		query += " WHERE " + strings.Join(conditions, " AND ")
	}

	query += " ORDER BY s.added_at DESC LIMIT ? OFFSET ?"
	args = append(args, limit, offset)

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list manga"})
		return
	}
	defer rows.Close()

	var series []model.MangaSeries
	for rows.Next() {
		var ms model.MangaSeries
		var coverPath sql.NullString
		err := rows.Scan(
			&ms.ID, &ms.LibraryID, &ms.Title, &ms.TitleOriginal, &ms.Author, &ms.Artist,
			&ms.Description, &ms.Status, &coverPath, &ms.BangumiID, &ms.MALID, &ms.MangaDexID,
			&ms.MetadataSource, &ms.MetadataLocked, &ms.AddedAt, &ms.UpdatedAt, &ms.ChapterCount,
		)
		if err != nil {
			continue
		}
		if coverPath.Valid {
			ms.CoverURL = fmt.Sprintf("/api/v1/manga/%s/cover", ms.ID)
		}
		series = append(series, ms)
	}

	if series == nil {
		series = []model.MangaSeries{}
	}

	writeJSON(w, http.StatusOK, series)
}

func (s *Server) handleGetManga(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var ms model.MangaSeries
	var coverPath sql.NullString
	err := s.db.QueryRow(
		`SELECT id, library_id, title, COALESCE(title_original,''), COALESCE(author,''), COALESCE(artist,''), COALESCE(description,''), COALESCE(status,''), cover_path, COALESCE(bangumi_id,''), COALESCE(mal_id,''), COALESCE(mangadex_id,''), COALESCE(metadata_source,''), COALESCE(metadata_locked,0), added_at, updated_at FROM manga_series WHERE id = ?`, id,
	).Scan(
		&ms.ID, &ms.LibraryID, &ms.Title, &ms.TitleOriginal, &ms.Author, &ms.Artist,
		&ms.Description, &ms.Status, &coverPath, &ms.BangumiID, &ms.MALID, &ms.MangaDexID,
		&ms.MetadataSource, &ms.MetadataLocked, &ms.AddedAt, &ms.UpdatedAt,
	)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"manga not found"})
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, ms.LibraryID) {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}
	if coverPath.Valid {
		ms.CoverURL = fmt.Sprintf("/api/v1/manga/%s/cover", ms.ID)
	}

	// Load chapters
	chapRows, err := s.db.Query(
		"SELECT id, series_id, COALESCE(title,''), chapter_number, COALESCE(volume_number,0), source_type, COALESCE(page_count,0), COALESCE(file_size,0), COALESCE(sort_order,0), added_at FROM manga_chapters WHERE series_id = ? ORDER BY sort_order ASC",
		id,
	)
	if err == nil {
		defer chapRows.Close()
		var chapters []model.MangaChapter
		for chapRows.Next() {
			var ch model.MangaChapter
			chapRows.Scan(&ch.ID, &ch.SeriesID, &ch.Title, &ch.ChapterNumber, &ch.VolumeNumber, &ch.SourceType, &ch.PageCount, &ch.FileSize, &ch.SortOrder, &ch.AddedAt)
			chapters = append(chapters, ch)
		}
		ms.ChapterCount = len(chapters)
		writeJSON(w, http.StatusOK, map[string]interface{}{
			"series":   ms,
			"chapters": chapters,
		})
		return
	}

	writeJSON(w, http.StatusOK, ms)
}

func (s *Server) handleUpdateManga(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	id := chi.URLParam(r, "id")
	var libraryID string
	if err := s.db.QueryRow("SELECT library_id FROM manga_series WHERE id = ?", id).Scan(&libraryID); err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"manga not found"})
		return
	}

	var req struct {
		Title          *string `json:"title"`
		TitleOriginal  *string `json:"title_original"`
		Author         *string `json:"author"`
		Artist         *string `json:"artist"`
		Description    *string `json:"description"`
		Status         *string `json:"status"`
		MetadataLocked *bool   `json:"metadata_locked"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid request body"})
		return
	}

	sets := []string{}
	args := []interface{}{}

	if req.Title != nil {
		sets = append(sets, "title = ?")
		args = append(args, *req.Title)
	}
	if req.TitleOriginal != nil {
		sets = append(sets, "title_original = ?")
		args = append(args, *req.TitleOriginal)
	}
	if req.Author != nil {
		sets = append(sets, "author = ?")
		args = append(args, *req.Author)
	}
	if req.Artist != nil {
		sets = append(sets, "artist = ?")
		args = append(args, *req.Artist)
	}
	if req.Description != nil {
		sets = append(sets, "description = ?")
		args = append(args, *req.Description)
	}
	if req.Status != nil {
		sets = append(sets, "status = ?")
		args = append(args, *req.Status)
	}
	if req.MetadataLocked != nil {
		locked := 0
		if *req.MetadataLocked {
			locked = 1
		}
		sets = append(sets, "metadata_locked = ?")
		args = append(args, locked)
	}

	if len(sets) == 0 {
		writeJSON(w, http.StatusBadRequest, errorResponse{"no fields to update"})
		return
	}

	sets = append(sets, "updated_at = CURRENT_TIMESTAMP")
	args = append(args, id)

	query := "UPDATE manga_series SET " + strings.Join(sets, ", ") + " WHERE id = ?"
	result, err := s.db.Exec(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to update manga"})
		return
	}
	if n, _ := result.RowsAffected(); n == 0 {
		writeJSON(w, http.StatusNotFound, errorResponse{"manga not found"})
		return
	}

	s.reindexManga(id)
	s.handleGetManga(w, r)
}

func (s *Server) handleMangaCover(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var coverPath sql.NullString
	var libraryID string
	err := s.db.QueryRow("SELECT cover_path, library_id FROM manga_series WHERE id = ?", id).Scan(&coverPath, &libraryID)
	if err != nil || !coverPath.Valid {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, libraryID) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	http.ServeFile(w, r, coverPath.String)
}

func (s *Server) handleMangaPages(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	chapterID := chi.URLParam(r, "chapterId")

	var sourceType, sourcePath, libraryID string
	err := s.db.QueryRow(
		`SELECT c.source_type, c.source_path, s.library_id
		 FROM manga_chapters c
		 JOIN manga_series s ON s.id = c.series_id
		 WHERE c.id = ?`,
		chapterID,
	).Scan(&sourceType, &sourcePath, &libraryID)
	if err != nil {
		writeJSON(w, http.StatusNotFound, errorResponse{"chapter not found"})
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, libraryID) {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return
	}

	pages, err := listChapterPages(sourceType, sourcePath)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list pages"})
		return
	}

	seriesID := chi.URLParam(r, "seriesId")
	var pageURLs []string
	for i := range pages {
		pageURLs = append(pageURLs, fmt.Sprintf("/api/v1/manga/%s/chapters/%s/pages/%d", seriesID, chapterID, i))
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"page_count": len(pages),
		"pages":      pageURLs,
	})
}

func (s *Server) handleMangaPage(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	chapterID := chi.URLParam(r, "chapterId")
	pageNum, err := strconv.Atoi(chi.URLParam(r, "pageNum"))
	if err != nil || pageNum < 0 {
		http.Error(w, "invalid page number", http.StatusBadRequest)
		return
	}

	var sourceType, sourcePath, libraryID string
	err = s.db.QueryRow(
		`SELECT c.source_type, c.source_path, s.library_id
		 FROM manga_chapters c
		 JOIN manga_series s ON s.id = c.series_id
		 WHERE c.id = ?`,
		chapterID,
	).Scan(&sourceType, &sourcePath, &libraryID)
	if err != nil {
		http.Error(w, "chapter not found", http.StatusNotFound)
		return
	}
	if claims.Role != "admin" && !s.userCanAccessLibrary(claims.UserID, libraryID) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	pages, err := listChapterPages(sourceType, sourcePath)
	if err != nil || pageNum >= len(pages) {
		http.Error(w, "page not found", http.StatusNotFound)
		return
	}

	pagePath := pages[pageNum]

	if sourceType == "zip" {
		serveZipImage(w, r, sourcePath, pagePath)
	} else {
		http.ServeFile(w, r, filepath.Join(sourcePath, pagePath))
	}
}

func listChapterPages(sourceType, sourcePath string) ([]string, error) {
	var pages []string
	imageExts := map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".webp": true, ".gif": true, ".bmp": true}

	if sourceType == "zip" {
		zr, err := zip.OpenReader(sourcePath)
		if err != nil {
			return nil, err
		}
		defer zr.Close()
		for _, f := range zr.File {
			ext := strings.ToLower(filepath.Ext(f.Name))
			if imageExts[ext] && !strings.HasPrefix(filepath.Base(f.Name), ".") {
				pages = append(pages, f.Name)
			}
		}
	} else {
		entries, err := os.ReadDir(sourcePath)
		if err != nil {
			return nil, err
		}
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			ext := strings.ToLower(filepath.Ext(e.Name()))
			if imageExts[ext] {
				pages = append(pages, e.Name())
			}
		}
	}

	sort.Strings(pages)
	return pages, nil
}

func serveZipImage(w http.ResponseWriter, r *http.Request, zipPath, imageName string) {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		http.Error(w, "cannot open archive", http.StatusInternalServerError)
		return
	}
	defer zr.Close()

	for _, f := range zr.File {
		if f.Name == imageName {
			rc, err := f.Open()
			if err != nil {
				http.Error(w, "cannot read image", http.StatusInternalServerError)
				return
			}
			defer rc.Close()

			ext := strings.ToLower(filepath.Ext(imageName))
			contentTypes := map[string]string{
				".jpg": "image/jpeg", ".jpeg": "image/jpeg",
				".png": "image/png", ".webp": "image/webp",
				".gif": "image/gif", ".bmp": "image/bmp",
			}
			if ct, ok := contentTypes[ext]; ok {
				w.Header().Set("Content-Type", ct)
			}
			w.Header().Set("Cache-Control", "public, max-age=86400")
			io.Copy(w, rc)
			return
		}
	}

	http.Error(w, "image not found in archive", http.StatusNotFound)
}
