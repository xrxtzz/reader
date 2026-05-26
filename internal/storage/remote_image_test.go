package storage

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestDownloadRemoteImageSendsBrowserHeaders(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("User-Agent") == "" {
			t.Fatal("expected user agent header")
		}
		if r.Header.Get("Accept") == "" {
			t.Fatal("expected accept header")
		}
		if r.Header.Get("Referer") != serverReferer(r) {
			t.Fatalf("unexpected referer %q", r.Header.Get("Referer"))
		}
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte{0xff, 0xd8, 0xff, 0xd9})
	}))
	defer server.Close()

	targetDir := t.TempDir()
	path, err := DownloadRemoteImage(context.Background(), server.URL+"/cover.jpg", targetDir, "cover")
	if err != nil {
		t.Fatalf("DownloadRemoteImage: %v", err)
	}
	if path != filepath.Join(targetDir, "cover.jpg") {
		t.Fatalf("unexpected target path %q", path)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("expected downloaded image: %v", err)
	}
}

func serverReferer(r *http.Request) string {
	return "http://" + r.Host + "/"
}
