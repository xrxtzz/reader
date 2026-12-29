package server

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
)

const (
	shelfPrivate        = "private"
	shelfMembers        = "collection_members"
	tagPersonal         = "personal"
	tagShared           = "collection_shared"
	maxOrganizationName = 120
)

type catalogItemRef struct {
	Type string `json:"type"`
	ID   string `json:"id"`
}

type shelfResource struct {
	ID           string  `json:"id"`
	CollectionID string  `json:"collection_id"`
	OwnerUserID  string  `json:"owner_user_id"`
	Name         string  `json:"name"`
	Description  string  `json:"description,omitempty"`
	Visibility   string  `json:"visibility"`
	ItemCount    int     `json:"item_count"`
	CreatedAt    db.Time `json:"created_at"`
	UpdatedAt    db.Time `json:"updated_at"`
}

type tagResource struct {
	ID           string  `json:"id"`
	CollectionID string  `json:"collection_id"`
	Scope        string  `json:"scope"`
	OwnerUserID  string  `json:"owner_user_id,omitempty"`
	Name         string  `json:"name"`
	CreatedAt    db.Time `json:"created_at"`
	UpdatedAt    db.Time `json:"updated_at"`
}

type tagRef struct {
	ID           string `json:"id"`
	CollectionID string `json:"collection_id"`
	Scope        string `json:"scope"`
	Name         string `json:"name"`
}

type shelfRef struct {
	ID           string `json:"id"`
	CollectionID string `json:"collection_id"`
	OwnerUserID  string `json:"owner_user_id"`
	Name         string `json:"name"`
}

type organizationSummary struct {
	Tags    []tagRef   `json:"tags"`
	Shelves []shelfRef `json:"shelves"`
}

type orgError struct {
	status  int
	code    string
	message string
}

func (e *orgError) Error() string { return e.message }

func orgFail(status int, code, message string) error {
	return &orgError{status: status, code: code, message: message}
}

func badRequest(message string) error {
	return orgFail(http.StatusBadRequest, "invalid_request", message)
}
func notFound(what string) error     { return orgFail(http.StatusNotFound, "not_found", what+" not found") }
func forbidden(message string) error { return orgFail(http.StatusForbidden, "forbidden", message) }

func asOrgError(err error) *orgError {
	var oe *orgError
	if errors.As(err, &oe) {
		return oe
	}
	return &orgError{status: http.StatusInternalServerError, code: "internal_error", message: "organization request failed"}
}

func cleanOrganizationName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", badRequest("name is required")
	}
	if len([]rune(name)) > maxOrganizationName {
		return "", badRequest("name is too long")
	}
	return name, nil
}

// normalizeTagName mirrors the SQL lower(trim(name)) used by the migration.
func normalizeTagName(name string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + ('a' - 'A')
		}
		return r
	}, strings.Trim(name, " "))
}

func (s *Server) requireCollection(claims *auth.Claims, collectionID string) error {
	var exists int
	err := s.db.QueryRow("SELECT 1 FROM libraries WHERE id = ?", collectionID).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return notFound("collection")
	}
	if err != nil {
		return err
	}
	if !s.claimsCanAccessLibrary(claims, collectionID) {
		return forbidden("no access to this collection")
	}
	return nil
}

func (s *Server) requireCollectionItem(claims *auth.Claims, collectionID string, item catalogItemRef) error {
	if _, ok := contentTables[item.Type]; !ok || item.ID == "" {
		return badRequest("item must have a valid type and id")
	}
	libraryID, err := contentLibraryID(s.db, item.Type, item.ID)
	if errors.Is(err, sql.ErrNoRows) {
		return notFound("item")
	}
	if err != nil {
		return err
	}
	if libraryID != collectionID {
		if !s.claimsCanAccessLibrary(claims, libraryID) {
			return notFound("item")
		}
		return orgFail(http.StatusUnprocessableEntity, "cross_collection_item", "item belongs to another collection")
	}
	return nil
}

func collectionAccessFilter(claims *auth.Claims, column string) (string, []any) {
	if claims.Role == "admin" {
		return "1 = 1", nil
	}
	return libraryAccessCondition(column), []any{claims.UserID}
}

func queryAll[T any](database *sql.DB, query string, args []any, scan func(*sql.Rows) (T, error)) ([]T, error) {
	rows, err := database.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		v, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *Server) inTx(fn func(*sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		_ = tx.Rollback()
		return err
	}
	return tx.Commit()
}

// Shelves

