package scanner

import (
	"database/sql"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/storage"
)

type Watcher struct {
	db        *sql.DB
	scanner   *Scanner
	jobRunner *ScanJobRunner
	log       *slog.Logger
	watcher   *fsnotify.Watcher
	mu        sync.Mutex
	watched   map[string]struct{}
	debounce  map[string]time.Time
}

func NewWatcher(db *sql.DB, sc *Scanner, jobRunner *ScanJobRunner, logger *slog.Logger) (*Watcher, error) {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	return &Watcher{
		db:        db,
		scanner:   sc,
		jobRunner: jobRunner,
		log:       logger,
		watcher:   w,
		watched:   make(map[string]struct{}),
		debounce:  make(map[string]time.Time),
	}, nil
}

func (w *Watcher) Start() {
	go func() {
		for {
			select {
			case event, ok := <-w.watcher.Events:
				if !ok {
					return
				}
				w.handleEvent(event)
			case err, ok := <-w.watcher.Errors:
				if !ok {
					return
				}
				w.log.Error("watcher error", "error", err)
			}
		}
	}()
}

func (w *Watcher) WatchAllLibraries() {
	rows, err := w.db.Query("SELECT " + model.LibrarySelectColumns + " FROM libraries")
	if err != nil {
		w.log.Error("watcher: failed to list libraries", "error", err)
		return
	}
	defer rows.Close()

	for rows.Next() {
		lib, err := model.ScanLibraryRow(rows)
		if err != nil {
			continue
		}
		if lib.ScanMode != "auto" {
			continue
		}
		roots, err := w.scanner.libraryScanRoots(lib)
		if err != nil {
			w.log.Warn("watcher: failed to resolve library sources", "library", lib.Name, "error", err)
			continue
		}
		for _, root := range roots {
			if err := w.watchPathRecursive(root); err != nil {
				w.log.Warn("watcher: failed to watch", "path", root, "error", err)
			} else {
				w.log.Info("watching library", "name", lib.Name, "path", root)
			}
		}
	}
}

func (w *Watcher) AddPath(path string) {
	if err := w.watchPathRecursive(path); err != nil {
		w.log.Warn("watcher: failed to add path", "path", path, "error", err)
	}
}

func (w *Watcher) Close() error {
	return w.watcher.Close()
}

func (w *Watcher) rescanLibraryContaining(filePath string) {
	lib, err := w.findLibraryContaining(filePath)
	if err != nil || lib == nil {
		return
	}
	w.queueLibraryRescan(*lib, filePath)
}

func (w *Watcher) handleEvent(event fsnotify.Event) {
	if event.Has(fsnotify.Create) {
		_ = w.watchPathRecursive(event.Name)
	}
	if event.Has(fsnotify.Remove) || event.Has(fsnotify.Rename) {
		w.unwatchPathPrefix(event.Name)
	}
	if !(event.Has(fsnotify.Create) || event.Has(fsnotify.Write) || event.Has(fsnotify.Remove) || event.Has(fsnotify.Rename)) {
		return
	}

	lib, err := w.findLibraryContaining(event.Name)
	if err != nil || lib == nil {
		return
	}

	w.mu.Lock()
	last := w.debounce[lib.ID]
	now := time.Now()
	if now.Sub(last) < 5*time.Second {
		w.mu.Unlock()
		return
	}
	w.debounce[lib.ID] = now
	w.mu.Unlock()

	go w.queueLibraryRescan(*lib, event.Name)
}

func (w *Watcher) queueLibraryRescan(lib model.Library, filePath string) {
	if lib.ScanMode != "auto" {
		return
	}

	w.log.Info("file change detected, rescanning", "library", lib.Name, "trigger", filePath)
	if w.jobRunner != nil {
		jobID, err := w.jobRunner.QueueLibraryScan(lib, model.JobRuntimeDetails{
			Stage:      model.JobStageAccepted,
			Progress:   0,
			SourceType: model.JobSourceWatchFolder,
			SourcePath: filePath,
			Message:    "Queued rescan from filesystem change",
		}, model.JobQueueOptions{Retryable: true})
		if err != nil {
			w.log.Error("failed to queue rescan job", "library", lib.Name, "trigger", filePath, "error", err)
		} else {
			w.log.Info("queued rescan job", "library", lib.Name, "job_id", jobID, "trigger", filePath)
		}
		return
	}
	if err := w.scanner.ScanLibrary(lib); err != nil {
		w.log.Error("rescan failed", "library", lib.Name, "error", err)
	}
}

func (w *Watcher) findLibraryContaining(filePath string) (*model.Library, error) {
	abs, err := filepath.Abs(filePath)
	if err != nil {
		return nil, err
	}

	rows, err := w.db.Query("SELECT " + model.LibrarySelectColumns + " FROM libraries")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		lib, err := model.ScanLibraryRow(rows)
		if err != nil {
			continue
		}
		if lib.ScanMode != "auto" {
			continue
		}
		roots, err := w.scanner.libraryScanRoots(lib)
		if err != nil {
			if strings.TrimSpace(lib.Path) == "" {
				continue
			}
			roots = []string{lib.Path}
		}
		for _, root := range roots {
			libAbs, err := filepath.Abs(root)
			if err != nil {
				continue
			}
			if storage.IsWithinRoot(abs, libAbs) {
				return &lib, nil
			}
		}
	}
	return nil, rows.Err()
}

func (w *Watcher) watchPathRecursive(path string) error {
	info, err := os.Stat(path)
	if err != nil || !info.IsDir() {
		return err
	}
	return filepath.WalkDir(path, func(current string, entry os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		if !entry.IsDir() {
			return nil
		}
		return w.addWatch(current)
	})
}

func (w *Watcher) addWatch(path string) error {
	cleaned := filepath.Clean(path)

	w.mu.Lock()
	if _, ok := w.watched[cleaned]; ok {
		w.mu.Unlock()
		return nil
	}
	w.mu.Unlock()

	if err := w.watcher.Add(cleaned); err != nil {
		return err
	}

	w.mu.Lock()
	w.watched[cleaned] = struct{}{}
	w.mu.Unlock()
	return nil
}

func (w *Watcher) unwatchPathPrefix(path string) {
	cleaned := filepath.Clean(path)

	w.mu.Lock()
	defer w.mu.Unlock()

	for watchedPath := range w.watched {
		if watchedPath != cleaned && !storage.IsWithinRoot(watchedPath, cleaned) {
			continue
		}
		_ = w.watcher.Remove(watchedPath)
		delete(w.watched, watchedPath)
	}
}
