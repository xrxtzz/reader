package intake

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/xrxtzz/reader/internal/model"
)

func TestPrepareManualImportRejectsUnsupportedSourceType(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	sourcePath := filepath.Join(root, "drop", "chapter.cbz")
	if err := os.MkdirAll(filepath.Dir(sourcePath), 0o755); err != nil {
		t.Fatalf("mkdir drop dir: %v", err)
	}
	if err := os.WriteFile(sourcePath, []byte("cbz"), 0o644); err != nil {
		t.Fatalf("write source file: %v", err)
	}

	_, err := PrepareManualImport(model.Library{
		ID:           "library-1",
		Type:         model.LibraryTypeBook,
		Path:         libraryDir,
		Writable:     true,
		ImportPolicy: model.ImportCopy,
	}, sourcePath, []string{root})
	if err == nil {
		t.Fatal("expected unsupported source type error")
	}
}

func TestPrepareManualImportRequiresReferenceSourceInsideLibrary(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	dropDir := filepath.Join(root, "drop")
	for _, dir := range []string{libraryDir, dropDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	sourcePath := filepath.Join(dropDir, "guard.epub")
	if err := os.WriteFile(sourcePath, []byte("epub"), 0o644); err != nil {
		t.Fatalf("write source file: %v", err)
	}

	_, err := PrepareManualImport(model.Library{
		ID:           "library-1",
		Type:         model.LibraryTypeBook,
		Path:         libraryDir,
		Writable:     false,
		ImportPolicy: model.ImportReference,
	}, sourcePath, []string{root})
	if err == nil {
		t.Fatal("expected reference import validation error")
	}
}

func TestPrepareManualImportReturnsNoopForManagedPath(t *testing.T) {
	root := t.TempDir()
	libraryDir := filepath.Join(root, "books")
	if err := os.MkdirAll(libraryDir, 0o755); err != nil {
		t.Fatalf("mkdir library dir: %v", err)
	}

	sourcePath := filepath.Join(libraryDir, "guard.epub")
	if err := os.WriteFile(sourcePath, []byte("epub"), 0o644); err != nil {
		t.Fatalf("write source file: %v", err)
	}

	plan, err := PrepareManualImport(model.Library{
		ID:           "library-1",
		Type:         model.LibraryTypeBook,
		Path:         libraryDir,
		Writable:     false,
		ImportPolicy: model.ImportReference,
	}, sourcePath, []string{root})
	if err != nil {
		t.Fatalf("prepare manual import: %v", err)
	}
	if !plan.Noop || plan.DestinationPath != sourcePath {
		t.Fatalf("expected noop plan for managed path, got %+v", plan)
	}
}

func TestExecuteManualImportSupportsCopyAndMove(t *testing.T) {
	root := t.TempDir()
	sourceDir := filepath.Join(root, "drop")
	copyTargetDir := filepath.Join(root, "books-copy")
	moveTargetDir := filepath.Join(root, "books-move")
	for _, dir := range []string{sourceDir, copyTargetDir, moveTargetDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %q: %v", dir, err)
		}
	}

	copySource := filepath.Join(sourceDir, "copy.epub")
	if err := os.WriteFile(copySource, []byte("copy"), 0o644); err != nil {
		t.Fatalf("write copy source: %v", err)
	}
	copyPlan, err := PrepareManualImport(model.Library{
		ID:           "library-copy",
		Type:         model.LibraryTypeBook,
		Path:         copyTargetDir,
		Writable:     true,
		ImportPolicy: model.ImportCopy,
	}, copySource, []string{root})
	if err != nil {
		t.Fatalf("prepare copy plan: %v", err)
	}
	if err := ExecuteManualImport(copyPlan); err != nil {
		t.Fatalf("execute copy import: %v", err)
	}
	if _, err := os.Stat(copySource); err != nil {
		t.Fatalf("expected copy source to remain: %v", err)
	}
	if _, err := os.Stat(filepath.Join(copyTargetDir, "copy.epub")); err != nil {
		t.Fatalf("expected copied target: %v", err)
	}

	moveSource := filepath.Join(sourceDir, "move.epub")
	if err := os.WriteFile(moveSource, []byte("move"), 0o644); err != nil {
		t.Fatalf("write move source: %v", err)
	}
	movePlan, err := PrepareManualImport(model.Library{
		ID:           "library-move",
		Type:         model.LibraryTypeBook,
		Path:         moveTargetDir,
		Writable:     true,
		ImportPolicy: model.ImportMove,
	}, moveSource, []string{root})
	if err != nil {
		t.Fatalf("prepare move plan: %v", err)
	}
	if err := ExecuteManualImport(movePlan); err != nil {
		t.Fatalf("execute move import: %v", err)
	}
	if _, err := os.Stat(moveSource); !os.IsNotExist(err) {
		t.Fatalf("expected move source to disappear, got %v", err)
	}
	if _, err := os.Stat(filepath.Join(moveTargetDir, "move.epub")); err != nil {
		t.Fatalf("expected moved target: %v", err)
	}
}
