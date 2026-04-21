package main

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func TestResolveFrontendFSPrefersFilesystemDist(t *testing.T) {
	t.Setenv("READER_WEB_DIST_DIR", "")

	tempDir := t.TempDir()
	t.Chdir(tempDir)

	distDir := filepath.Join(tempDir, "web", "dist")
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatalf("mkdir web/dist: %v", err)
	}
	if err := os.WriteFile(filepath.Join(distDir, "index.html"), []byte("filesystem-build"), 0o644); err != nil {
		t.Fatalf("write index.html: %v", err)
	}

	webFS, source, err := resolveFrontendFS()
	if err != nil {
		t.Fatalf("resolve frontend fs: %v", err)
	}
	if source != "filesystem:web/dist" {
		t.Fatalf("unexpected source %q", source)
	}

	index, err := fs.ReadFile(webFS, "index.html")
	if err != nil {
		t.Fatalf("read index.html: %v", err)
	}
	if string(index) != "filesystem-build" {
		t.Fatalf("unexpected index.html contents %q", string(index))
	}
}

func TestResolveFrontendFSFallsBackToEmbeddedDist(t *testing.T) {
	t.Setenv("READER_WEB_DIST_DIR", "")

	tempDir := t.TempDir()
	t.Chdir(tempDir)

	webFS, source, err := resolveFrontendFS()
	if err != nil {
		t.Fatalf("resolve frontend fs: %v", err)
	}
	if source != "embedded:dist" {
		t.Fatalf("unexpected source %q", source)
	}

	index, err := fs.ReadFile(webFS, "index.html")
	if err != nil {
		t.Fatalf("read embedded index.html: %v", err)
	}
	if len(index) == 0 {
		t.Fatal("embedded index.html should not be empty")
	}
}
