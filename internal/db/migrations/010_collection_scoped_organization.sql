-- +goose Up

CREATE VIEW catalog_items AS
    SELECT 'book' AS item_type, id AS item_id, library_id, title, COALESCE(author, '') AS primary_text,
           COALESCE(publisher, '') AS secondary_text, cover_path IS NOT NULL AS has_cover, added_at, updated_at
    FROM books
    UNION ALL
    SELECT 'manga', id, library_id, title, COALESCE(NULLIF(author, ''), artist, ''),
           COALESCE(status, ''), cover_path IS NOT NULL, added_at, updated_at
    FROM manga_series
    UNION ALL
    SELECT 'paper', p.id, p.library_id, p.title,
           COALESCE((SELECT group_concat(a.name, ', ') FROM (SELECT name FROM paper_authors WHERE paper_id = p.id ORDER BY position) a), ''),
           TRIM(COALESCE(p.venue, '') || ' ' || COALESCE(CAST(NULLIF(p.year, 0) AS TEXT), '')),
           p.cover_path IS NOT NULL, p.added_at, p.updated_at
    FROM papers p;

CREATE TABLE organization_migrations (
    kind        TEXT NOT NULL CHECK (kind IN ('shelf', 'tag')),
    legacy_id   TEXT NOT NULL,
    target_id   TEXT NOT NULL,
    library_id  TEXT,
    status      TEXT NOT NULL,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (kind, legacy_id, target_id)
);

CREATE TABLE organization_orphans (
    kind          TEXT NOT NULL CHECK (kind IN ('shelf', 'tag')),
    legacy_id     TEXT NOT NULL,
    content_type  TEXT NOT NULL,
    content_id    TEXT NOT NULL,
    position      INTEGER NOT NULL DEFAULT 0,
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Shelves

INSERT INTO organization_orphans (kind, legacy_id, content_type, content_id, position)
SELECT 'shelf', si.shelf_id, si.content_type, si.content_id, COALESCE(si.position, 0)
FROM shelf_items si
WHERE NOT EXISTS (SELECT 1 FROM catalog_items c WHERE c.item_type = si.content_type AND c.item_id = si.content_id);

CREATE TEMP TABLE shelf_migration_items AS
SELECT si.shelf_id, c.library_id, si.content_type, si.content_id, COALESCE(si.position, 0) AS position
FROM shelf_items si
JOIN catalog_items c ON c.item_type = si.content_type AND c.item_id = si.content_id;

CREATE TEMP TABLE shelf_migration_groups AS
SELECT g.shelf_id, g.library_id, l.name AS library_name,
       ROW_NUMBER() OVER (PARTITION BY g.shelf_id ORDER BY g.first_position, g.library_id) AS grp,
       CASE WHEN ROW_NUMBER() OVER (PARTITION BY g.shelf_id ORDER BY g.first_position, g.library_id) = 1
            THEN g.shelf_id ELSE lower(hex(randomblob(16))) END AS target_id,
       CASE WHEN u.role = 'admin'
              OR COALESCE(l.visibility, 'public') = 'public'
              OR EXISTS (SELECT 1 FROM library_access la WHERE la.user_id = s.user_id AND la.library_id = g.library_id)
            THEN 'active' ELSE 'access_conflict' END AS status
FROM (SELECT shelf_id, library_id, MIN(position) AS first_position FROM shelf_migration_items GROUP BY shelf_id, library_id) g
JOIN shelves s ON s.id = g.shelf_id
JOIN users u ON u.id = s.user_id
JOIN libraries l ON l.id = g.library_id;

CREATE TABLE shelves_new (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    library_id       TEXT REFERENCES libraries(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    description      TEXT NOT NULL DEFAULT '',
    visibility       TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'collection_members')),
    migration_status TEXT NOT NULL DEFAULT 'active' CHECK (migration_status IN ('active', 'needs_owner_choice', 'access_conflict')),
    created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((migration_status = 'needs_owner_choice') = (library_id IS NULL))
);

INSERT INTO shelves_new (id, user_id, library_id, name, description, visibility, migration_status, created_at, updated_at)
SELECT g.target_id, s.user_id, g.library_id,
       CASE WHEN g.grp = 1 THEN s.name ELSE s.name || ' (' || g.library_name || ')' END,
       COALESCE(s.description, ''),
       CASE WHEN s.is_public = 1 THEN 'collection_members' ELSE 'private' END,
       g.status,
       COALESCE(s.created_at, CURRENT_TIMESTAMP), COALESCE(s.created_at, CURRENT_TIMESTAMP)
