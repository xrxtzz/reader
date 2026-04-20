package scanner

import (
	"database/sql"
	"log/slog"
	"path/filepath"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/xrxtzz/reader/internal/model"
)

type Watcher struct {
	db        *sql.DB
	scanner   *Scanner
	jobRunner *ScanJobRunner
	log       *slog.Logger
	watcher   *fsnotify.Watcher
}

func NewWatcher(db *sql.DB, sc *Scanner, jobRunner *ScanJobRunner, logger *slog.Logger) (*Watcher, error) {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	return &Watcher{db: db, scanner: sc, jobRunner: jobRunner, log: logger, watcher: w}, nil
}

func (w *Watcher) Start() {
	debounce := make(map[string]time.Time)

	go func() {
		for {
			select {
			case event, ok := <-w.watcher.Events:
				if !ok {
					return
				}
				if event.Has(fsnotify.Create) || event.Has(fsnotify.Write) {
					now := time.Now()
					dir := filepath.Dir(event.Name)
					if last, exists := debounce[dir]; exists && now.Sub(last) < 5*time.Second {
						continue
					}
					debounce[dir] = now

					go w.rescanLibraryContaining(event.Name)
				}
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
	rows, err := w.db.Query("SELECT id, name, type, path, scan_mode, writable, import_policy, created_at FROM libraries")
	if err != nil {
		w.log.Error("watcher: failed to list libraries", "error", err)
		return
	}
	defer rows.Close()

	for rows.Next() {
		var lib model.Library
		if err := rows.Scan(&lib.ID, &lib.Name, &lib.Type, &lib.Path, &lib.ScanMode, &lib.Writable, &lib.ImportPolicy, &lib.CreatedAt); err != nil {
			continue
		}
		if err := w.watcher.Add(lib.Path); err != nil {
			w.log.Warn("watcher: failed to watch", "path", lib.Path, "error", err)
		} else {
			w.log.Info("watching library", "name", lib.Name, "path", lib.Path)
		}
	}
}

func (w *Watcher) AddPath(path string) {
	if err := w.watcher.Add(path); err != nil {
		w.log.Warn("watcher: failed to add path", "path", path, "error", err)
	}
}

func (w *Watcher) Close() error {
	return w.watcher.Close()
}

func (w *Watcher) rescanLibraryContaining(filePath string) {
	rows, err := w.db.Query("SELECT id, name, type, path, scan_mode, writable, import_policy, created_at FROM libraries")
	if err != nil {
		return
	}
	defer rows.Close()

	for rows.Next() {
		var lib model.Library
		if err := rows.Scan(&lib.ID, &lib.Name, &lib.Type, &lib.Path, &lib.ScanMode, &lib.Writable, &lib.ImportPolicy, &lib.CreatedAt); err != nil {
			continue
		}
		abs, _ := filepath.Abs(filePath)
		libAbs, _ := filepath.Abs(lib.Path)
		rel, err := filepath.Rel(libAbs, abs)
		if err != nil || len(rel) > 1 && rel[:2] == ".." {
			continue
		}
		w.log.Info("file change detected, rescanning", "library", lib.Name, "trigger", filePath)
		if w.jobRunner != nil {
			jobID, err := w.jobRunner.QueueLibraryScan(lib)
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
		return
	}
}
