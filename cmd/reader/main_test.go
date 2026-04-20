package main

import (
	"path/filepath"
	"testing"
)

func TestResolveConfigPathPrefersExplicitEnv(t *testing.T) {
	t.Setenv("READER_CONFIG", "/tmp/custom-reader.yaml")
	t.Setenv("READER_RUNTIME_ROOT", "/tmp/runtime")

	if got := resolveConfigPath(); got != "/tmp/custom-reader.yaml" {
		t.Fatalf("resolveConfigPath() = %q, want %q", got, "/tmp/custom-reader.yaml")
	}
}

func TestResolveConfigPathDefaultsToRuntimeRootConfigDir(t *testing.T) {
	runtimeRoot := filepath.Join("/tmp", "reader-runtime")
	t.Setenv("READER_CONFIG", "")
	t.Setenv("READER_RUNTIME_ROOT", runtimeRoot)

	want := filepath.Join(runtimeRoot, "config", "config.yaml")
	if got := resolveConfigPath(); got != want {
		t.Fatalf("resolveConfigPath() = %q, want %q", got, want)
	}
}

func TestResolveConfigPathFallsBackToDataRoot(t *testing.T) {
	t.Setenv("READER_CONFIG", "")
	t.Setenv("READER_RUNTIME_ROOT", "")

	want := filepath.Join("/data", "config", "config.yaml")
	if got := resolveConfigPath(); got != want {
		t.Fatalf("resolveConfigPath() = %q, want %q", got, want)
	}
}