const shelfSelect = `SELECT s.id, s.library_id, s.user_id, s.name, s.description, s.visibility, s.created_at, s.updated_at,
	(SELECT COUNT(*) FROM shelf_items si WHERE si.shelf_id = s.id)
	FROM shelves s WHERE s.migration_status = 'active' AND (s.user_id = ? OR s.visibility = 'collection_members')`

func scanShelf(rows *sql.Rows) (shelfResource, error) {
	var sh shelfResource
	err := rows.Scan(&sh.ID, &sh.CollectionID, &sh.OwnerUserID, &sh.Name, &sh.Description, &sh.Visibility, &sh.CreatedAt, &sh.UpdatedAt, &sh.ItemCount)
	return sh, err
}

func (s *Server) listShelves(claims *auth.Claims, collectionID string) ([]shelfResource, error) {
	query := shelfSelect
	args := []any{claims.UserID}
	access, accessArgs := collectionAccessFilter(claims, "s.library_id")
	query += " AND " + access
	args = append(args, accessArgs...)
	if collectionID != "" {
		query += " AND s.library_id = ?"
		args = append(args, collectionID)
	}
	return queryAll(s.db, query+" ORDER BY s.created_at DESC, s.name, s.id", args, scanShelf)
}

func (s *Server) getShelf(claims *auth.Claims, collectionID, id string) (shelfResource, error) {
	shelves, err := queryAll(s.db, shelfSelect+" AND s.id = ?", []any{claims.UserID, id}, scanShelf)
	if err != nil {
		return shelfResource{}, err
	}
	if len(shelves) == 0 || (collectionID != "" && shelves[0].CollectionID != collectionID) {
		return shelfResource{}, notFound("shelf")
	}
	if !s.claimsCanAccessLibrary(claims, shelves[0].CollectionID) {
		return shelfResource{}, forbidden("no access to this collection")
	}
	return shelves[0], nil
}

func (s *Server) ownedShelf(claims *auth.Claims, collectionID, id string) (shelfResource, error) {
	sh, err := s.getShelf(claims, collectionID, id)
	if err != nil {
		return sh, err
	}
	if sh.OwnerUserID != claims.UserID {
		return sh, forbidden("only the shelf owner can change it")
	}
	return sh, nil
}

func validShelfVisibility(v string) bool { return v == shelfPrivate || v == shelfMembers }