FROM shelf_migration_groups g JOIN shelves s ON s.id = g.shelf_id;

INSERT INTO shelves_new (id, user_id, library_id, name, description, visibility, migration_status, created_at, updated_at)
SELECT s.id, s.user_id, NULL, s.name, COALESCE(s.description, ''),
       CASE WHEN s.is_public = 1 THEN 'collection_members' ELSE 'private' END,
       'needs_owner_choice',
       COALESCE(s.created_at, CURRENT_TIMESTAMP), COALESCE(s.created_at, CURRENT_TIMESTAMP)
FROM shelves s
WHERE NOT EXISTS (SELECT 1 FROM shelf_migration_groups g WHERE g.shelf_id = s.id);

CREATE TEMP TABLE shelf_items_copy AS
SELECT g.target_id AS shelf_id, i.content_type, i.content_id,
       ROW_NUMBER() OVER (PARTITION BY g.target_id ORDER BY i.position, i.content_type, i.content_id) AS position,
       COALESCE(s.created_at, CURRENT_TIMESTAMP) AS added_at
FROM shelf_migration_items i
JOIN shelf_migration_groups g ON g.shelf_id = i.shelf_id AND g.library_id = i.library_id
JOIN shelves s ON s.id = i.shelf_id;

INSERT INTO organization_migrations (kind, legacy_id, target_id, library_id, status)
SELECT 'shelf', shelf_id, target_id, library_id,
       CASE WHEN status <> 'active' THEN status WHEN grp > 1 THEN 'split' ELSE 'migrated' END
FROM shelf_migration_groups;

INSERT INTO organization_migrations (kind, legacy_id, target_id, library_id, status)
SELECT 'shelf', id, id, NULL, 'needs_owner_choice' FROM shelves_new WHERE migration_status = 'needs_owner_choice';

DROP TABLE shelf_items;
DROP TABLE shelves;
ALTER TABLE shelves_new RENAME TO shelves;
CREATE INDEX idx_shelves_library_user ON shelves(library_id, user_id);

CREATE TABLE shelf_items (
    shelf_id     TEXT NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL CHECK (content_type IN ('book', 'manga', 'paper')),
    content_id   TEXT NOT NULL,
    position     INTEGER NOT NULL,
    added_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (shelf_id, content_type, content_id)
);
CREATE INDEX idx_shelf_items_content ON shelf_items(content_type, content_id);

INSERT INTO shelf_items (shelf_id, content_type, content_id, position, added_at)
SELECT shelf_id, content_type, content_id, position, added_at FROM shelf_items_copy;

DROP TABLE shelf_items_copy;
DROP TABLE shelf_migration_groups;
DROP TABLE shelf_migration_items;

-- Tags

CREATE TEMP TABLE tag_migration_items AS
SELECT tag_id, 'book' AS content_type, book_id AS content_id FROM book_tags
UNION ALL SELECT tag_id, 'manga', series_id FROM manga_tags
UNION ALL SELECT tag_id, 'paper', paper_id FROM paper_tags;

INSERT INTO organization_orphans (kind, legacy_id, content_type, content_id)
SELECT 'tag', t.tag_id, t.content_type, t.content_id
FROM tag_migration_items t
WHERE NOT EXISTS (SELECT 1 FROM catalog_items c WHERE c.item_type = t.content_type AND c.item_id = t.content_id);

CREATE TEMP TABLE tag_migration_groups AS
SELECT g.tag_id, g.library_id,
       ROW_NUMBER() OVER (PARTITION BY g.tag_id ORDER BY g.library_id) AS grp,
       CASE WHEN ROW_NUMBER() OVER (PARTITION BY g.tag_id ORDER BY g.library_id) = 1
            THEN g.tag_id ELSE lower(hex(randomblob(16))) END AS target_id
FROM (SELECT DISTINCT t.tag_id, c.library_id FROM tag_migration_items t
      JOIN catalog_items c ON c.item_type = t.content_type AND c.item_id = t.content_id) g
JOIN tags ON tags.id = g.tag_id;

