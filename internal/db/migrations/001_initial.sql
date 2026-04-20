-- +goose Up

CREATE TABLE users (
    id         TEXT PRIMARY KEY,
    username   TEXT NOT NULL UNIQUE,
    email      TEXT,
    password   TEXT NOT NULL,
    role       TEXT NOT NULL DEFAULT 'user',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE libraries (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    type       TEXT NOT NULL CHECK (type IN ('book', 'manga', 'paper')),
    path       TEXT NOT NULL,
    scan_mode  TEXT DEFAULT 'auto',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE library_access (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, library_id)
);

-- Books
CREATE TABLE books (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    author          TEXT,
    publisher       TEXT,
    isbn            TEXT,
    description     TEXT,
    format          TEXT NOT NULL,
    file_path       TEXT NOT NULL UNIQUE,
    file_size       INTEGER,
    file_hash       TEXT,
    cover_path      TEXT,
    page_count      INTEGER,
    publish_date    TEXT,
    language        TEXT,
    metadata_source TEXT,
    metadata_locked INTEGER DEFAULT 0,
    added_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_books_library ON books(library_id);
CREATE INDEX idx_books_isbn ON books(isbn);
CREATE INDEX idx_books_title ON books(title);

-- Manga
CREATE TABLE manga_series (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    title_original  TEXT,
    author          TEXT,
    artist          TEXT,
    description     TEXT,
    status          TEXT,
    cover_path      TEXT,
    bangumi_id      TEXT,
    mal_id          TEXT,
    mangadex_id     TEXT,
    metadata_source TEXT,
    metadata_locked INTEGER DEFAULT 0,
    added_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_manga_series_library ON manga_series(library_id);

CREATE TABLE manga_chapters (
    id             TEXT PRIMARY KEY,
    series_id      TEXT NOT NULL REFERENCES manga_series(id) ON DELETE CASCADE,
    title          TEXT,
    chapter_number REAL,
    volume_number  INTEGER,
    source_type    TEXT NOT NULL CHECK (source_type IN ('zip', 'directory')),
    source_path    TEXT NOT NULL UNIQUE,
    page_count     INTEGER,
    file_size      INTEGER,
    sort_order     INTEGER,
    added_at       DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_manga_chapters_series ON manga_chapters(series_id);

-- Papers
CREATE TABLE papers (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    abstract        TEXT,
    doi             TEXT,
    arxiv_id        TEXT,
    year            INTEGER,
    venue           TEXT,
    file_path       TEXT NOT NULL UNIQUE,
    file_size       INTEGER,
    file_hash       TEXT,
    cover_path      TEXT,
    page_count      INTEGER,
    metadata_source TEXT,
    metadata_locked INTEGER DEFAULT 0,
    added_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_papers_library ON papers(library_id);
CREATE INDEX idx_papers_doi ON papers(doi);

CREATE TABLE paper_authors (
    id          TEXT PRIMARY KEY,
    paper_id    TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    affiliation TEXT,
    position    INTEGER
);

CREATE INDEX idx_paper_authors_paper ON paper_authors(paper_id);

CREATE TABLE paper_citations (
    paper_id          TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    cited_paper_doi   TEXT,
    cited_paper_title TEXT,
    PRIMARY KEY (paper_id, cited_paper_doi)
);

-- Tags
CREATE TABLE tags (
    id   TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

CREATE TABLE book_tags (
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (book_id, tag_id)
);

CREATE TABLE manga_tags (
    series_id TEXT NOT NULL REFERENCES manga_series(id) ON DELETE CASCADE,
    tag_id    TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (series_id, tag_id)
);

CREATE TABLE paper_tags (
    paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    tag_id   TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (paper_id, tag_id)
);

-- Shelves
CREATE TABLE shelves (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    description TEXT,
    is_public   INTEGER DEFAULT 0,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE shelf_items (
    shelf_id     TEXT NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL,
    content_id   TEXT NOT NULL,
    position     INTEGER DEFAULT 0,
    PRIMARY KEY (shelf_id, content_type, content_id)
);

-- Reading progress
CREATE TABLE reading_progress (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL,
    content_id   TEXT NOT NULL,
    progress     REAL DEFAULT 0,
    position     TEXT,
    is_finished  INTEGER DEFAULT 0,
    started_at   DATETIME,
    finished_at  DATETIME,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, content_type, content_id)
);

-- Bookmarks
CREATE TABLE bookmarks (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL,
    content_id   TEXT NOT NULL,
    position     TEXT NOT NULL,
    note         TEXT,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_bookmarks_user_content ON bookmarks(user_id, content_type, content_id);

-- Metadata cache
CREATE TABLE metadata_cache (
    lookup_key TEXT NOT NULL,
    source     TEXT NOT NULL,
    data       TEXT,
    fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (lookup_key, source)
);

-- Refresh tokens
CREATE TABLE refresh_tokens (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- +goose Down
DROP TABLE IF EXISTS refresh_tokens;
DROP TABLE IF EXISTS metadata_cache;
DROP TABLE IF EXISTS bookmarks;
DROP TABLE IF EXISTS reading_progress;
DROP TABLE IF EXISTS shelf_items;
DROP TABLE IF EXISTS shelves;
DROP TABLE IF EXISTS paper_tags;
DROP TABLE IF EXISTS manga_tags;
DROP TABLE IF EXISTS book_tags;
DROP TABLE IF EXISTS tags;
DROP TABLE IF EXISTS paper_citations;
DROP TABLE IF EXISTS paper_authors;
DROP TABLE IF EXISTS papers;
DROP TABLE IF EXISTS manga_chapters;
DROP TABLE IF EXISTS manga_series;
DROP TABLE IF EXISTS books;
DROP TABLE IF EXISTS library_access;
DROP TABLE IF EXISTS libraries;
DROP TABLE IF EXISTS users;
