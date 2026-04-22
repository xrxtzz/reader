package storage

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

const DefaultRuntimeRoot = "/data"

func NormalizeRoots(roots []string) []string {
	seen := make(map[string]struct{}, len(roots))
	normalized := make([]string, 0, len(roots))
	for _, root := range roots {
		if root == "" {
			continue
		}
		cleaned, err := filepath.Abs(root)
		if err != nil {
			continue
		}
		cleaned = filepath.Clean(cleaned)
		if _, ok := seen[cleaned]; ok {
			continue
		}
		seen[cleaned] = struct{}{}
		normalized = append(normalized, cleaned)
	}
	sort.Strings(normalized)
	return normalized
}

func ValidateLibraryPath(path string, allowedRoots []string) (string, error) {
	if path == "" {
		return "", fmt.Errorf("path is required")
	}
	if !filepath.IsAbs(path) {
		return "", fmt.Errorf("path must be absolute")
	}

	cleaned := filepath.Clean(path)
	info, err := os.Stat(cleaned)
	if err != nil {
		return "", fmt.Errorf("path is not accessible: %w", err)
	}
	if !info.IsDir() {
		return "", fmt.Errorf("path must be a directory")
	}

	if len(allowedRoots) > 0 && !IsWithinAnyRoot(cleaned, allowedRoots) {
		return "", fmt.Errorf("path must be within configured media roots")
	}

	return cleaned, nil
}

func IsWithinAnyRoot(path string, allowedRoots []string) bool {
	for _, root := range allowedRoots {
		if IsWithinRoot(path, root) {
			return true
		}
	}
	return false
}

func IsWithinRoot(path, root string) bool {
	cleanPath := filepath.Clean(path)
	cleanRoot := filepath.Clean(root)
	if cleanPath == cleanRoot {
		return true
	}
	rel, err := filepath.Rel(cleanRoot, cleanPath)
	if err != nil {
		return false
	}
	if rel == "." || rel == ".." {
		return rel == "."
	}
	return !strings.HasPrefix(rel, ".."+string(os.PathSeparator))
}

func PathsOverlap(pathA, pathB string) bool {
	cleanA := filepath.Clean(pathA)
	cleanB := filepath.Clean(pathB)
	return IsWithinRoot(cleanA, cleanB) || IsWithinRoot(cleanB, cleanA)
}

func RuntimeRoot(root string) string {
	if root == "" {
		return DefaultRuntimeRoot
	}
	return filepath.Clean(root)
}

func StagingRoot(runtimeRoot string) string {
	return filepath.Join(RuntimeRoot(runtimeRoot), "staging")
}

func ThumbnailRoot(runtimeRoot string) string {
	return filepath.Join(RuntimeRoot(runtimeRoot), "thumbnails")
}

func UploadsRoot(runtimeRoot string) string {
	return filepath.Join(StagingRoot(runtimeRoot), "uploads")
}

func QuarantineRoot(runtimeRoot string) string {
	return filepath.Join(RuntimeRoot(runtimeRoot), "quarantine")
}

func DerivedRoot(runtimeRoot string) string {
	return filepath.Join(RuntimeRoot(runtimeRoot), "derived")
}

func DerivedTextRoot(runtimeRoot string) string {
	return filepath.Join(DerivedRoot(runtimeRoot), "text")
}
