package db

import (
	"database/sql"
	"database/sql/driver"
	"embed"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/pressly/goose/v3"
	_ "modernc.org/sqlite"
)

//go:embed migrations/*.sql
var migrations embed.FS

var timeLayouts = []string{
	time.RFC3339Nano,
	time.RFC3339,
	"2006-01-02T15:04:05Z",
	"2006-01-02 15:04:05",
	"2006-01-02T15:04:05",
}

// Time wraps time.Time with robust SQL scanning and JSON marshaling.
type Time struct {
	time.Time
}

func NewTime(t time.Time) Time {
	return Time{Time: t}
}

func NowTime() Time {
	return Time{Time: time.Now()}
}

func (t Time) Value() (driver.Value, error) {
	return t.UTC().Format(time.RFC3339), nil
}

func (t *Time) Scan(src interface{}) error {
	switch v := src.(type) {
	case nil:
		t.Time = time.Time{}
		return nil
	case time.Time:
		t.Time = v
		return nil
	case string:
		return t.parseString(v)
	case []byte:
		return t.parseString(string(v))
	case int64:
		t.Time = time.Unix(v, 0)
		return nil
	}
	return fmt.Errorf("db.Time: unsupported scan type %T", src)
}

func (t *Time) parseString(s string) error {
	s = strings.TrimSpace(s)
	if s == "" {
		t.Time = time.Time{}
		return nil
	}
	for _, layout := range timeLayouts {
		if parsed, err := time.Parse(layout, s); err == nil {
			t.Time = parsed
			return nil
		}
	}
	// Handle Go's default time.String() format with monotonic clock
	cleaned := s
	if idx := strings.Index(cleaned, " m="); idx > 0 {
		cleaned = cleaned[:idx]
	}
	for _, layout := range []string{
		"2006-01-02 15:04:05.999999999 -0700 MST",
		"2006-01-02 15:04:05.999999999 +0000 UTC",
	} {
		if parsed, err := time.Parse(layout, cleaned); err == nil {
			t.Time = parsed
			return nil
		}
	}
	return fmt.Errorf("db.Time: cannot parse %q", s)
}

func (t Time) MarshalJSON() ([]byte, error) {
	if t.Time.IsZero() {
		return json.Marshal(nil)
	}
	return json.Marshal(t.Time.UTC().Format(time.RFC3339))
}

func (t *Time) UnmarshalJSON(data []byte) error {
	var s *string
	if err := json.Unmarshal(data, &s); err != nil {
		var tt time.Time
		if err2 := json.Unmarshal(data, &tt); err2 == nil {
			t.Time = tt
			return nil
		}
		return err
	}
	if s == nil {
		t.Time = time.Time{}
		return nil
	}
	return t.parseString(*s)
}

func Now() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func Open(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", path+"?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_pragma=busy_timeout(5000)&_pragma=cache_size(-20000)")
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}

	if err := db.Ping(); err != nil {
		db.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}

	return db, nil
}

func Migrate(db *sql.DB) error {
	goose.SetBaseFS(migrations)
	if err := goose.SetDialect("sqlite3"); err != nil {
		return fmt.Errorf("set dialect: %w", err)
	}
	if err := goose.Up(db, "migrations"); err != nil {
		return fmt.Errorf("run migrations: %w", err)
	}
	return nil
}
