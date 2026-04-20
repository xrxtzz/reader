package server

import (
	"io/fs"
	"net/http"
	"strings"
)

// ServeSPA configures the router to serve a single-page application.
// All non-API routes fall through to index.html.
func (s *Server) ServeSPA(webFS fs.FS) {
	fileServer := http.FileServer(http.FS(webFS))

	s.router.NotFound(func(w http.ResponseWriter, r *http.Request) {
		// If the request is for an API or OPDS path, return 404
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/opds/") {
			http.Error(w, `{"error":"not found"}`, http.StatusNotFound)
			return
		}

		// Try to serve the static file
		path := r.URL.Path
		if path == "/" {
			path = "/index.html"
		}

		// Check if the file exists
		f, err := webFS.Open(strings.TrimPrefix(path, "/"))
		if err == nil {
			f.Close()
			fileServer.ServeHTTP(w, r)
			return
		}

		// Fallback to index.html for SPA routing
		r.URL.Path = "/"
		fileServer.ServeHTTP(w, r)
	})
}
