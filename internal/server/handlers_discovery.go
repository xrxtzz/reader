package server

import (
	"database/sql"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/search"
)

type contentSummary struct {
	ID           string                 `json:"id"`
	Type         string                 `json:"type"`
	Title        string                 `json:"title"`
	Subtitle     string                 `json:"subtitle,omitempty"`
	Excerpt      string                 `json:"excerpt,omitempty"`
	LibraryID    string                 `json:"library_id"`
	LibraryName  string                 `json:"library_name,omitempty"`
	Format       string                 `json:"format,omitempty"`
	CoverURL     string                 `json:"cover_url,omitempty"`
	Meta         string                 `json:"meta,omitempty"`
	Year         int                    `json:"year,omitempty"`
	Venue        string                 `json:"venue,omitempty"`
	ChapterCount int                    `json:"chapter_count,omitempty"`
	AddedAt      string                 `json:"added_at,omitempty"`
	ResumeHref   string                 `json:"resume_href"`
	DetailHref   string                 `json:"detail_href"`
	Progress     *model.ReadingProgress `json:"progress,omitempty"`
	Score        float64                `json:"score,omitempty"`
}

type dashboardResponse struct {
	ContinueReading []contentSummary `json:"continue_reading"`
	RecentAdditions []contentSummary `json:"recent_additions"`
	RecentOpened    []contentSummary `json:"recent_opened"`
	Totals          map[string]int   `json:"totals"`
	ActiveCount     int              `json:"active_count"`
	FinishedCount   int              `json:"finished_count"`
}

func (s *Server) handleContinueReading(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	limit := 8
	if v := r.URL.Query().Get("limit"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 && parsed <= 40 {
			limit = parsed
		}
	}

	items, err := s.listContinueReading(claims.UserID, claims.Role == "admin", limit)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list continue reading"})
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	isAdmin := claims.Role == "admin"

	continueReading, err := s.listContinueReading(claims.UserID, isAdmin, 8)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to load dashboard"})
		return
	}
	recentOpened, err := s.listContinueReading(claims.UserID, isAdmin, 12)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to load dashboard"})
		return
	}
	recentAdditions, err := s.listRecentAdditions(claims.UserID, isAdmin, 8)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to load dashboard"})
		return
	}
	totals, activeCount, finishedCount, err := s.dashboardCounts(claims.UserID, isAdmin)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to load dashboard"})
		return
	}

	writeJSON(w, http.StatusOK, dashboardResponse{
		ContinueReading: continueReading,
		RecentAdditions: recentAdditions,
		RecentOpened:    recentOpened,
		Totals:          totals,
		ActiveCount:     activeCount,
		FinishedCount:   finishedCount,
	})
}

func (s *Server) listContinueReading(userID string, isAdmin bool, limit int) ([]contentSummary, error) {
	query := `
		SELECT content_type, content_id, progress, position, is_finished, started_at, finished_at, updated_at
		FROM reading_progress
		WHERE user_id = ? AND (progress > 0 OR COALESCE(position, '') != '' OR is_finished = 1)
		ORDER BY updated_at DESC
		LIMIT ?`
	rows, err := s.db.Query(query, userID, limit*3)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]contentSummary, 0, limit)
	for rows.Next() {
		var progress model.ReadingProgress
		if err := rows.Scan(&progress.ContentType, &progress.ContentID, &progress.Progress, &progress.Position, &progress.IsFinished, &progress.StartedAt, &progress.FinishedAt, &progress.UpdatedAt); err != nil {
			continue
		}
		progress.UserID = userID
		summary, ok := s.summaryForProgress(userID, isAdmin, progress)
		if !ok {
			continue
		}
		if progress.IsFinished {
			continue
		}
		items = append(items, summary)
		if len(items) >= limit {
			break
		}
	}
	return items, rows.Err()
}

func (s *Server) summaryForProgress(userID string, isAdmin bool, progress model.ReadingProgress) (contentSummary, bool) {
	switch progress.ContentType {
	case "book":
		return s.bookSummary(userID, isAdmin, progress.ContentID, &progress)
	case "paper":
		return s.paperSummary(userID, isAdmin, progress.ContentID, &progress)
	case "manga":
		return s.mangaSummary(userID, isAdmin, progress.ContentID, &progress)
	case "manga_chapter":
		return s.mangaChapterSummary(userID, isAdmin, progress.ContentID, &progress)
	default:
		return contentSummary{}, false
	}
}

