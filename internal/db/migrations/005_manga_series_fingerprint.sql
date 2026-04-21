-- +goose Up

ALTER TABLE manga_series ADD COLUMN source_path TEXT;
ALTER TABLE manga_series ADD COLUMN file_size INTEGER;
ALTER TABLE manga_series ADD COLUMN file_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_manga_series_source_path ON manga_series(source_path);
CREATE INDEX IF NOT EXISTS idx_manga_series_fingerprint ON manga_series(library_id, file_hash, file_size);
