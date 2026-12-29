package server

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/xrxtzz/reader/internal/auth"
)

var contentTables = map[string]string{
	"book":  "books",
	"manga": "manga_series",
	"paper": "papers",
}

func contentLibraryID(database *sql.DB, contentType, contentID string) (string, error) {
	table, ok := contentTables[contentType]
	if !ok {
		return "", sql.ErrNoRows
	}
	var libraryID string
	err := database.QueryRow("SELECT library_id FROM "+table+" WHERE id = ?", contentID).Scan(&libraryID)
	return libraryID, err
}

// readingContentLibraryID also accepts a manga chapter ID, because legacy
// reading records may use content_type "manga" for either series or chapter.
func readingContentLibraryID(database *sql.DB, contentType, contentID string) (string, error) {
	libraryID, err := contentLibraryID(database, contentType, contentID)
	if contentType == "manga" && errors.Is(err, sql.ErrNoRows) {
		err = database.QueryRow(
			"SELECT s.library_id FROM manga_chapters c JOIN manga_series s ON s.id = c.series_id WHERE c.id = ?",
			contentID,
		).Scan(&libraryID)
	}
	return libraryID, err
}

func (s *Server) claimsCanAccessLibrary(claims *auth.Claims, libraryID string) bool {
	return claims.Role == "admin" || s.userCanAccessLibrary(claims.UserID, libraryID)
}

func (s *Server) requireContentAccess(w http.ResponseWriter, r *http.Request, contentType, contentID string) bool {
	return s.requireAccessWith(w, r, contentType, contentID, contentLibraryID)
}

func (s *Server) requireReadingContentAccess(w http.ResponseWriter, r *http.Request, contentType, contentID string) bool {
	return s.requireAccessWith(w, r, contentType, contentID, readingContentLibraryID)
}

func (s *Server) requireAccessWith(w http.ResponseWriter, r *http.Request, contentType, contentID string, lookup func(*sql.DB, string, string) (string, error)) bool {
	if _, ok := contentTables[contentType]; !ok {
		writeJSON(w, http.StatusBadRequest, errorResponse{"invalid content type"})
		return false
	}
	libraryID, err := lookup(s.db, contentType, contentID)
	if errors.Is(err, sql.ErrNoRows) {
		writeJSON(w, http.StatusNotFound, errorResponse{"content not found"})
		return false
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to check content access"})
		return false
	}
	if !s.claimsCanAccessLibrary(auth.UserFromContext(r.Context()), libraryID) {
		writeJSON(w, http.StatusForbidden, errorResponse{"forbidden"})
		return false
	}
	return true
}

func (s *Server) canAccessContent(claims *auth.Claims, contentType, contentID string) (bool, error) {
	libraryID, err := contentLibraryID(s.db, contentType, contentID)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return s.claimsCanAccessLibrary(claims, libraryID), nil
}

// accessibleContentCondition returns a SQL predicate matching content IDs of
// contentType that the user may read.
func accessibleContentCondition(claims *auth.Claims, contentType, idExpression string, includeChapters bool) (string, []interface{}) {
	table := contentTables[contentType]
	var access, chapterAccess string
	var args []interface{}
	if claims.Role != "admin" {
		access = " WHERE " + libraryAccessCondition("library_id")
		chapterAccess = " WHERE " + libraryAccessCondition("s.library_id")
		args = append(args, claims.UserID)
	}
	condition := idExpression + " IN (SELECT id FROM " + table + access + ")"
	if includeChapters && contentType == "manga" {
		condition = "(" + condition + " OR " + idExpression + " IN (SELECT c.id FROM manga_chapters c JOIN manga_series s ON s.id = c.series_id" + chapterAccess + "))"
		if chapterAccess != "" {
			args = append(args, claims.UserID)
		}
	}
	return condition, args
}