func (s *Server) createShelf(claims *auth.Claims, collectionID, name, description, visibility string) (shelfResource, error) {
	name, err := cleanOrganizationName(name)
	if err != nil {
		return shelfResource{}, err
	}
	if visibility == "" {
		visibility = shelfPrivate
	}
	if !validShelfVisibility(visibility) {
		return shelfResource{}, badRequest("visibility must be private or collection_members")
	}
	id, now := uuid.New().String(), db.Now()
	if _, err := s.db.Exec(`INSERT INTO shelves (id, user_id, library_id, name, description, visibility, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		id, claims.UserID, collectionID, name, strings.TrimSpace(description), visibility, now, now); err != nil {
		return shelfResource{}, err
	}
	return s.getShelf(claims, collectionID, id)
}

func (s *Server) updateShelf(claims *auth.Claims, sh shelfResource, name, description, visibility *string) (shelfResource, error) {
	if name != nil {
		cleaned, err := cleanOrganizationName(*name)
		if err != nil {
			return sh, err
		}
		sh.Name = cleaned
	}
	if description != nil {
		sh.Description = strings.TrimSpace(*description)
	}
	if visibility != nil {
		if !validShelfVisibility(*visibility) {
			return sh, badRequest("visibility must be private or collection_members")
		}
		sh.Visibility = *visibility
	}
	if _, err := s.db.Exec(`UPDATE shelves SET name = ?, description = ?, visibility = ?, updated_at = ? WHERE id = ?`,
		sh.Name, sh.Description, sh.Visibility, db.Now(), sh.ID); err != nil {
		return sh, err
	}
	return s.getShelf(claims, sh.CollectionID, sh.ID)
}

func (s *Server) deleteShelf(sh shelfResource) error {
	_, err := s.db.Exec("DELETE FROM shelves WHERE id = ?", sh.ID)
	return err
}

type shelfItemRow struct {
	ref      catalogItemRef
	position int
	addedAt  db.Time
}

type querier interface {
	Query(string, ...any) (*sql.Rows, error)
}

func shelfItemRows(q querier, shelfID string) ([]shelfItemRow, error) {
	rows, err := q.Query(`SELECT content_type, content_id, position, added_at FROM shelf_items WHERE shelf_id = ? ORDER BY position, content_type, content_id`, shelfID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []shelfItemRow{}
	for rows.Next() {
		var r shelfItemRow
		if err := rows.Scan(&r.ref.Type, &r.ref.ID, &r.position, &r.addedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func writeShelfOrder(tx *sql.Tx, shelfID string, order []catalogItemRef) error {
	for i, item := range order {
		if _, err := tx.Exec(`UPDATE shelf_items SET position = ? WHERE shelf_id = ? AND content_type = ? AND content_id = ?`, i+1, shelfID, item.Type, item.ID); err != nil {
			return err
		}
	}
	_, err := tx.Exec(`UPDATE shelves SET updated_at = ? WHERE id = ?`, db.Now(), shelfID)
	return err
}

// lockShelf takes the SQLite write lock before reading the current order.
func lockShelf(tx *sql.Tx, shelfID string) error {
	_, err := tx.Exec(`UPDATE shelves SET updated_at = updated_at WHERE id = ?`, shelfID)
	return err
}

func (s *Server) addShelfItem(claims *auth.Claims, sh shelfResource, item catalogItemRef, position *int) error {
	if err := s.requireCollectionItem(claims, sh.CollectionID, item); err != nil {
		return err
	}
	if position != nil && *position < 1 {
		return badRequest("position must be at least 1")
	}
	return s.inTx(func(tx *sql.Tx) error {
		if err := lockShelf(tx, sh.ID); err != nil {
			return err
		}
		rows, err := shelfItemRows(tx, sh.ID)
		if err != nil {
			return err
		}
		order := make([]catalogItemRef, 0, len(rows)+1)
		for _, r := range rows {
			if r.ref == item {
				return orgFail(http.StatusConflict, "already_exists", "item is already on this shelf")
			}
			order = append(order, r.ref)
		}
		index := len(order)
		if position != nil && *position <= len(order) {
			index = *position - 1
		}
		if _, err := tx.Exec(`INSERT INTO shelf_items (shelf_id, content_type, content_id, position, added_at) VALUES (?, ?, ?, ?, ?)`,
			sh.ID, item.Type, item.ID, index+1, db.Now()); err != nil {
			return err
		}
		order = append(order[:index], append([]catalogItemRef{item}, order[index:]...)...)
		return writeShelfOrder(tx, sh.ID, order)
	})
}

func (s *Server) removeShelfItem(sh shelfResource, item catalogItemRef) error {
	return s.inTx(func(tx *sql.Tx) error {
		res, err := tx.Exec(`DELETE FROM shelf_items WHERE shelf_id = ? AND content_type = ? AND content_id = ?`, sh.ID, item.Type, item.ID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return notFound("shelf item")
		}
		rows, err := shelfItemRows(tx, sh.ID)
		if err != nil {
			return err
		}
		order := make([]catalogItemRef, len(rows))
		for i, r := range rows {
			order[i] = r.ref
		}
		return writeShelfOrder(tx, sh.ID, order)
	})
}

func (s *Server) reorderShelf(sh shelfResource, order []catalogItemRef) error {
	return s.inTx(func(tx *sql.Tx) error {
		if err := lockShelf(tx, sh.ID); err != nil {
			return err
		}
		rows, err := shelfItemRows(tx, sh.ID)
		if err != nil {
			return err
		}
		remaining := map[catalogItemRef]bool{}
		for _, r := range rows {
			remaining[r.ref] = true
		}
		mismatch := orgFail(http.StatusUnprocessableEntity, "invalid_order", "ordered_items must contain each shelf item exactly once")
		for _, item := range order {
			if !remaining[item] {
				return mismatch
			}
			delete(remaining, item)
		}
		if len(remaining) != 0 {
			return mismatch
		}
		return writeShelfOrder(tx, sh.ID, order)
	})
}

// Tags

const tagSelect = `SELECT t.id, t.library_id, t.scope, COALESCE(t.owner_user_id, ''), t.name, t.created_at, t.updated_at
	FROM tags t WHERE t.migration_status = 'active' AND (t.scope = 'collection_shared' OR t.owner_user_id = ?)`

func scanTag(rows *sql.Rows) (tagResource, error) {
	var t tagResource
	err := rows.Scan(&t.ID, &t.CollectionID, &t.Scope, &t.OwnerUserID, &t.Name, &t.CreatedAt, &t.UpdatedAt)
	return t, err
}

func (s *Server) listTags(claims *auth.Claims, collectionID, scope string) ([]tagResource, error) {
	query := tagSelect
	args := []any{claims.UserID}
	access, accessArgs := collectionAccessFilter(claims, "t.library_id")
	query += " AND " + access
	args = append(args, accessArgs...)
	if collectionID != "" {
		query += " AND t.library_id = ?"
		args = append(args, collectionID)
	}
	if scope != "" {
		if scope != tagPersonal && scope != tagShared {
			return nil, badRequest("scope must be personal or collection_shared")
		}
		query += " AND t.scope = ?"
		args = append(args, scope)
	}
	return queryAll(s.db, query+" ORDER BY t.normalized_name, t.id", args, scanTag)
}

func (s *Server) getTag(claims *auth.Claims, collectionID, id string) (tagResource, error) {
	tags, err := queryAll(s.db, tagSelect+" AND t.id = ?", []any{claims.UserID, id}, scanTag)
	if err != nil {
		return tagResource{}, err
	}
	if len(tags) == 0 || (collectionID != "" && tags[0].CollectionID != collectionID) {
		return tagResource{}, notFound("tag")
	}
	if !s.claimsCanAccessLibrary(claims, tags[0].CollectionID) {
		return tagResource{}, forbidden("no access to this collection")
	}
	return tags[0], nil
}

func canManageTag(claims *auth.Claims, t tagResource) error {
	if t.Scope == tagShared && claims.Role != "admin" {
		return forbidden("only admins can manage collection_shared tags")
	}
	if t.Scope == tagPersonal && t.OwnerUserID != claims.UserID {
		return notFound("tag")
	}
	return nil
}

func (s *Server) createTag(claims *auth.Claims, collectionID, scope, name string) (tagResource, error) {
	name, err := cleanOrganizationName(name)
	if err != nil {
		return tagResource{}, err
	}
	var owner any
	switch scope {
	case tagPersonal:
		owner = claims.UserID
	case tagShared:
		if claims.Role != "admin" {
			return tagResource{}, forbidden("only admins can manage collection_shared tags")
		}
	default:
		return tagResource{}, badRequest("scope must be personal or collection_shared")
	}
	id, now := uuid.New().String(), db.Now()
	_, err = s.db.Exec(`INSERT INTO tags (id, library_id, scope, owner_user_id, name, normalized_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		id, collectionID, scope, owner, name, normalizeTagName(name), now, now)
	if isUniqueViolation(err) {
		return tagResource{}, orgFail(http.StatusConflict, "already_exists", "tag already exists")
	}
	if err != nil {
		return tagResource{}, err
	}
	return s.getTag(claims, collectionID, id)
}

func isUniqueViolation(err error) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed")
}