CREATE TABLE tags_new (
    id               TEXT PRIMARY KEY,
    library_id       TEXT REFERENCES libraries(id) ON DELETE CASCADE,
    scope            TEXT CHECK (scope IN ('personal', 'collection_shared')),
    owner_user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    normalized_name  TEXT NOT NULL,
    migration_status TEXT NOT NULL DEFAULT 'active' CHECK (migration_status IN ('active', 'needs_scope_choice')),
    created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (migration_status = 'needs_scope_choice' AND library_id IS NULL AND scope IS NULL AND owner_user_id IS NULL)
        OR (migration_status = 'active' AND library_id IS NOT NULL AND scope IS NOT NULL AND (
            (scope = 'personal' AND owner_user_id IS NOT NULL)
            OR (scope = 'collection_shared' AND owner_user_id IS NULL)))
    )
);

CREATE TEMP TABLE tag_migration_candidates AS
SELECT g.target_id, g.library_id, t.name, lower(trim(t.name)) AS normalized,
       ROW_NUMBER() OVER (PARTITION BY g.library_id, lower(trim(t.name)) ORDER BY t.name, t.id) AS dup
FROM tag_migration_groups g JOIN tags t ON t.id = g.tag_id;

CREATE TEMP TABLE tag_reserved_names AS
SELECT library_id, normalized
FROM tag_migration_candidates
WHERE dup = 1;

CREATE TEMP TABLE tag_rename_suffix AS
WITH RECURSIVE suffix(n) AS (
    SELECT 2
    UNION ALL
    SELECT n + 1 FROM suffix WHERE n < 100000
)
SELECT c.target_id, MIN(suffix.n) AS n
FROM tag_migration_candidates c
JOIN suffix
WHERE c.dup > 1
  AND NOT EXISTS (
      SELECT 1 FROM tag_reserved_names r
      WHERE r.library_id = c.library_id
        AND r.normalized = c.normalized || ' (' || suffix.n || ')'
  )
GROUP BY c.target_id;

INSERT INTO tags_new (id, library_id, scope, owner_user_id, name, normalized_name)
SELECT c.target_id, c.library_id, 'collection_shared', NULL,
       CASE WHEN s.n IS NULL THEN c.name ELSE c.name || ' (' || s.n || ')' END,
       CASE WHEN s.n IS NULL THEN c.normalized ELSE c.normalized || ' (' || s.n || ')' END
FROM tag_migration_candidates c
LEFT JOIN tag_rename_suffix s ON s.target_id = c.target_id;

DROP TABLE tag_rename_suffix;
DROP TABLE tag_reserved_names;
DROP TABLE tag_migration_candidates;

INSERT INTO tags_new (id, name, normalized_name, migration_status)
SELECT t.id, t.name, lower(trim(t.name)), 'needs_scope_choice'
FROM tags t
WHERE NOT EXISTS (SELECT 1 FROM tag_migration_groups g WHERE g.tag_id = t.id);

CREATE TEMP TABLE tag_assignments_copy AS
SELECT g.target_id AS tag_id, t.content_type, t.content_id
FROM tag_migration_items t
JOIN catalog_items c ON c.item_type = t.content_type AND c.item_id = t.content_id
JOIN tag_migration_groups g ON g.tag_id = t.tag_id AND g.library_id = c.library_id;

INSERT INTO organization_migrations (kind, legacy_id, target_id, library_id, status)
SELECT 'tag', tag_id, target_id, library_id, CASE WHEN grp > 1 THEN 'split' ELSE 'migrated' END
FROM tag_migration_groups;

INSERT INTO organization_migrations (kind, legacy_id, target_id, library_id, status)
SELECT 'tag', id, id, NULL, 'needs_scope_choice' FROM tags_new WHERE migration_status = 'needs_scope_choice';

DROP TABLE book_tags;
DROP TABLE manga_tags;
DROP TABLE paper_tags;
DROP TABLE tags;
ALTER TABLE tags_new RENAME TO tags;

CREATE UNIQUE INDEX idx_tags_shared_name ON tags(library_id, normalized_name) WHERE scope = 'collection_shared';
CREATE UNIQUE INDEX idx_tags_personal_name ON tags(library_id, owner_user_id, normalized_name) WHERE scope = 'personal';

CREATE TABLE tag_assignments (
    tag_id       TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL CHECK (content_type IN ('book', 'manga', 'paper')),
    content_id   TEXT NOT NULL,
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (tag_id, content_type, content_id)
);
CREATE INDEX idx_tag_assignments_content ON tag_assignments(content_type, content_id);

INSERT INTO tag_assignments (tag_id, content_type, content_id)
SELECT tag_id, content_type, content_id FROM tag_assignments_copy;

DROP TABLE tag_assignments_copy;
DROP TABLE tag_migration_groups;
DROP TABLE tag_migration_items;

