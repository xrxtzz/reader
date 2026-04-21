-- +goose Up

ALTER TABLE jobs ADD COLUMN stage TEXT NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN progress REAL NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN source_type TEXT;
ALTER TABLE jobs ADD COLUMN source_path TEXT;
ALTER TABLE jobs ADD COLUMN target_path TEXT;
ALTER TABLE jobs ADD COLUMN error_code TEXT;

CREATE INDEX idx_jobs_source_type ON jobs(source_type, created_at DESC);