func (s *Server) deleteTag(claims *auth.Claims, t tagResource) error {
	if err := canManageTag(claims, t); err != nil {
		return err
	}
	_, err := s.db.Exec("DELETE FROM tags WHERE id = ?", t.ID)
	return err
}

func (s *Server) assignTag(claims *auth.Claims, collectionID string, item catalogItemRef, tagID string) (db.Time, error) {
	if err := s.requireCollectionItem(claims, collectionID, item); err != nil {
		return db.Time{}, err
	}
	t, err := s.getTag(claims, "", tagID)
	if err != nil {
		return db.Time{}, err
	}
	if t.CollectionID != collectionID {
		return db.Time{}, orgFail(http.StatusUnprocessableEntity, "cross_collection_item", "tag belongs to another collection")
	}
	if err := canManageTag(claims, t); err != nil {
		return db.Time{}, err
	}
	if _, err := s.db.Exec(`INSERT OR IGNORE INTO tag_assignments (tag_id, content_type, content_id, created_at) VALUES (?, ?, ?, ?)`, tagID, item.Type, item.ID, db.Now()); err != nil {
		return db.Time{}, err
	}
	var created db.Time
	err = s.db.QueryRow(`SELECT created_at FROM tag_assignments WHERE tag_id = ? AND content_type = ? AND content_id = ?`, tagID, item.Type, item.ID).Scan(&created)
	return created, err
}

func (s *Server) unassignTag(claims *auth.Claims, collectionID string, item catalogItemRef, tagID string) error {
	if err := s.requireCollectionItem(claims, collectionID, item); err != nil {
		return err
	}
	t, err := s.getTag(claims, collectionID, tagID)
	if err != nil {
		return err
	}
	if err := canManageTag(claims, t); err != nil {
		return err
	}
	res, err := s.db.Exec(`DELETE FROM tag_assignments WHERE tag_id = ? AND content_type = ? AND content_id = ?`, tagID, item.Type, item.ID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return notFound("tag assignment")
	}
	return nil
}

