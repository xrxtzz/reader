package main

import (
	"database/sql"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/config"
	"github.com/xrxtzz/reader/internal/db"
	"github.com/xrxtzz/reader/internal/metadata"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/scanner"
	"github.com/xrxtzz/reader/internal/search"
	"github.com/xrxtzz/reader/internal/server"
	"github.com/xrxtzz/reader/internal/storage"
	"github.com/xrxtzz/reader/web"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	// Load config
	configPath := resolveConfigPath()
	cfg, err := config.Load(configPath)
	if err != nil {
		slog.Error("failed to load config", "error", err)
		os.Exit(1)
	}

	// Ensure data directories exist
	for _, dir := range []string{
		cfg.Storage.RuntimeRoot,
		filepath.Dir(cfg.Database.Path),
		cfg.Thumbnails.Path,
		filepath.Dir(cfg.Search.IndexPath),
		storage.UploadsRoot(cfg.Storage.RuntimeRoot),
		storage.QuarantineRoot(cfg.Storage.RuntimeRoot),
		storage.DerivedTextRoot(cfg.Storage.RuntimeRoot),
	} {
		if dir != "" {
			os.MkdirAll(dir, 0755)
		}
	}

	// Open database
	database, err := db.Open(cfg.Database.Path)
	if err != nil {
		slog.Error("failed to open database", "error", err)
		os.Exit(1)
	}
	defer database.Close()

	// Run migrations
	if err := db.Migrate(database); err != nil {
		slog.Error("failed to run migrations", "error", err)
		os.Exit(1)
	}

	// Initialize auth service
	jwtSecret := cfg.Auth.JWTSecret
	if jwtSecret == "" {
		jwtSecret = "change-me-in-production"
		slog.Warn("using default JWT secret, set READER_JWT_SECRET in production")
	}
	authService := auth.NewService(database, jwtSecret, cfg.Auth.AccessTokenTTL, cfg.Auth.RefreshTokenTTL)

	// Create initial admin user
	if err := authService.EnsureAdmin(cfg.Auth.AdminUser, cfg.Auth.AdminPass); err != nil {
		slog.Error("failed to ensure admin user", "error", err)
		os.Exit(1)
	}

	// Initialize search index
	searchIdx, err := search.Open(cfg.Search.IndexPath, logger)
	if err != nil {
		slog.Error("failed to open search index", "error", err)
		os.Exit(1)
	}
	defer searchIdx.Close()

	// Initialize metadata service
	metaSvc := metadata.NewService(database, logger)
	if err := registerConfiguredMetadataProviders(metaSvc, cfg.Metadata); err != nil {
		slog.Error("failed to register metadata providers", "error", err)
		os.Exit(1)
	}

	// Initialize scanner
	sc := scanner.New(database, logger, searchIdx)
	sc.SetMetadataService(metaSvc, cfg.Metadata.AutoFetch)
	sc.SetThumbnailRoot(cfg.Thumbnails.Path)
	scanJobs := scanner.NewScanJobRunner(database, logger, sc.ScanLibrary)

	// Initialize server
	srv := server.New(database, authService, searchIdx, metaSvc)
	srv.SetRuntimeRoot(cfg.Storage.RuntimeRoot)
	srv.SetThumbnailRoot(cfg.Thumbnails.Path)
	srv.SetMetadataAutoFetchDefault(cfg.Metadata.AutoFetch)
	srv.SetAllowedMediaRoots(cfg.Storage.MediaRoots)
	srv.SetScanCallback(func(lib model.Library) error {
		return sc.ScanLibrary(lib)
	})

	// Start periodic scanning if configured
	if cfg.Scanning.Interval > 0 {
		go runPeriodicScan(database, scanJobs, cfg.Scanning.Interval, logger)
	}

	// Start filesystem watcher if configured
	if cfg.Scanning.Watch {
		watcher, err := scanner.NewWatcher(database, sc, scanJobs, logger)
		if err != nil {
			slog.Warn("failed to create file watcher", "error", err)
		} else {
			defer watcher.Close()
			watcher.Start()
			watcher.WatchAllLibraries()
			srv.SetLibrariesChangedCallback(watcher.Sync)
		}
	}

	// Serve frontend assets, preferring local dist files during development.
	webFS, webSource, err := resolveFrontendFS()
	if err != nil {
		slog.Error("failed to load frontend assets", "error", err)
		os.Exit(1)
	}
	slog.Info("frontend assets ready", "source", webSource)
	srv.ServeSPA(webFS)

	addr := fmt.Sprintf(":%d", cfg.Server.Port)
	slog.Info("starting server", "addr", addr)
	if err := http.ListenAndServe(addr, srv); err != nil {
		slog.Error("server error", "error", err)
		os.Exit(1)
	}
}