-- Enforce Collection membership and clean up relations at the storage layer.

-- +goose StatementBegin
CREATE TRIGGER shelf_items_same_collection BEFORE INSERT ON shelf_items
WHEN NOT EXISTS (
    SELECT 1 FROM shelves s JOIN catalog_items c
      ON c.item_type = NEW.content_type AND c.item_id = NEW.content_id AND c.library_id = s.library_id
    WHERE s.id = NEW.shelf_id AND s.migration_status = 'active')
BEGIN
    SELECT RAISE(ABORT, 'shelf item must belong to the shelf collection');
END;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TRIGGER tag_assignments_same_collection BEFORE INSERT ON tag_assignments
WHEN NOT EXISTS (
    SELECT 1 FROM tags t JOIN catalog_items c
      ON c.item_type = NEW.content_type AND c.item_id = NEW.content_id AND c.library_id = t.library_id
    WHERE t.id = NEW.tag_id AND t.migration_status = 'active')
BEGIN
    SELECT RAISE(ABORT, 'tag assignment must belong to the tag collection');
END;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TRIGGER books_delete_organization AFTER DELETE ON books
BEGIN
    DELETE FROM shelf_items WHERE content_type = 'book' AND content_id = OLD.id;
    DELETE FROM tag_assignments WHERE content_type = 'book' AND content_id = OLD.id;
END;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TRIGGER manga_series_delete_organization AFTER DELETE ON manga_series
BEGIN
    DELETE FROM shelf_items WHERE content_type = 'manga' AND content_id = OLD.id;
    DELETE FROM tag_assignments WHERE content_type = 'manga' AND content_id = OLD.id;
END;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TRIGGER papers_delete_organization AFTER DELETE ON papers
BEGIN
    DELETE FROM shelf_items WHERE content_type = 'paper' AND content_id = OLD.id;
    DELETE FROM tag_assignments WHERE content_type = 'paper' AND content_id = OLD.id;
END;
-- +goose StatementEnd

-- +goose Down

DROP TRIGGER books_delete_organization;
DROP TRIGGER manga_series_delete_organization;
DROP TRIGGER papers_delete_organization;
DROP TRIGGER shelf_items_same_collection;
DROP TRIGGER tag_assignments_same_collection;

CREATE TEMP TABLE down_shelves AS
SELECT id, user_id, name, description, CASE WHEN visibility = 'collection_members' THEN 1 ELSE 0 END AS is_public, created_at FROM shelves;
CREATE TEMP TABLE down_shelf_items AS SELECT shelf_id, content_type, content_id, position FROM shelf_items;
DROP TABLE shelf_items;
DROP TABLE shelves;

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
INSERT INTO shelves SELECT id, user_id, name, description, is_public, created_at FROM down_shelves;
INSERT INTO shelf_items SELECT shelf_id, content_type, content_id, position FROM down_shelf_items;
INSERT OR IGNORE INTO shelf_items
SELECT o.legacy_id, o.content_type, o.content_id, o.position FROM organization_orphans o
JOIN shelves s ON s.id = o.legacy_id WHERE o.kind = 'shelf';
DROP TABLE down_shelves;
DROP TABLE down_shelf_items;

-- Personal tags are dropped on rollback so they never become instance-wide.
CREATE TEMP TABLE down_tags AS
SELECT id, CASE WHEN ROW_NUMBER() OVER (PARTITION BY name ORDER BY id) = 1 THEN name ELSE name || ' (' || id || ')' END AS name
FROM tags WHERE scope IS NULL OR scope = 'collection_shared';
CREATE TEMP TABLE down_tag_assignments AS
SELECT a.tag_id, a.content_type, a.content_id FROM tag_assignments a JOIN down_tags d ON d.id = a.tag_id;
DROP TABLE tag_assignments;
DROP TABLE tags;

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
INSERT INTO tags SELECT id, name FROM down_tags;
INSERT INTO book_tags SELECT content_id, tag_id FROM down_tag_assignments WHERE content_type = 'book';
INSERT INTO manga_tags SELECT content_id, tag_id FROM down_tag_assignments WHERE content_type = 'manga';
INSERT INTO paper_tags SELECT content_id, tag_id FROM down_tag_assignments WHERE content_type = 'paper';
DROP TABLE down_tags;
DROP TABLE down_tag_assignments;

DROP TABLE organization_orphans;
DROP TABLE organization_migrations;
DROP VIEW catalog_items;