// itemOrganizations loads the caller's visible organization for items of one collection.
func (s *Server) itemOrganizations(claims *auth.Claims, collectionID string, items []catalogItemRef) (map[catalogItemRef]*organizationSummary, error) {
	out := make(map[catalogItemRef]*organizationSummary, len(items))
	for _, item := range items {
		out[item] = &organizationSummary{Tags: []tagRef{}, Shelves: []shelfRef{}}
	}
	if len(items) == 0 {
		return out, nil
	}
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(items)), ",")
	args := []any{claims.UserID, collectionID}
	for _, item := range items {
		args = append(args, item.ID)
	}

	type tagged struct {
		item catalogItemRef
		tag  tagRef
	}
	tags, err := queryAll(s.db, `SELECT a.content_type, a.content_id, t.id, t.library_id, t.scope, t.name
		FROM tag_assignments a JOIN tags t ON t.id = a.tag_id
		WHERE t.migration_status = 'active' AND (t.scope = 'collection_shared' OR t.owner_user_id = ?) AND t.library_id = ?
		AND a.content_id IN (`+placeholders+`) ORDER BY t.normalized_name, t.id`, args, func(rows *sql.Rows) (tagged, error) {
		var v tagged
		err := rows.Scan(&v.item.Type, &v.item.ID, &v.tag.ID, &v.tag.CollectionID, &v.tag.Scope, &v.tag.Name)
		return v, err
	})
	if err != nil {
		return nil, err
	}
	for _, v := range tags {
		if o := out[v.item]; o != nil {
			o.Tags = append(o.Tags, v.tag)
		}
	}

	type shelved struct {
		item  catalogItemRef
		shelf shelfRef
	}
	shelves, err := queryAll(s.db, `SELECT si.content_type, si.content_id, s.id, s.library_id, s.user_id, s.name
		FROM shelf_items si JOIN shelves s ON s.id = si.shelf_id
		WHERE s.migration_status = 'active' AND (s.user_id = ? OR s.visibility = 'collection_members') AND s.library_id = ?
		AND si.content_id IN (`+placeholders+`) ORDER BY s.name, s.id`, args, func(rows *sql.Rows) (shelved, error) {
		var v shelved
		err := rows.Scan(&v.item.Type, &v.item.ID, &v.shelf.ID, &v.shelf.CollectionID, &v.shelf.OwnerUserID, &v.shelf.Name)
		return v, err
	})
	if err != nil {
		return nil, err
	}
	for _, v := range shelves {
		if o := out[v.item]; o != nil {
			o.Shelves = append(o.Shelves, v.shelf)
		}
	}
	return out, nil
}

// Content summaries

type accessCapabilities struct {
	CanRead              bool     `json:"can_read"`
	CanDownload          bool     `json:"can_download"`
	CanAnnotate          bool     `json:"can_annotate"`
	AnnotationKinds      []string `json:"annotation_kinds"`
	CanSyncReadingMemory bool     `json:"can_sync_reading_memory"`
	StreamMode           string   `json:"stream_mode"`
	Protocols            []string `json:"protocols"`
}

type contentLinks struct {
	Detail    string `json:"detail"`
	Cover     string `json:"cover,omitempty"`
	Download  string `json:"download,omitempty"`
	Stream    string `json:"stream,omitempty"`
	Citations string `json:"citations,omitempty"`
}

type contentSummary struct {
	ID            string               `json:"id"`
	CollectionID  string               `json:"collection_id"`
	Type          string               `json:"type"`
	Title         string               `json:"title"`
	CoverURL      string               `json:"cover_url,omitempty"`
	PrimaryText   string               `json:"primary_text,omitempty"`
	SecondaryText string               `json:"secondary_text,omitempty"`
	AddedAt       db.Time              `json:"added_at"`
	UpdatedAt     db.Time              `json:"updated_at"`
	Organization  *organizationSummary `json:"organization"`
	Access        accessCapabilities   `json:"access"`
	Links         contentLinks         `json:"links"`

	Format        string `json:"format,omitempty"`
	Author        string `json:"author,omitempty"`
	PageCount     int    `json:"page_count,omitempty"`
	FileSize      *int64 `json:"file_size,omitempty"`
	TitleOriginal string `json:"title_original,omitempty"`
	Artist        string `json:"artist,omitempty"`
	Status        string `json:"status,omitempty"`
	ChapterCount  *int   `json:"chapter_count,omitempty"`
	Year          int    `json:"year,omitempty"`
	Venue         string `json:"venue,omitempty"`
	DOI           string `json:"doi,omitempty"`
}

