package storage

import (
	"context"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const remoteImageMaxBytes = 16 << 20

func DownloadRemoteImage(ctx context.Context, imageURL, targetDir, targetStem string) (string, error) {
	if strings.TrimSpace(imageURL) == "" {
		return "", fmt.Errorf("image url is required")
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, imageURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8")
	req.Header.Set("Referer", imageReferer(imageURL))

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("image request failed with status %d", resp.StatusCode)
	}

	data, err := io.ReadAll(io.LimitReader(resp.Body, remoteImageMaxBytes+1))
	if err != nil {
		return "", err
	}
	if len(data) == 0 {
		return "", fmt.Errorf("image response was empty")
	}
	if len(data) > remoteImageMaxBytes {
		return "", fmt.Errorf("image exceeded %d bytes", remoteImageMaxBytes)
	}

	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return "", err
	}

	ext := imageExtension(resp.Header.Get("Content-Type"), imageURL, data)
	targetPath := filepath.Join(targetDir, targetStem+ext)
	tmpFile, err := os.CreateTemp(targetDir, targetStem+".tmp-*")
	if err != nil {
		return "", err
	}
	tmpPath := tmpFile.Name()
	defer os.Remove(tmpPath)

	if _, err := tmpFile.Write(data); err != nil {
		tmpFile.Close()
		return "", err
	}
	if err := tmpFile.Close(); err != nil {
		return "", err
	}
	if err := os.Rename(tmpPath, targetPath); err != nil {
		return "", err
	}

	return targetPath, nil
}

func imageReferer(rawURL string) string {
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return "https://book.douban.com/"
	}
	if strings.HasSuffix(parsed.Host, "doubanio.com") {
		return "https://book.douban.com/"
	}
	return parsed.Scheme + "://" + parsed.Host + "/"
}

func imageExtension(contentType, rawURL string, data []byte) string {
	switch normalizeContentType(contentType, data) {
	case "image/png":
		return ".png"
	case "image/webp":
		return ".webp"
	case "image/gif":
		return ".gif"
	case "image/bmp":
		return ".bmp"
	default:
		if ext := imageExtensionFromURL(rawURL); ext != "" {
			return ext
		}
		return ".jpg"
	}
}

func normalizeContentType(contentType string, data []byte) string {
	if parsed, _, err := mime.ParseMediaType(contentType); err == nil && parsed != "" {
		return parsed
	}
	return http.DetectContentType(data)
}

func imageExtensionFromURL(rawURL string) string {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return ""
	}
	switch strings.ToLower(filepath.Ext(parsed.Path)) {
	case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp":
		return strings.ToLower(filepath.Ext(parsed.Path))
	default:
		return ""
	}
}