func resolveConfigPath() string {
	if explicit := os.Getenv("READER_CONFIG"); explicit != "" {
		return explicit
	}

	runtimeRoot := os.Getenv("READER_RUNTIME_ROOT")
	if runtimeRoot == "" {
		runtimeRoot = config.Default().Storage.RuntimeRoot
	}

	return filepath.Join(filepath.Clean(runtimeRoot), "config", "config.yaml")
}

func resolveFrontendFS() (fs.FS, string, error) {
	if override := os.Getenv("READER_WEB_DIST_DIR"); override != "" {
		webFS, err := resolveFrontendDir(override)
		if err != nil {
			return nil, "", fmt.Errorf("resolve READER_WEB_DIST_DIR: %w", err)
		}
		return webFS, fmt.Sprintf("filesystem:%s", filepath.Clean(override)), nil
	}

	if webFS, err := resolveFrontendDir(filepath.Join("web", "dist")); err == nil {
		return webFS, "filesystem:web/dist", nil
	}

	webFS, err := fs.Sub(web.DistFS, "dist")
	if err != nil {
		return nil, "", fmt.Errorf("load embedded dist: %w", err)
	}

	return webFS, "embedded:dist", nil
}

func resolveFrontendDir(dir string) (fs.FS, error) {
	cleanDir := filepath.Clean(dir)

	info, err := os.Stat(cleanDir)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("%s is not a directory", cleanDir)
	}
	if _, err := os.Stat(filepath.Join(cleanDir, "index.html")); err != nil {
		return nil, err
	}

	return os.DirFS(cleanDir), nil
}

func runPeriodicScan(database *sql.DB, jobRunner *scanner.ScanJobRunner, interval time.Duration, logger *slog.Logger) {
	logger.Info("periodic scan enabled", "interval", interval)
	// Initial scan on startup after a short delay
	time.Sleep(10 * time.Second)
	scanAllLibraries(database, jobRunner, logger)

	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for range ticker.C {
		scanAllLibraries(database, jobRunner, logger)
	}
}

func scanAllLibraries(database *sql.DB, jobRunner *scanner.ScanJobRunner, logger *slog.Logger) {
	rows, err := database.Query("SELECT " + model.LibrarySelectColumns + " FROM libraries")
	if err != nil {
		logger.Error("periodic scan: failed to list libraries", "error", err)
		return
	}
	defer rows.Close()

	for rows.Next() {
		lib, err := model.ScanLibraryRow(rows)
		if err != nil {
			continue
		}
		logger.Info("periodic scan starting", "library", lib.Name)
		jobID, err := jobRunner.QueueLibraryScan(lib, model.JobRuntimeDetails{
			Stage:      model.JobStageAccepted,
			Progress:   0,
			SourceType: model.JobSourceScheduler,
			SourcePath: lib.Path,
			Message:    "Queued periodic scan",
		}, model.JobQueueOptions{Retryable: true})
		if err != nil {
			logger.Error("periodic scan failed to queue", "library", lib.Name, "error", err)
			continue
		}
		logger.Info("periodic scan queued", "library", lib.Name, "job_id", jobID)
	}
}