// contentSummaries loads summaries for refs of one collection in a fixed
// number of queries, preserving the order of refs.
func (s *Server) contentSummaries(claims *auth.Claims, collectionID string, refs []catalogItemRef) ([]contentSummary, error) {
	orgs, err := s.itemOrganizations(claims, collectionID, refs)
	if err != nil {
		return nil, err
	}
	byType := map[string][]any{}
	for _, r := range refs {
		byType[r.Type] = append(byType[r.Type], r.ID)
	}
	found := make(map[catalogItemRef]contentSummary, len(refs))
	for itemType, ids := range byType {
		list, err := s.loadSummaries(itemType, collectionID, ids)
		if err != nil {
			return nil, err
		}
		for _, c := range list {
			ref := catalogItemRef{Type: itemType, ID: c.ID}
			c.Organization = orgs[ref]
			found[ref] = c
		}
	}
	out := make([]contentSummary, 0, len(refs))
	for _, r := range refs {
		if c, ok := found[r]; ok {
			out = append(out, c)
		}
	}
	return out, nil
}

func (s *Server) loadSummaries(itemType, collectionID string, ids []any) ([]contentSummary, error) {
	where := " WHERE m.library_id = ? AND m.id IN (" + strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",") + ")"
	args := append([]any{collectionID}, ids...)

	var columns string
	switch itemType {
	case "book":
		columns = `m.format, COALESCE(m.author,''), COALESCE(m.page_count,0), COALESCE(m.file_size,0), '', '', '', 0, 0, '', ''`
	case "manga":
		columns = `'', COALESCE(m.author,''), 0, 0, COALESCE(m.title_original,''), COALESCE(m.artist,''), COALESCE(m.status,''),
			(SELECT COUNT(*) FROM manga_chapters ch WHERE ch.series_id = m.id), 0, '', ''`
	case "paper":
		columns = `'', '', COALESCE(m.page_count,0), 0, '', '', '', 0, COALESCE(m.year,0), COALESCE(m.venue,''), COALESCE(m.doi,'')`
	default:
		return nil, fmt.Errorf("unknown item type %q", itemType)
	}
	query := `SELECT c.item_id, c.title, c.primary_text, c.secondary_text, c.has_cover, c.added_at, c.updated_at, ` + columns +
		` FROM ` + contentTables[itemType] + ` m JOIN catalog_items c ON c.item_type = '` + itemType + `' AND c.item_id = m.id` + where

	return queryAll(s.db, query, args, func(rows *sql.Rows) (contentSummary, error) {
		c := contentSummary{CollectionID: collectionID, Type: itemType}
		var hasCover bool
		var size int64
		var chapters int
		err := rows.Scan(&c.ID, &c.Title, &c.PrimaryText, &c.SecondaryText, &hasCover, &c.AddedAt, &c.UpdatedAt,
			&c.Format, &c.Author, &c.PageCount, &size, &c.TitleOriginal, &c.Artist, &c.Status, &chapters, &c.Year, &c.Venue, &c.DOI)
		if err != nil {
			return c, err
		}
		base := "/api/v1/" + contentTables[itemType]
		if itemType == "manga" {
			base = "/api/v1/manga"
		}
		base += "/" + c.ID
		c.Links = contentLinks{Detail: base}
		if hasCover {
			c.CoverURL = base + "/cover"
			c.Links.Cover = c.CoverURL
		}
		c.Access = accessCapabilities{
			CanRead:              true,
			CanDownload:          itemType != "manga",
			AnnotationKinds:      []string{},
			CanSyncReadingMemory: false,
			StreamMode:           "inline",
			Protocols:            []string{"rest"},
		}
		switch itemType {
		case "book":
			c.FileSize = &size
			c.Links.Download, c.Links.Stream = base+"/file", base+"/stream"
		case "manga":
			c.ChapterCount = &chapters
			c.Access.StreamMode = "page_list"
			c.Access.CanRead = chapters > 0
		case "paper":
			c.Links.Download, c.Links.Stream, c.Links.Citations = base+"/file", base+"/stream", base+"/citations"
		}
		return c, nil
	})
}
