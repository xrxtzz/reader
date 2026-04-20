package config

import (
	"fmt"
	"os"
	"time"

	"gopkg.in/yaml.v3"
)

type Config struct {
	Server     ServerConfig     `yaml:"server"`
	Database   DatabaseConfig   `yaml:"database"`
	Search     SearchConfig     `yaml:"search"`
	Thumbnails ThumbnailConfig  `yaml:"thumbnails"`
	Scanning   ScanningConfig   `yaml:"scanning"`
	Metadata   MetadataConfig   `yaml:"metadata"`
	Auth       AuthConfig       `yaml:"auth"`
}

type ServerConfig struct {
	Port    int    `yaml:"port"`
	BaseURL string `yaml:"base_url"`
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
	Providers []string       `yaml:"providers"`
	Douban    DoubanConfig   `yaml:"douban"`
	AutoFetch bool           `yaml:"auto_fetch"`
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
			Providers: []string{"douban", "google_books", "open_library"},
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
	if v := os.Getenv("READER_DB_PATH"); v != "" {
		cfg.Database.Path = v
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

	return cfg, nil
}