func (s *Server) canAccessLibrary(userID string, isAdmin bool, libraryID string) bool {
	if isAdmin {
		return true
	}
	var count int
	err := s.db.QueryRow("SELECT COUNT(*) FROM library_access WHERE user_id = ? AND library_id = ?", userID, libraryID).Scan(&count)
	return err == nil && count > 0
}

func (s *Server) libraryName(libraryID string) string {
	var name string
	_ = s.db.QueryRow("SELECT name FROM libraries WHERE id = ?", libraryID).Scan(&name)
	return name
}

func (s *Server) bookSummary(userID string, isAdmin bool, bookID string, progress *model.ReadingProgress) (contentSummary, bool) {
	var summary contentSummary
	var author, format, coverPath, addedAt sql.NullString
	err := s.db.QueryRow(
		`SELECT id, library_id, title, COALESCE(author,''), format, cover_path, added_at FROM books WHERE id = ?`,
		bookID,
	).Scan(&summary.ID, &summary.LibraryID, &summary.Title, &author, &format, &coverPath, &addedAt)
	if err != nil || !s.canAccessLibrary(userID, isAdmin, summary.LibraryID) {
		return contentSummary{}, false
	}
	summary.Type = "book"
	summary.Subtitle = author.String
	summary.Format = format.String
	summary.LibraryName = s.libraryName(summary.LibraryID)
	summary.AddedAt = addedAt.String
	summary.DetailHref = "/books/" + summary.ID
	summary.ResumeHref = "/books/" + summary.ID + "/read"
	if coverPath.Valid && coverPath.String != "" {
		summary.CoverURL = fmt.Sprintf("/api/v1/books/%s/cover", summary.ID)
	}
	summary.Progress = progress
	return summary, true
}

func (s *Server) paperSummary(userID string, isAdmin bool, paperID string, progress *model.ReadingProgress) (contentSummary, bool) {
	var summary contentSummary
	var coverPath, addedAt, venue sql.NullString
	var year sql.NullInt64
	err := s.db.QueryRow(
		`SELECT id, library_id, title, COALESCE(venue,''), COALESCE(year,0), cover_path, added_at FROM papers WHERE id = ?`,
		paperID,
	).Scan(&summary.ID, &summary.LibraryID, &summary.Title, &venue, &year, &coverPath, &addedAt)
	if err != nil || !s.canAccessLibrary(userID, isAdmin, summary.LibraryID) {
		return contentSummary{}, false
	}
	summary.Type = "paper"
	summary.Format = "pdf"
	summary.Venue = venue.String
	summary.Year = int(year.Int64)
	summary.Meta = strings.TrimSpace(strings.Join([]string{venue.String, yearLabel(int(year.Int64))}, " · "))
	summary.LibraryName = s.libraryName(summary.LibraryID)
	summary.AddedAt = addedAt.String
	summary.DetailHref = "/papers/" + summary.ID
	summary.ResumeHref = "/papers/" + summary.ID + "/read"
	if coverPath.Valid && coverPath.String != "" {
		summary.CoverURL = fmt.Sprintf("/api/v1/papers/%s/cover", summary.ID)
	}
	summary.Subtitle = s.paperAuthors(summary.ID)
	summary.Progress = progress
	return summary, true
}

func (s *Server) mangaSummary(userID string, isAdmin bool, seriesID string, progress *model.ReadingProgress) (contentSummary, bool) {
	var summary contentSummary
	var author, artist, coverPath, addedAt sql.NullString
	var chapterCount int
	err := s.db.QueryRow(
		`SELECT s.id, s.library_id, s.title, COALESCE(s.author,''), COALESCE(s.artist,''), s.cover_path, s.added_at,
		        (SELECT COUNT(*) FROM manga_chapters c WHERE c.series_id = s.id)
		 FROM manga_series s WHERE s.id = ?`,
		seriesID,
	).Scan(&summary.ID, &summary.LibraryID, &summary.Title, &author, &artist, &coverPath, &addedAt, &chapterCount)
	if err != nil || !s.canAccessLibrary(userID, isAdmin, summary.LibraryID) {
		return contentSummary{}, false
	}
	summary.Type = "manga"
	summary.Subtitle = firstNonEmpty(author.String, artist.String)
	summary.ChapterCount = chapterCount
	summary.Format = "manga"
	summary.LibraryName = s.libraryName(summary.LibraryID)
	summary.AddedAt = addedAt.String
	summary.DetailHref = "/manga/" + summary.ID
	summary.ResumeHref = s.mangaResumeHref(summary.ID, progress)
	if coverPath.Valid && coverPath.String != "" {
		summary.CoverURL = fmt.Sprintf("/api/v1/manga/%s/cover", summary.ID)
	}
	summary.Progress = progress
	return summary, true
}

