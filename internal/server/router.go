package server

import (
	"database/sql"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/metadata"
	"github.com/xrxtzz/reader/internal/model"
	"github.com/xrxtzz/reader/internal/search"
	"github.com/xrxtzz/reader/internal/storage"
)

type Server struct {
	db                       *sql.DB
	auth                     *auth.Service
	router                   chi.Router
	searchIndex              *search.Index
	metadata                 *metadata.Service
	log                      *slog.Logger
	runtimeRoot              string
	thumbnailRoot            string
	mediaRoots               []string
	metadataAutoFetchDefault bool
	onScanRequest            func(model.Library) error
	onLibrariesChanged       func()
}

func New(db *sql.DB, authService *auth.Service, searchIdx *search.Index, metaSvc *metadata.Service) *Server {
	s := &Server{
		db:            db,
		auth:          authService,
		searchIndex:   searchIdx,
		metadata:      metaSvc,
		log:           slog.Default(),
		runtimeRoot:   storage.RuntimeRoot(""),
		thumbnailRoot: storage.ThumbnailRoot(""),
	}
	s.setupRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.router.ServeHTTP(w, r)
}

func (s *Server) setupRoutes() {
	r := chi.NewRouter()

	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	// Public routes
	r.Route("/api/v1", func(r chi.Router) {
		r.Post("/auth/login", s.handleLogin)
		r.Post("/auth/refresh", s.handleRefresh)

		// Protected routes
		r.Group(func(r chi.Router) {
			r.Use(s.auth.Middleware)

			// Current user
			r.Get("/auth/me", s.handleGetCurrentUser)

			// Users (admin)
			r.Get("/users", s.handleListUsers)
			r.Post("/users", s.handleCreateUser)
			r.Get("/users/{id}", s.handleGetUser)
			r.Put("/users/{id}", s.handleUpdateUser)
			r.Delete("/users/{id}", s.handleDeleteUser)

			// Libraries
			r.Get("/libraries", s.handleListLibraries)
			r.Get("/libraries/sources", s.handleListLibrarySources)
			r.Get("/libraries/directories", s.handleListLibraryDirectories)
			r.Post("/libraries", s.handleCreateLibrary)
			r.Get("/libraries/{id}", s.handleGetLibrary)
			r.Put("/libraries/{id}", s.handleUpdateLibrary)
			r.Delete("/libraries/{id}", s.handleDeleteLibrary)
			r.Get("/libraries/{id}/access", s.handleGetLibraryAccess)
			r.Put("/libraries/{id}/access", s.handleUpdateLibraryAccess)
			r.Get("/libraries/{id}/sources", s.handleListLibraryIngestionSources)
			r.Post("/libraries/{id}/sources", s.handleCreateLibraryIngestionSource)
			r.Put("/libraries/{id}/sources/{sourceId}", s.handleUpdateLibraryIngestionSource)
			r.Delete("/libraries/{id}/sources/{sourceId}", s.handleDeleteLibraryIngestionSource)
			r.Post("/libraries/{id}/scan", s.handleScanLibrary)
			r.Post("/libraries/{id}/import", s.handleImportLibrary)
			r.Post("/libraries/{id}/upload", s.handleUploadLibrary)

			// Jobs
			r.Get("/jobs", s.handleListJobs)
			r.Post("/jobs/{id}/retry", s.handleRetryJob)
			r.Get("/quarantine", s.handleListQuarantineEntries)

			// Books
			r.Get("/books", s.handleListBooks)
			r.Get("/books/{id}", s.handleGetBook)
			r.Put("/books/{id}", s.handleUpdateBook)
			r.Get("/books/{id}/cover", s.handleBookCover)
			r.Get("/books/{id}/file", s.handleBookFile)
			r.Get("/books/{id}/stream", s.handleBookStream)

			// Manga
			r.Get("/manga", s.handleListManga)
			r.Get("/manga/{id}", s.handleGetManga)
			r.Put("/manga/{id}", s.handleUpdateManga)
			r.Get("/manga/{id}/cover", s.handleMangaCover)
			r.Get("/manga/{seriesId}/chapters/{chapterId}/pages", s.handleMangaPages)
			r.Get("/manga/{seriesId}/chapters/{chapterId}/pages/{pageNum}", s.handleMangaPage)

			// Papers
			r.Get("/papers", s.handleListPapers)
			r.Get("/papers/{id}", s.handleGetPaper)
			r.Put("/papers/{id}", s.handleUpdatePaper)
			r.Get("/papers/{id}/cover", s.handlePaperCover)
			r.Get("/papers/{id}/file", s.handlePaperFile)
			r.Get("/papers/{id}/stream", s.handlePaperStream)
			r.Get("/papers/{id}/citations", s.handlePaperCitations)

			// Progress & Bookmarks
			r.Get("/progress/{contentType}/{contentId}", s.handleGetProgress)
			r.Put("/progress/{contentType}/{contentId}", s.handleUpdateProgress)
			r.Get("/progress/batch/{contentType}", s.handleBatchGetProgress)
			r.Get("/bookmarks/{contentType}/{contentId}", s.handleListBookmarks)
			r.Post("/bookmarks/{contentType}/{contentId}", s.handleCreateBookmark)
			r.Delete("/bookmarks/{id}", s.handleDeleteBookmark)

			// Tags
			r.Get("/tags", s.handleListTags)
			r.Post("/tags", s.handleCreateTag)
			r.Delete("/tags/{id}", s.handleDeleteTag)
			r.Get("/tags/{contentType}/{contentId}", s.handleGetContentTags)
			r.Post("/tags/{contentType}/{contentId}", s.handleTagContent)
			r.Delete("/tags/{contentType}/{contentId}/{tagId}", s.handleUntagContent)

			// Shelves
			r.Get("/shelves", s.handleListShelves)
			r.Post("/shelves", s.handleCreateShelf)
			r.Get("/shelves/{id}", s.handleGetShelf)
			r.Put("/shelves/{id}", s.handleUpdateShelf)
			r.Delete("/shelves/{id}", s.handleDeleteShelf)
			r.Post("/shelves/{id}/items", s.handleAddShelfItem)
			r.Delete("/shelves/{id}/items/{contentType}/{contentId}", s.handleRemoveShelfItem)

			r.Get("/organization/migration", s.handleOrganizationMigration)
			r.Post("/organization/migration/shelves/{id}", s.handleResolveShelfMigration)
			r.Delete("/organization/migration/shelves/{id}", s.handleDiscardShelfMigration)
			r.Post("/organization/migration/tags/{id}", s.handleResolveTagMigration)
			r.Delete("/organization/migration/tags/{id}", s.handleDiscardTagMigration)

			// Metadata refresh
			r.Get("/metadata/providers", s.handleListMetadataProviders)
			r.Post("/books/{id}/metadata/refresh", s.handleRefreshBookMetadata)
			r.Post("/manga/{id}/metadata/refresh", s.handleRefreshMangaMetadata)
			r.Post("/papers/{id}/metadata/refresh", s.handleRefreshPaperMetadata)

			// Search
			r.Get("/search", s.handleSearch)
		})
	})

	s.mountOrganizationRoutes(r)

	// OPDS (Basic Auth)
	r.Route("/opds", func(r chi.Router) {
		r.Get("/v1.2/catalog.xml", s.handleOPDSCatalog)
	})

	s.router = r
}
