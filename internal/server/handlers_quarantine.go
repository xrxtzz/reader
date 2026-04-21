package server

import (
	"io/fs"
	"net/http"
	"os"
	"path/filepath"

	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/model"
)

type quarantineEntryResponse struct {
	JobID          string        `json:"job_id"`
	JobType        model.JobType `json:"job_type"`
	LibraryID      string        `json:"library_id,omitempty"`
	LibraryName    string        `json:"library_name,omitempty"`
	SourcePath     string        `json:"source_path,omitempty"`
	TargetPath     string        `json:"target_path,omitempty"`
	QuarantinePath string        `json:"quarantine_path"`
	Message        string        `json:"message,omitempty"`
	ErrorCode      string        `json:"error_code,omitempty"`
	Retryable      bool          `json:"retryable"`
	Attempt        int           `json:"attempt"`
	Exists         bool          `json:"exists"`
	IsDirectory    bool          `json:"is_directory"`
	SizeBytes      int64         `json:"size_bytes,omitempty"`
	FileCount      int           `json:"file_count,omitempty"`
	CreatedAt      db.Time       `json:"created_at"`
	UpdatedAt      db.Time       `json:"updated_at"`
}

func (s *Server) handleListQuarantineEntries(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	if claims.Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return
	}

	query := `SELECT
			j.id,
			j.type,
			COALESCE(j.library_id, ''),
			COALESCE(l.name, ''),
			COALESCE(j.source_path, ''),
			COALESCE(j.target_path, ''),
			COALESCE(j.quarantine_path, ''),
			COALESCE(j.message, ''),
			COALESCE(j.error_code, ''),
			COALESCE(j.retryable, 0),
			COALESCE(j.attempt, 1),
			j.created_at,
			j.updated_at
		FROM jobs j
		LEFT JOIN libraries l ON l.id = j.library_id
		WHERE COALESCE(j.quarantine_path, '') != ''`
	args := make([]any, 0, 1)
	if libraryID := r.URL.Query().Get("library_id"); libraryID != "" {
		query += " AND j.library_id = ?"
		args = append(args, libraryID)
	}
	query += " ORDER BY j.updated_at DESC"

	rows, err := s.db.Query(query, args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list quarantine entries"})
		return
	}
	defer rows.Close()

	entries := make([]quarantineEntryResponse, 0)
	for rows.Next() {
		var entry quarantineEntryResponse
		if err := rows.Scan(
			&entry.JobID,
			&entry.JobType,
			&entry.LibraryID,
			&entry.LibraryName,
			&entry.SourcePath,
			&entry.TargetPath,
			&entry.QuarantinePath,
			&entry.Message,
			&entry.ErrorCode,
			&entry.Retryable,
			&entry.Attempt,
			&entry.CreatedAt,
			&entry.UpdatedAt,
		); err != nil {
			writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to scan quarantine entries"})
			return
		}

		entry.Exists, entry.IsDirectory, entry.SizeBytes, entry.FileCount = inspectQuarantinePath(entry.QuarantinePath)
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		writeJSON(w, http.StatusInternalServerError, errorResponse{"failed to list quarantine entries"})
		return
	}

	writeJSON(w, http.StatusOK, entries)
}

func inspectQuarantinePath(path string) (bool, bool, int64, int) {
	info, err := os.Stat(path)
	if err != nil {
		return false, false, 0, 0
	}
	if !info.IsDir() {
		return true, false, info.Size(), 1
	}

	var totalSize int64
	var fileCount int
	err = filepath.WalkDir(path, func(current string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		fileInfo, err := entry.Info()
		if err != nil {
			return err
		}
		totalSize += fileInfo.Size()
		fileCount++
		return nil
	})
	if err != nil {
		return true, true, totalSize, fileCount
	}

	return true, true, totalSize, fileCount
}
