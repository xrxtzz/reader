package model

import "github.com/xrxtzz/reader/internal/db"

type ReadingProgress struct {
	ID          string   `json:"id"`
	UserID      string   `json:"user_id"`
	ContentType string   `json:"content_type"`
	ContentID   string   `json:"content_id"`
	Progress    float64  `json:"progress"`
	Position    string   `json:"position,omitempty"`
	IsFinished  bool     `json:"is_finished"`
	StartedAt   *db.Time `json:"started_at,omitempty"`
	FinishedAt  *db.Time `json:"finished_at,omitempty"`
	UpdatedAt   db.Time  `json:"updated_at"`
}

type Bookmark struct {
	ID          string  `json:"id"`
	UserID      string  `json:"user_id"`
	ContentType string  `json:"content_type"`
	ContentID   string  `json:"content_id"`
	Position    string  `json:"position"`
	Note        string  `json:"note,omitempty"`
	CreatedAt   db.Time `json:"created_at"`
}
