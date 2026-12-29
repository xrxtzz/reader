-- +goose Up

CREATE TABLE library_sources (
    id            TEXT PRIMARY KEY,
    library_id    TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    path          TEXT NOT NULL,
    mode          TEXT NOT NULL DEFAULT 'watch_folder',
    writable      INTEGER NOT NULL DEFAULT 0,
    import_policy TEXT NOT NULL DEFAULT 'reference',
    watch_enabled INTEGER NOT NULL DEFAULT 1,
    is_primary    INTEGER NOT NULL DEFAULT 0,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_library_sources_path ON library_sources(path);
CREATE INDEX idx_library_sources_library ON library_sources(library_id, is_primary DESC, created_at ASC);

INSERT OR IGNORE INTO library_sources (
    id, library_id, path, mode, writable, import_policy, watch_enabled, is_primary, created_at, updated_at
)
SELECT
    id || ':primary',
    id,
    path,
    'watch_folder',
    writable,
    import_policy,
    CASE WHEN scan_mode = 'auto' THEN 1 ELSE 0 END,
    1,
    created_at,
    created_at
FROM libraries;

-- +goose Down
DROP TABLE IF EXISTS library_sources;
