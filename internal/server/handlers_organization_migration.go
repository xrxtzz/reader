package server

import (
	"database/sql"
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
)

type pendingOrganization struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Status    string `json:"status"`
	LibraryID string `json:"library_id,omitempty"`
}

type organizationOrphan struct {
	Kind        string `json:"kind"`
	LegacyID    string `json:"legacy_id"`
	ContentType string `json:"content_type"`
	ContentID   string `json:"content_id"`
}

func scanPending(rows *sql.Rows) (pendingOrganization, error) {
	var p pendingOrganization
	err := rows.Scan(&p.ID, &p.Name, &p.Status, &p.LibraryID)
	return p, err
}

func (s *Server) handleOrganizationMigration(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	shelves, err := queryAll(s.db, `SELECT id, name, migration_status, COALESCE(library_id, '') FROM shelves
		WHERE user_id = ? AND migration_status <> 'active' ORDER BY created_at, id`, []any{claims.UserID}, scanPending)
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	tags := []pendingOrganization{}
	orphans := []organizationOrphan{}
	if claims.Role == "admin" {
		if tags, err = queryAll(s.db, `SELECT id, name, migration_status, '' FROM tags WHERE migration_status <> 'active' ORDER BY normalized_name, id`, nil, scanPending); err != nil {
			s.writeV1OrgError(w, err)
			return
		}
		orphans, err = queryAll(s.db, `SELECT kind, legacy_id, content_type, content_id FROM organization_orphans ORDER BY kind, legacy_id, content_id`, nil,
			func(rows *sql.Rows) (organizationOrphan, error) {
				var o organizationOrphan
				err := rows.Scan(&o.Kind, &o.LegacyID, &o.ContentType, &o.ContentID)
				return o, err
			})
		if err != nil {
			s.writeV1OrgError(w, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"shelves": shelves, "tags": tags, "orphans": orphans})
}

func (s *Server) pendingShelf(claims *auth.Claims, id string) (pendingOrganization, error) {
	list, err := queryAll(s.db, `SELECT id, name, migration_status, COALESCE(library_id, '') FROM shelves
		WHERE id = ? AND user_id = ? AND migration_status <> 'active'`, []any{id, claims.UserID}, scanPending)
	if err != nil {
		return pendingOrganization{}, err
	}
	if len(list) == 0 {
		return pendingOrganization{}, notFound("pending shelf")
	}
	return list[0], nil
}

func (s *Server) handleResolveShelfMigration(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	pending, err := s.pendingShelf(claims, chi.URLParam(r, "id"))
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	var req struct {
		LibraryID string `json:"library_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.LibraryID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"library_id is required"})
		return
	}
	if pending.LibraryID != "" && pending.LibraryID != req.LibraryID {
		s.writeV1OrgError(w, orgFail(http.StatusUnprocessableEntity, "cross_collection_item", "shelf items belong to another collection"))
		return
	}
	if err := s.requireCollection(claims, req.LibraryID); err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	err = s.inTx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE shelves SET library_id = ?, migration_status = 'active', updated_at = ? WHERE id = ?`, req.LibraryID, db.Now(), pending.ID); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE organization_migrations SET library_id = ?, status = 'resolved' WHERE kind = 'shelf' AND target_id = ?`, req.LibraryID, pending.ID)
		return err
	})
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	sh, err := s.getShelf(claims, req.LibraryID, pending.ID)
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, toShelfResponse(sh))
}

func (s *Server) handleDiscardShelfMigration(w http.ResponseWriter, r *http.Request) {
	pending, err := s.pendingShelf(auth.UserFromContext(r.Context()), chi.URLParam(r, "id"))
	if err == nil {
		err = s.discardPending("shelf", "shelves", pending.ID)
	}
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) discardPending(kind, table, id string) error {
	return s.inTx(func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM "+table+" WHERE id = ?", id); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE organization_migrations SET status = 'discarded' WHERE kind = ? AND target_id = ?`, kind, id)
		return err
	})
}

func (s *Server) pendingTag(w http.ResponseWriter, r *http.Request) (pendingOrganization, bool) {
	if auth.UserFromContext(r.Context()).Role != "admin" {
		writeJSON(w, http.StatusForbidden, errorResponse{"admin only"})
		return pendingOrganization{}, false
	}
	list, err := queryAll(s.db, `SELECT id, name, migration_status, '' FROM tags WHERE id = ? AND migration_status <> 'active'`, []any{chi.URLParam(r, "id")}, scanPending)
	if err == nil && len(list) == 0 {
		err = notFound("pending tag")
	}
	if err != nil {
		s.writeV1OrgError(w, err)
		return pendingOrganization{}, false
	}
	return list[0], true
}

func (s *Server) handleResolveTagMigration(w http.ResponseWriter, r *http.Request) {
	claims := auth.UserFromContext(r.Context())
	pending, ok := s.pendingTag(w, r)
	if !ok {
		return
	}
	var req struct {
		LibraryID string `json:"library_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.LibraryID == "" {
		writeJSON(w, http.StatusBadRequest, errorResponse{"library_id is required"})
		return
	}
	if err := s.requireCollection(claims, req.LibraryID); err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	err := s.inTx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE tags SET library_id = ?, scope = 'collection_shared', migration_status = 'active', updated_at = ? WHERE id = ?`, req.LibraryID, db.Now(), pending.ID); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE organization_migrations SET library_id = ?, status = 'resolved' WHERE kind = 'tag' AND target_id = ?`, req.LibraryID, pending.ID)
		return err
	})
	if isUniqueViolation(err) {
		err = orgFail(http.StatusConflict, "already_exists", "a shared tag with this name already exists in the collection")
	}
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	t, err := s.getTag(claims, req.LibraryID, pending.ID)
	if err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, toTagResponse(t))
}

func (s *Server) handleDiscardTagMigration(w http.ResponseWriter, r *http.Request) {
	pending, ok := s.pendingTag(w, r)
	if !ok {
		return
	}
	if err := s.discardPending("tag", "tags", pending.ID); err != nil {
		s.writeV1OrgError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
