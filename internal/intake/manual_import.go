package intake

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

var (
	bookExtensions         = map[string]struct{}{".epub": {}, ".pdf": {}, ".mobi": {}, ".txt": {}}
	paperExtensions        = map[string]struct{}{".pdf": {}}
	mangaArchiveExtensions = map[string]struct{}{".zip": {}, ".cbz": {}}
)

type ManualImportPlan struct {
	Library         model.Library
	SourcePath      string
	DestinationPath string
	IsDirectory     bool
	Noop            bool
}

func PrepareManualImport(lib model.Library, sourcePath string, allowedRoots []string) (ManualImportPlan, error) {
	if sourcePath == "" {
		return ManualImportPlan{}, fmt.Errorf("source_path is required")
	}
	if !filepath.IsAbs(sourcePath) {
		return ManualImportPlan{}, fmt.Errorf("source_path must be absolute")
	}

	cleanSource := filepath.Clean(sourcePath)
	if len(allowedRoots) > 0 && !storage.IsWithinAnyRoot(cleanSource, allowedRoots) {
		return ManualImportPlan{}, fmt.Errorf("source_path must be within configured media roots")
	}

	info, err := os.Stat(cleanSource)
	if err != nil {
		return ManualImportPlan{}, fmt.Errorf("source_path is not accessible: %w", err)
	}

	if err := validateSourceType(lib.Type, cleanSource, info.IsDir()); err != nil {
		return ManualImportPlan{}, err
	}

	plan := ManualImportPlan{
		Library:         lib,
		SourcePath:      cleanSource,
		DestinationPath: cleanSource,
		IsDirectory:     info.IsDir(),
	}

	for _, root := range librarySourceRoots(lib) {
		if storage.IsWithinRoot(cleanSource, root) {
			plan.Noop = true
			return plan, nil
		}
	}

	if storage.IsWithinRoot(cleanSource, lib.Path) {
		plan.Noop = true
		return plan, nil
	}

	if lib.ImportPolicy == model.ImportReference {
		return ManualImportPlan{}, fmt.Errorf("reference import policy can only index files already inside the library path")
	}
	if !lib.Writable {
		return ManualImportPlan{}, fmt.Errorf("library path is not writable for server-side import")
	}
	if lib.ImportPolicy == model.ImportHardlink && info.IsDir() {
		return ManualImportPlan{}, fmt.Errorf("hardlink import does not support directories")
	}

	destination := filepath.Join(lib.Path, filepath.Base(cleanSource))
	destination = filepath.Clean(destination)
	if _, err := os.Stat(destination); err == nil {
		return ManualImportPlan{}, fmt.Errorf("target already exists at %s", destination)
	} else if !os.IsNotExist(err) {
		return ManualImportPlan{}, fmt.Errorf("failed to inspect target path: %w", err)
	}

	plan.DestinationPath = destination
	return plan, nil
}

func librarySourceRoots(lib model.Library) []string {
	roots := make([]string, 0, len(lib.Sources)+1)
	seen := make(map[string]struct{})
	for _, source := range lib.Sources {
		path := filepath.Clean(source.Path)
		if path == "." || path == "" {
			continue
		}
		if _, ok := seen[path]; ok {
			continue
		}
		seen[path] = struct{}{}
		roots = append(roots, path)
	}
	if lib.Path != "" {
		path := filepath.Clean(lib.Path)
		if _, ok := seen[path]; !ok {
			roots = append(roots, path)
		}
	}
	return roots
}

func ExecuteManualImport(plan ManualImportPlan) error {
	if plan.Noop {
		return nil
	}

	switch plan.Library.ImportPolicy {
	case model.ImportCopy:
		return copyPath(plan.SourcePath, plan.DestinationPath, plan.IsDirectory)
	case model.ImportMove:
		return movePath(plan.SourcePath, plan.DestinationPath, plan.IsDirectory)
	case model.ImportHardlink:
		return hardlinkPath(plan.SourcePath, plan.DestinationPath)
	default:
		return fmt.Errorf("unsupported import policy %q", plan.Library.ImportPolicy)
	}
}

func validateSourceType(libraryType model.LibraryType, sourcePath string, isDirectory bool) error {
	ext := strings.ToLower(filepath.Ext(sourcePath))

	switch libraryType {
	case model.LibraryTypeBook:
		if isDirectory {
			return fmt.Errorf("book import requires a file, got directory")
		}
		if _, ok := bookExtensions[ext]; !ok {
			return fmt.Errorf("unsupported book import source %q", ext)
		}
	case model.LibraryTypePaper:
		if isDirectory {
			return fmt.Errorf("paper import requires a PDF file")
		}
		if _, ok := paperExtensions[ext]; !ok {
			return fmt.Errorf("unsupported paper import source %q", ext)
		}
	case model.LibraryTypeManga:
		if isDirectory {
			return nil
		}
		if _, ok := mangaArchiveExtensions[ext]; !ok {
			return fmt.Errorf("manga import requires a series directory or zip/cbz chapter archive")
		}
	default:
		return fmt.Errorf("unsupported library type %q", libraryType)
	}

	return nil
}

func copyPath(sourcePath, destinationPath string, isDirectory bool) error {
	if isDirectory {
		return copyDirectory(sourcePath, destinationPath)
	}
	return copyFile(sourcePath, destinationPath)
}

func movePath(sourcePath, destinationPath string, isDirectory bool) error {
	if err := os.MkdirAll(filepath.Dir(destinationPath), 0o755); err != nil {
		return fmt.Errorf("create destination parent: %w", err)
	}
	if err := os.Rename(sourcePath, destinationPath); err == nil {
		return nil
	}

	if err := copyPath(sourcePath, destinationPath, isDirectory); err != nil {
		return err
	}
	if err := os.RemoveAll(sourcePath); err != nil {
		return fmt.Errorf("remove source after move fallback: %w", err)
	}
	return nil
}

func hardlinkPath(sourcePath, destinationPath string) error {
	if err := os.MkdirAll(filepath.Dir(destinationPath), 0o755); err != nil {
		return fmt.Errorf("create destination parent: %w", err)
	}
	if err := os.Link(sourcePath, destinationPath); err != nil {
		return fmt.Errorf("hardlink file: %w", err)
	}
	return nil
}

func copyFile(sourcePath, destinationPath string) error {
	if err := os.MkdirAll(filepath.Dir(destinationPath), 0o755); err != nil {
		return fmt.Errorf("create destination parent: %w", err)
	}

	source, err := os.Open(sourcePath)
	if err != nil {
		return fmt.Errorf("open source: %w", err)
	}
	defer source.Close()

	info, err := source.Stat()
	if err != nil {
		return fmt.Errorf("stat source: %w", err)
	}

	destination, err := os.OpenFile(destinationPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, info.Mode().Perm())
	if err != nil {
		return fmt.Errorf("create destination: %w", err)
	}
	defer destination.Close()

	if _, err := io.Copy(destination, source); err != nil {
		return fmt.Errorf("copy file: %w", err)
	}
	return nil
}

func copyDirectory(sourcePath, destinationPath string) error {
	return filepath.WalkDir(sourcePath, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}

		relativePath, err := filepath.Rel(sourcePath, path)
		if err != nil {
			return err
		}
		targetPath := filepath.Join(destinationPath, relativePath)

		if entry.IsDir() {
			info, err := entry.Info()
			if err != nil {
				return err
			}
			return os.MkdirAll(targetPath, info.Mode().Perm())
		}

		return copyFile(path, targetPath)
	})
}