func (s *Server) mangaChapterSummary(userID string, isAdmin bool, chapterID string, progress *model.ReadingProgress) (contentSummary, bool) {
	var seriesID, chapterTitle string
	var chapterNumber float64
	err := s.db.QueryRow(
		`SELECT series_id, COALESCE(title,''), chapter_number FROM manga_chapters WHERE id = ?`,
		chapterID,
	).Scan(&seriesID, &chapterTitle, &chapterNumber)
	if err != nil {
		return contentSummary{}, false
	}
	summary, ok := s.mangaSummary(userID, isAdmin, seriesID, progress)
	if !ok {
		return contentSummary{}, false
	}
	if chapterTitle == "" {
		chapterTitle = fmt.Sprintf("第 %g 章", chapterNumber)
	}
	summary.Meta = chapterTitle
	summary.ResumeHref = fmt.Sprintf("/manga/%s/chapters/%s/read", seriesID, chapterID)
	return summary, true
}

func (s *Server) mangaResumeHref(seriesID string, progress *model.ReadingProgress) string {
	if progress != nil && progress.Position != "" {
		if chapterID := chapterIDFromMangaPosition(progress.Position); chapterID != "" {
			return fmt.Sprintf("/manga/%s/chapters/%s/read", seriesID, chapterID)
		}
	}
	var chapterID string
	err := s.db.QueryRow(
		`SELECT c.id FROM manga_chapters c
		 JOIN reading_progress p ON p.content_type = 'manga_chapter' AND p.content_id = c.id
		 WHERE c.series_id = ?
		 ORDER BY p.updated_at DESC LIMIT 1`,
		seriesID,
	).Scan(&chapterID)
	if err == nil && chapterID != "" {
		return fmt.Sprintf("/manga/%s/chapters/%s/read", seriesID, chapterID)
	}
	err = s.db.QueryRow(
		`SELECT id FROM manga_chapters WHERE series_id = ? ORDER BY sort_order ASC LIMIT 1`,
		seriesID,
	).Scan(&chapterID)
	if err == nil && chapterID != "" {
		return fmt.Sprintf("/manga/%s/chapters/%s/read", seriesID, chapterID)
	}
	return "/manga/" + seriesID
}

func chapterIDFromMangaPosition(position string) string {
	const key = `"chapter_id":"`
	index := strings.Index(position, key)
	if index < 0 {
		return ""
	}
	rest := position[index+len(key):]
	end := strings.Index(rest, `"`)
	if end <= 0 {
		return ""
	}
	return rest[:end]
}

func (s *Server) paperAuthors(paperID string) string {
	rows, err := s.db.Query("SELECT name FROM paper_authors WHERE paper_id = ? ORDER BY position ASC", paperID)
	if err != nil {
		return ""
	}
	defer rows.Close()
	names := make([]string, 0, 4)
	for rows.Next() {
		var name string
		if rows.Scan(&name) == nil && name != "" {
			names = append(names, name)
		}
	}
	return strings.Join(names, ", ")
}

func (s *Server) listRecentAdditions(userID string, isAdmin bool, limit int) ([]contentSummary, error) {
	accessClause := ""
	args := []any{}
	if !isAdmin {
		accessClause = " WHERE library_id IN (SELECT library_id FROM library_access WHERE user_id = ?)"
		args = append(args, userID)
	}

	type row struct {
		summary contentSummary
		added   string
	}
	collected := make([]row, 0, limit*3)

	bookQuery := `SELECT id FROM books` + accessClause + ` ORDER BY added_at DESC LIMIT ?`
	bookArgs := append(append([]any{}, args...), limit)
	if err := s.collectIDs(bookQuery, bookArgs, func(id string) {
		if summary, ok := s.bookSummary(userID, isAdmin, id, nil); ok {
			collected = append(collected, row{summary: summary, added: summary.AddedAt})
		}
	}); err != nil {
		return nil, err
	}

	mangaQuery := `SELECT id FROM manga_series` + accessClause + ` ORDER BY added_at DESC LIMIT ?`
	if err := s.collectIDs(mangaQuery, bookArgs, func(id string) {
		if summary, ok := s.mangaSummary(userID, isAdmin, id, nil); ok {
			collected = append(collected, row{summary: summary, added: summary.AddedAt})
		}
	}); err != nil {
		return nil, err
	}

	paperQuery := `SELECT id FROM papers` + accessClause + ` ORDER BY added_at DESC LIMIT ?`
	if err := s.collectIDs(paperQuery, bookArgs, func(id string) {
		if summary, ok := s.paperSummary(userID, isAdmin, id, nil); ok {
			collected = append(collected, row{summary: summary, added: summary.AddedAt})
		}
	}); err != nil {
		return nil, err
	}

	for i := 0; i < len(collected); i++ {
		for j := i + 1; j < len(collected); j++ {
			if collected[j].added > collected[i].added {
				collected[i], collected[j] = collected[j], collected[i]
			}
		}
	}
	if len(collected) > limit {
		collected = collected[:limit]
	}
	items := make([]contentSummary, 0, len(collected))
	for _, item := range collected {
		items = append(items, item.summary)
	}
	return items, nil
}

