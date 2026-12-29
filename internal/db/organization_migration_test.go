package db

import (
	"database/sql"
	"path/filepath"
	"testing"

	"github.com/pressly/goose/v3"
)

func TestCollectionScopedOrganizationMigration(t *testing.T) {
	database, err := Open(filepath.Join(t.TempDir(), "m.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	goose.SetBaseFS(migrations)
	goose.SetLogger(goose.NopLogger())
	if err := goose.SetDialect("sqlite3"); err != nil {
		t.Fatal(err)
	}
	if err := goose.UpTo(database, "migrations", 9); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := database.Exec(q, args...); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	str := func(q string, args ...any) string {
		t.Helper()
		var v sql.NullString
		if err := database.QueryRow(q, args...).Scan(&v); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
		return v.String
	}

	exec(`INSERT INTO users (id, username, password) VALUES ('u', 'u', 'x')`)
	exec(`INSERT INTO libraries (id, name, type, path) VALUES ('la', 'A', 'book', '/a'), ('lb', 'B', 'book', '/b')`)
	exec(`INSERT INTO libraries (id, name, type, path, visibility) VALUES ('lp', 'P', 'paper', '/p', 'private')`)
	exec(`INSERT INTO books (id, library_id, title, format, file_path) VALUES ('a1','la','a1','epub','/a1'), ('a2','la','a2','epub','/a2'), ('b1','lb','b1','epub','/b1')`)
	exec(`INSERT INTO papers (id, library_id, title, file_path) VALUES ('p1','lp','p1','/p1')`)

	exec(`INSERT INTO shelves (id, user_id, name, is_public) VALUES ('single','u','Single',1), ('mixed','u','Mixed',0), ('empty','u','Empty',0), ('orphan','u','Orphan',0), ('denied','u','Denied',0)`)
	exec(`INSERT INTO shelf_items (shelf_id, content_type, content_id, position) VALUES
		('single','book','a1',5),
		('mixed','book','b1',1), ('mixed','book','a2',3), ('mixed','book','a1',2),
		('orphan','book','a1',1), ('orphan','book','gone',2),
		('denied','paper','p1',1)`)
	exec(`INSERT INTO tags (id, name) VALUES ('t1','One'), ('t2','Both'), ('t3','Unused'), ('t4','one')`)
	exec(`INSERT INTO book_tags (book_id, tag_id) VALUES ('a1','t1'), ('a1','t2'), ('b1','t2'), ('a2','t4')`)
	database.SetMaxOpenConns(1)
	exec(`PRAGMA foreign_keys = OFF`)
	exec(`INSERT INTO book_tags (book_id, tag_id) VALUES ('gone','t1')`)
	exec(`PRAGMA foreign_keys = ON`)

	if err := goose.Up(database, "migrations"); err != nil {
		t.Fatal(err)
	}

	check := func(got, want string) {
		t.Helper()
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	}
	check(str(`SELECT library_id || visibility FROM shelves WHERE id='single'`), "lacollection_members")
	check(str(`SELECT position FROM shelf_items WHERE shelf_id='single'`), "1")
	check(str(`SELECT library_id FROM shelves WHERE id='mixed'`), "lb")
	split := str(`SELECT target_id FROM organization_migrations WHERE legacy_id='mixed' AND status='split'`)
	check(str(`SELECT name FROM shelves WHERE id=?`, split), "Mixed (A)")
	check(str(`SELECT group_concat(content_id) FROM (SELECT content_id FROM shelf_items WHERE shelf_id=? ORDER BY position)`, split), "a1,a2")
	check(str(`SELECT migration_status FROM shelves WHERE id='empty'`), "needs_owner_choice")
	check(str(`SELECT migration_status FROM shelves WHERE id='denied'`), "access_conflict")
	check(str(`SELECT content_id FROM organization_orphans WHERE legacy_id='orphan'`), "gone")
	check(str(`SELECT COUNT(*) FROM shelf_items WHERE shelf_id='orphan'`), "1")

	check(str(`SELECT scope || library_id FROM tags WHERE id='t1'`), "collection_sharedla")
	check(str(`SELECT COUNT(*) FROM tags WHERE name='Both' AND scope='collection_shared'`), "2")
	check(str(`SELECT COUNT(DISTINCT tag_id) FROM tag_assignments WHERE content_id='b1'`), "1")
	check(str(`SELECT migration_status FROM tags WHERE id='t3'`), "needs_scope_choice")
	check(str(`SELECT name FROM tags WHERE id='t4'`), "one (2)")
	check(str(`SELECT content_id FROM organization_orphans WHERE kind='tag' AND legacy_id='t1'`), "gone")
	check(str(`SELECT COUNT(*) FROM tag_assignments WHERE content_id='gone'`), "0")

	if _, err := database.Exec(`INSERT INTO shelf_items (shelf_id, content_type, content_id, position) VALUES ('single','book','b1',9)`); err == nil {
		t.Fatal("expected cross-collection shelf item to be rejected")
	}
	if _, err := database.Exec(`INSERT INTO tag_assignments (tag_id, content_type, content_id) VALUES ('t1','book','b1')`); err == nil {
		t.Fatal("expected cross-collection tag assignment to be rejected")
	}
	exec(`DELETE FROM books WHERE id='a1'`)
	check(str(`SELECT (SELECT COUNT(*) FROM shelf_items WHERE content_id='a1') + (SELECT COUNT(*) FROM tag_assignments WHERE content_id='a1')`), "0")

	exec(`INSERT INTO tags (id, library_id, scope, owner_user_id, name, normalized_name) VALUES ('mine','la','personal','u','Mine','mine')`)
	if err := goose.DownTo(database, "migrations", 9); err != nil {
		t.Fatal(err)
	}
	check(str(`SELECT COUNT(*) FROM tags WHERE id='mine'`), "0")
	check(str(`SELECT COUNT(*) FROM shelf_items WHERE shelf_id='orphan' AND content_id='gone'`), "1")
	check(str(`SELECT tag_id FROM book_tags WHERE book_id='a2'`), "t4")
}

func TestCollectionScopedOrganizationMigrationAvoidsExistingSuffixes(t *testing.T) {
	database, err := Open(filepath.Join(t.TempDir(), "m.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	goose.SetBaseFS(migrations)
	goose.SetLogger(goose.NopLogger())
	if err := goose.SetDialect("sqlite3"); err != nil {
		t.Fatal(err)
	}
	if err := goose.UpTo(database, "migrations", 9); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := database.Exec(q, args...); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	str := func(q string, args ...any) string {
		t.Helper()
		var v sql.NullString
		if err := database.QueryRow(q, args...).Scan(&v); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
		return v.String
	}

	exec(`INSERT INTO libraries (id, name, type, path) VALUES ('la', 'A', 'book', '/a'), ('lb', 'B', 'book', '/b')`)
	exec(`INSERT INTO books (id, library_id, title, format, file_path) VALUES
		('a1','la','a1','epub','/a1'), ('a2','la','a2','epub','/a2'),
		('a3','la','a3','epub','/a3'), ('a4','la','a4','epub','/a4'),
		('b1','lb','b1','epub','/b1')`)
	exec(`INSERT INTO tags (id, name) VALUES
		('t-one', 'One'), ('t-dup', 'one'), ('t-two', 'one (2)'), ('t-three', 'one (3)'),
		('t-other', 'Other')`)
	exec(`INSERT INTO book_tags (book_id, tag_id) VALUES
		('a1','t-one'), ('a2','t-dup'), ('a3','t-two'), ('a4','t-three'), ('b1','t-other')`)

	if err := goose.Up(database, "migrations"); err != nil {
		t.Fatal(err)
	}

	check := func(got, want string) {
		t.Helper()
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	}
	check(str(`SELECT name FROM tags WHERE id='t-one'`), "One")
	check(str(`SELECT name FROM tags WHERE id='t-two'`), "one (2)")
	check(str(`SELECT name FROM tags WHERE id='t-three'`), "one (3)")
	check(str(`SELECT name FROM tags WHERE id='t-dup'`), "one (4)")
	check(str(`SELECT COUNT(DISTINCT normalized_name) FROM tags WHERE library_id='la' AND scope='collection_shared'`), "4")
	check(str(`SELECT name FROM tags WHERE library_id='lb'`), "Other")
}
