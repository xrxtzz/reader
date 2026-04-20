package config

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

type Config struct {
	Server     ServerConfig    `yaml:"server"`
	Storage    StorageConfig   `yaml:"storage"`
	Database   DatabaseConfig  `yaml:"database"`
	Search     SearchConfig    `yaml:"search"`
	Thumbnails ThumbnailConfig `yaml:"thumbnails"`
	Scanning   ScanningConfig  `yaml:"scanning"`
	Metadata   MetadataConfig  `yaml:"metadata"`
	Auth       AuthConfig      `yaml:"auth"`
}

type ServerConfig struct {
	Port    int    `yaml:"port"`
	BaseURL string `yaml:"base_url"`
}

type StorageConfig struct {
	RuntimeRoot string   `yaml:"runtime_root"`
	MediaRoots  []string `yaml:"media_roots"`
}

type DatabaseConfig struct {
	Path string `yaml:"path"`
}

type SearchConfig struct {
	IndexPath string `yaml:"index_path"`
}

type ThumbnailConfig struct {
	Path     string `yaml:"path"`
	MaxWidth int    `yaml:"max_width"`
}

type ScanningConfig struct {
	Watch    bool          `yaml:"watch"`
	Interval time.Duration `yaml:"interval"`
	Workers  int           `yaml:"workers"`
}

type MetadataConfig struct {
	Providers []string     `yaml:"providers"`
	Douban    DoubanConfig `yaml:"douban"`
	AutoFetch bool         `yaml:"auto_fetch"`
}

type DoubanConfig struct {
	RateLimit time.Duration `yaml:"rate_limit"`
}

type AuthConfig struct {
	JWTSecret       string        `yaml:"jwt_secret"`
	AccessTokenTTL  time.Duration `yaml:"access_token_ttl"`
	RefreshTokenTTL time.Duration `yaml:"refresh_token_ttl"`
	AdminUser       string        `yaml:"admin_user"`
	AdminPass       string        `yaml:"admin_pass"`
}

func Default() *Config {
	return &Config{
		Server: ServerConfig{
			Port: 8080,
		},
		Storage: StorageConfig{
			RuntimeRoot: "/data",
		},
		Database: DatabaseConfig{
			Path: "/data/reader.db",
		},
		Search: SearchConfig{
			IndexPath: "/data/search.bleve",
		},
		Thumbnails: ThumbnailConfig{
			Path:     "/data/thumbnails",
			MaxWidth: 300,
		},
		Scanning: ScanningConfig{
			Watch:    true,
			Interval: 6 * time.Hour,
			Workers:  2,
		},
		Metadata: MetadataConfig{
			Providers: []string{
				"google_books",
				"open_library",
				"douban",
				"crossref",
				"semantic_scholar",
				"arxiv",
				"bangumi",
				"mangadex",
			},
			Douban:    DoubanConfig{RateLimit: 2 * time.Second},
			AutoFetch: true,
		},
		Auth: AuthConfig{
			AccessTokenTTL:  15 * time.Minute,
			RefreshTokenTTL: 720 * time.Hour,
			AdminUser:       "admin",
		},
	}
}

func Load(path string) (*Config, error) {
	cfg := Default()

	if path != "" {
		data, err := os.ReadFile(path)
		if err != nil {
			if os.IsNotExist(err) {
				return cfg, nil
			}
			return nil, fmt.Errorf("read config: %w", err)
		}
		if err := yaml.Unmarshal(data, cfg); err != nil {
			return nil, fmt.Errorf("parse config: %w", err)
		}
	}

	// Environment variable overrides
	if v := os.Getenv("READER_PORT"); v != "" {
		fmt.Sscanf(v, "%d", &cfg.Server.Port)
	}
	if v := os.Getenv("READER_RUNTIME_ROOT"); v != "" {
		cfg.Storage.RuntimeRoot = v
	}
	if v := os.Getenv("READER_MEDIA_ROOTS"); v != "" {
		cfg.Storage.MediaRoots = splitCSV(v)
	}
	if v := os.Getenv("READER_DB_PATH"); v != "" {
		cfg.Database.Path = v
	}
	if v := os.Getenv("READER_METADATA_PROVIDERS"); v != "" {
		cfg.Metadata.Providers = splitCSV(v)
	}
	if v := os.Getenv("READER_JWT_SECRET"); v != "" {
		cfg.Auth.JWTSecret = v
	}
	if v := os.Getenv("READER_ADMIN_USER"); v != "" {
		cfg.Auth.AdminUser = v
	}
	if v := os.Getenv("READER_ADMIN_PASS"); v != "" {
		cfg.Auth.AdminPass = v
	}

	cfg.applyRuntimeDefaults()
	return cfg, nil
}

func (cfg *Config) applyRuntimeDefaults() {
	const (
		defaultRuntimeRoot = "/data"
		defaultDBPath      = "/data/reader.db"
		defaultSearchPath  = "/data/search.bleve"
		defaultThumbsPath  = "/data/thumbnails"
	)

	if cfg.Storage.RuntimeRoot == "" {
		cfg.Storage.RuntimeRoot = defaultRuntimeRoot
	}
	cfg.Storage.RuntimeRoot = filepath.Clean(cfg.Storage.RuntimeRoot)
	cfg.Storage.MediaRoots = normalizePaths(cfg.Storage.MediaRoots)

	if cfg.Database.Path == "" || (cfg.Database.Path == defaultDBPath && cfg.Storage.RuntimeRoot != defaultRuntimeRoot) {
		cfg.Database.Path = filepath.Join(cfg.Storage.RuntimeRoot, "reader.db")
	}
	if cfg.Search.IndexPath == "" || (cfg.Search.IndexPath == defaultSearchPath && cfg.Storage.RuntimeRoot != defaultRuntimeRoot) {
		cfg.Search.IndexPath = filepath.Join(cfg.Storage.RuntimeRoot, "search.bleve")
	}
	if cfg.Thumbnails.Path == "" || (cfg.Thumbnails.Path == defaultThumbsPath && cfg.Storage.RuntimeRoot != defaultRuntimeRoot) {
		cfg.Thumbnails.Path = filepath.Join(cfg.Storage.RuntimeRoot, "thumbnails")
	}
}

func splitCSV(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" {
			out = append(out, part)
		}
	}
	return out
}

func normalizePaths(paths []string) []string {
	out := make([]string, 0, len(paths))
	for _, path := range paths {
		if path == "" {
			continue
		}
		out = append(out, filepath.Clean(path))
	}
	return out
}
