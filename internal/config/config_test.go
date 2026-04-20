package config

import (
	"path/filepath"
	"testing"
)

func TestLoadAppliesEnvOverridesWhenConfigFileIsMissing(t *testing.T) {
	runtimeRoot := filepath.Join(t.TempDir(), "runtime")
	booksRoot := filepath.Join(t.TempDir(), "books")
	mangaRoot := filepath.Join(t.TempDir(), "manga")

	t.Setenv("READER_RUNTIME_ROOT", runtimeRoot)
	t.Setenv("READER_MEDIA_ROOTS", booksRoot+","+mangaRoot)
	t.Setenv("READER_ADMIN_USER", "reader-admin")
	t.Setenv("READER_ADMIN_PASS", "secret-pass")

	cfg, err := Load(filepath.Join(t.TempDir(), "missing-config.yaml"))
	if err != nil {
		t.Fatalf("load config: %v", err)
	}

	if cfg.Storage.RuntimeRoot != runtimeRoot {
		t.Fatalf("runtime root = %q, want %q", cfg.Storage.RuntimeRoot, runtimeRoot)
	}

	wantDBPath := filepath.Join(runtimeRoot, "reader.db")
	if cfg.Database.Path != wantDBPath {
		t.Fatalf("database path = %q, want %q", cfg.Database.Path, wantDBPath)
	}

	wantSearchPath := filepath.Join(runtimeRoot, "search.bleve")
	if cfg.Search.IndexPath != wantSearchPath {
		t.Fatalf("search path = %q, want %q", cfg.Search.IndexPath, wantSearchPath)
	}

	wantThumbsPath := filepath.Join(runtimeRoot, "thumbnails")
	if cfg.Thumbnails.Path != wantThumbsPath {
		t.Fatalf("thumbnails path = %q, want %q", cfg.Thumbnails.Path, wantThumbsPath)
	}

	if len(cfg.Storage.MediaRoots) != 2 || cfg.Storage.MediaRoots[0] != booksRoot || cfg.Storage.MediaRoots[1] != mangaRoot {
		t.Fatalf("media roots = %#v, want [%q %q]", cfg.Storage.MediaRoots, booksRoot, mangaRoot)
	}

	if cfg.Auth.AdminUser != "reader-admin" {
		t.Fatalf("admin user = %q, want %q", cfg.Auth.AdminUser, "reader-admin")
	}

	if cfg.Auth.AdminPass != "secret-pass" {
		t.Fatalf("admin pass = %q, want %q", cfg.Auth.AdminPass, "secret-pass")
	}
}
