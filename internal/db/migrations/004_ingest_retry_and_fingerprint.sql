-- +goose Up

ALTER TABLE jobs ADD COLUMN retryable INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;
ALTER TABLE jobs ADD COLUMN retry_of_job_id TEXT;
ALTER TABLE jobs ADD COLUMN quarantine_path TEXT;

ALTER TABLE manga_chapters ADD COLUMN file_hash TEXT;

CREATE INDEX idx_jobs_retryable_status ON jobs(retryable, status, created_at DESC);
CREATE INDEX idx_jobs_retry_of ON jobs(retry_of_job_id, created_at DESC);
CREATE INDEX idx_books_fingerprint ON books(library_id, file_hash, file_size);
CREATE INDEX idx_papers_fingerprint ON papers(library_id, file_hash, file_size);
CREATE INDEX idx_manga_chapters_fingerprint ON manga_chapters(file_hash, file_size);
