-- +goose Up

ALTER TABLE libraries ADD COLUMN writable INTEGER NOT NULL DEFAULT 0;
ALTER TABLE libraries ADD COLUMN import_policy TEXT NOT NULL DEFAULT 'reference';

CREATE TABLE jobs (
    id          TEXT PRIMARY KEY,
    type        TEXT NOT NULL,
    status      TEXT NOT NULL,
    resource_id TEXT,
    library_id  TEXT,
    message     TEXT,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (library_id) REFERENCES libraries(id) ON DELETE CASCADE
);

CREATE INDEX idx_jobs_type_status ON jobs(type, status);
CREATE INDEX idx_jobs_library ON jobs(library_id, created_at DESC);