func (s *Server) collectIDs(query string, args []any, visit func(string)) error {
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			visit(id)
		}
	}
	return rows.Err()
}

func (s *Server) dashboardCounts(userID string, isAdmin bool) (map[string]int, int, int, error) {
	totals := map[string]int{"book": 0, "manga": 0, "paper": 0}
	count := func(table string) (int, error) {
		query := "SELECT COUNT(*) FROM " + table
		args := []any{}
		if !isAdmin {
			query += " WHERE library_id IN (SELECT library_id FROM library_access WHERE user_id = ?)"
			args = append(args, userID)
		}
		var n int
		err := s.db.QueryRow(query, args...).Scan(&n)
		return n, err
	}
	var err error
	if totals["book"], err = count("books"); err != nil {
		return nil, 0, 0, err
	}
	if totals["manga"], err = count("manga_series"); err != nil {
		return nil, 0, 0, err
	}
	if totals["paper"], err = count("papers"); err != nil {
		return nil, 0, 0, err
	}

	var active, finished sql.NullInt64
	_ = s.db.QueryRow(
		`SELECT
			SUM(CASE WHEN is_finished = 0 AND (progress > 0 OR COALESCE(position,'') != '') THEN 1 ELSE 0 END),
			SUM(CASE WHEN is_finished = 1 THEN 1 ELSE 0 END)
		 FROM reading_progress WHERE user_id = ?`,
		userID,
	).Scan(&active, &finished)
	return totals, int(active.Int64), int(finished.Int64), nil
}

func (s *Server) enrichSearchResults(userID string, isAdmin bool, results []search.SearchResult) []contentSummary {
	summaries := make([]contentSummary, 0, len(results))
	for _, result := range results {
		var summary contentSummary
		var ok bool
		switch result.Type {
		case "book":
			summary, ok = s.bookSummary(userID, isAdmin, result.ID, s.lookupProgress(userID, "book", result.ID))
		case "manga":
			summary, ok = s.mangaSummary(userID, isAdmin, result.ID, s.lookupProgress(userID, "manga", result.ID))
		case "paper":
			summary, ok = s.paperSummary(userID, isAdmin, result.ID, s.lookupProgress(userID, "paper", result.ID))
		}
		if !ok {
			summaries = append(summaries, contentSummary{
				ID:         result.ID,
				Type:       result.Type,
				Title:      result.ID,
				Score:      result.Score,
				DetailHref: detailHrefForType(result.Type, result.ID),
				ResumeHref: detailHrefForType(result.Type, result.ID),
			})
			continue
		}
		summary.Score = result.Score
		summaries = append(summaries, summary)
	}
	return summaries
}

func (s *Server) lookupProgress(userID, contentType, contentID string) *model.ReadingProgress {
	var progress model.ReadingProgress
	err := s.db.QueryRow(
		`SELECT id, user_id, content_type, content_id, progress, position, is_finished, started_at, finished_at, updated_at
		 FROM reading_progress WHERE user_id = ? AND content_type = ? AND content_id = ?`,
		userID, contentType, contentID,
	).Scan(&progress.ID, &progress.UserID, &progress.ContentType, &progress.ContentID, &progress.Progress, &progress.Position, &progress.IsFinished, &progress.StartedAt, &progress.FinishedAt, &progress.UpdatedAt)
	if err != nil {
		return nil
	}
	return &progress
}

func detailHrefForType(contentType, id string) string {
	switch contentType {
	case "book":
		return "/books/" + id
	case "manga":
		return "/manga/" + id
	case "paper":
		return "/papers/" + id
	default:
		return "/"
	}
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func yearLabel(year int) string {
	if year <= 0 {
		return ""
	}
	return strconv.Itoa(year)
}
