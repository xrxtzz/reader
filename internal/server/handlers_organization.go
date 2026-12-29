package server

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/xrxtzz/reader/internal/auth"
	"github.com/xrxtzz/reader/internal/db"
)

func (s *Server) mountOrganizationRoutes(r chi.Router) {
	r.Route("/api/v2", func(r chi.Router) {
		r.Use(s.auth.Middleware)

		r.Get("/organization/shelves", s.v2(s.v2AllShelves))
		r.Get("/organization/tags", s.v2(s.v2AllTags))

		r.Route("/collections/{collectionID}", func(r chi.Router) {
			r.Use(s.collectionMiddleware)

			r.Get("/shelves", s.v2(s.v2ListShelves))
			r.Post("/shelves", s.v2(s.v2CreateShelf))
			r.Get("/shelves/{shelfID}", s.v2(s.v2GetShelf))
			r.Put("/shelves/{shelfID}", s.v2(s.v2UpdateShelf))
			r.Delete("/shelves/{shelfID}", s.v2(s.v2DeleteShelf))
			r.Post("/shelves/{shelfID}/items", s.v2(s.v2AddShelfItem))
			r.Delete("/shelves/{shelfID}/items/{itemType}/{itemID}", s.v2(s.v2RemoveShelfItem))
			r.Put("/shelves/{shelfID}/order", s.v2(s.v2ReorderShelf))

			r.Get("/tags", s.v2(s.v2ListTags))
			r.Post("/tags", s.v2(s.v2CreateTag))
			r.Delete("/tags/{tagID}", s.v2(s.v2DeleteTag))
			r.Get("/tags/{tagID}/items", s.v2(s.v2TagItems))
			r.Post("/items/{itemType}/{itemID}/tags", s.v2(s.v2AssignTag))
			r.Delete("/items/{itemType}/{itemID}/tags/{tagID}", s.v2(s.v2UnassignTag))
			r.Get("/items/{itemType}/{itemID}/organization", s.v2(s.v2ItemOrganization))
		})
	})
}

type v2Request struct {
	*http.Request
	claims     *auth.Claims
	collection string
}

func (r v2Request) param(name string) string { return chi.URLParam(r.Request, name) }

func (r v2Request) item() catalogItemRef {
	return catalogItemRef{Type: r.param("itemType"), ID: r.param("itemID")}
}

func (r v2Request) decode(dst any) error {
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(dst); err != nil {
		return badRequest("invalid request body")
	}
	return nil
}

type v2Handler func(v2Request) (int, any, error)

func (s *Server) v2(h v2Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		status, body, err := h(v2Request{Request: r, claims: auth.UserFromContext(r.Context()), collection: chi.URLParam(r, "collectionID")})
		if err != nil {
			s.writeV2Error(w, err)
			return
		}
		if body == nil {
			w.WriteHeader(status)
			return
		}
		writeJSON(w, status, body)
	}
}

func (s *Server) collectionMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := s.requireCollection(auth.UserFromContext(r.Context()), chi.URLParam(r, "collectionID")); err != nil {
			s.writeV2Error(w, err)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) writeV2Error(w http.ResponseWriter, err error) {
	oe := asOrgError(err)
	if oe.status >= 500 {
		s.log.Error("organization request failed", "error", err)
	}
	writeJSON(w, oe.status, map[string]any{"error": map[string]string{"code": oe.code, "message": oe.message}})
}

type pageInfo struct {
	Page    int  `json:"page"`
	Limit   int  `json:"limit"`
	Total   int  `json:"total"`
	HasMore bool `json:"has_more"`
}

type listResponse[T any] struct {
	Data []T      `json:"data"`
	Page pageInfo `json:"page"`
}

func pageParams(r v2Request) (int, int, error) {
	page, limit := 1, 50
	if v := r.URL.Query().Get("page"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return 0, 0, badRequest("page must be at least 1")
		}
		page = n
	}
	if v := r.URL.Query().Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 100 {
			return 0, 0, badRequest("limit must be between 1 and 100")
		}
		limit = n
	}
	return page, limit, nil
}

func paginate[T any](r v2Request, all []T) (int, any, error) {
	page, limit, err := pageParams(r)
	if err != nil {
		return 0, nil, err
	}
	start := min((page-1)*limit, len(all))
	end := min(start+limit, len(all))
	return http.StatusOK, listResponse[T]{Data: all[start:end], Page: pageInfo{Page: page, Limit: limit, Total: len(all), HasMore: end < len(all)}}, nil
}

func (s *Server) aggregationCollection(r v2Request) (string, error) {
	id := r.URL.Query().Get("collection_id")
	if id == "" {
		return "", nil
	}
	return id, s.requireCollection(r.claims, id)
}

func (s *Server) v2AllShelves(r v2Request) (int, any, error) {
	id, err := s.aggregationCollection(r)
	if err != nil {
		return 0, nil, err
	}
	shelves, err := s.listShelves(r.claims, id)
	if err != nil {
		return 0, nil, err
	}
	return paginate(r, shelves)
}

func (s *Server) v2AllTags(r v2Request) (int, any, error) {
	id, err := s.aggregationCollection(r)
	if err != nil {
		return 0, nil, err
	}
	tags, err := s.listTags(r.claims, id, r.URL.Query().Get("scope"))
	if err != nil {
		return 0, nil, err
	}
	return paginate(r, tags)
}

type shelfItemSummary struct {
	ShelfID  string         `json:"shelf_id"`
	Item     contentSummary `json:"item"`
	Position int            `json:"position"`
	AddedAt  db.Time        `json:"added_at"`
}

type shelfDetail struct {
	Shelf shelfResource      `json:"shelf"`
	Items []shelfItemSummary `json:"items"`
}

func (s *Server) shelfDetail(claims *auth.Claims, sh shelfResource) (shelfDetail, error) {
	rows, err := shelfItemRows(s.db, sh.ID)
	if err != nil {
		return shelfDetail{}, err
	}
	refs := make([]catalogItemRef, len(rows))
	byRef := map[catalogItemRef]shelfItemRow{}
	for i, row := range rows {
		refs[i] = row.ref
		byRef[row.ref] = row
	}
	summaries, err := s.contentSummaries(claims, sh.CollectionID, refs)
	if err != nil {
		return shelfDetail{}, err
	}
	detail := shelfDetail{Shelf: sh, Items: make([]shelfItemSummary, 0, len(summaries))}
	for _, c := range summaries {
		row := byRef[catalogItemRef{Type: c.Type, ID: c.ID}]
		detail.Items = append(detail.Items, shelfItemSummary{ShelfID: sh.ID, Item: c, Position: row.position, AddedAt: row.addedAt})
	}
	return detail, nil
}

func (s *Server) v2ListShelves(r v2Request) (int, any, error) {
	shelves, err := s.listShelves(r.claims, r.collection)
	if err != nil {
		return 0, nil, err
	}
	return paginate(r, shelves)
}

func (s *Server) v2CreateShelf(r v2Request) (int, any, error) {
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Visibility  string `json:"visibility"`
	}
	if err := r.decode(&req); err != nil {
		return 0, nil, err
	}
	sh, err := s.createShelf(r.claims, r.collection, req.Name, req.Description, req.Visibility)
	return http.StatusCreated, sh, err
}

func (s *Server) v2GetShelf(r v2Request) (int, any, error) {
	sh, err := s.getShelf(r.claims, r.collection, r.param("shelfID"))
	if err != nil {
		return 0, nil, err
	}
	detail, err := s.shelfDetail(r.claims, sh)
	return http.StatusOK, detail, err
}

func (s *Server) v2UpdateShelf(r v2Request) (int, any, error) {
	sh, err := s.ownedShelf(r.claims, r.collection, r.param("shelfID"))
	if err != nil {
		return 0, nil, err
	}
	var req struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
		Visibility  *string `json:"visibility"`
	}
	if err := r.decode(&req); err != nil {
		return 0, nil, err
	}
	updated, err := s.updateShelf(r.claims, sh, req.Name, req.Description, req.Visibility)
	return http.StatusOK, updated, err
}

func (s *Server) v2DeleteShelf(r v2Request) (int, any, error) {
	sh, err := s.ownedShelf(r.claims, r.collection, r.param("shelfID"))
	if err != nil {
		return 0, nil, err
	}
	return http.StatusNoContent, nil, s.deleteShelf(sh)
}

func (s *Server) v2AddShelfItem(r v2Request) (int, any, error) {
	sh, err := s.ownedShelf(r.claims, r.collection, r.param("shelfID"))
	if err != nil {
		return 0, nil, err
	}
	var req struct {
		Item     catalogItemRef `json:"item"`
		Position *int           `json:"position"`
	}
	if err := r.decode(&req); err != nil {
		return 0, nil, err
	}
	return http.StatusCreated, actionOK, s.addShelfItem(r.claims, sh, req.Item, req.Position)
}

var actionOK = map[string]string{"status": "ok"}

func (s *Server) v2RemoveShelfItem(r v2Request) (int, any, error) {
	sh, err := s.ownedShelf(r.claims, r.collection, r.param("shelfID"))
	if err != nil {
		return 0, nil, err
	}
	return http.StatusNoContent, nil, s.removeShelfItem(sh, r.item())
}

func (s *Server) v2ReorderShelf(r v2Request) (int, any, error) {
	sh, err := s.ownedShelf(r.claims, r.collection, r.param("shelfID"))
	if err != nil {
		return 0, nil, err
	}
	var req struct {
		OrderedItems []catalogItemRef `json:"ordered_items"`
	}
	if err := r.decode(&req); err != nil {
		return 0, nil, err
	}
	if err := s.reorderShelf(sh, req.OrderedItems); err != nil {
		return 0, nil, err
	}
	sh, err = s.getShelf(r.claims, r.collection, sh.ID)
	if err != nil {
		return 0, nil, err
	}
	detail, err := s.shelfDetail(r.claims, sh)
	return http.StatusOK, detail, err
}

func (s *Server) v2ListTags(r v2Request) (int, any, error) {
	tags, err := s.listTags(r.claims, r.collection, r.URL.Query().Get("scope"))
	if err != nil {
		return 0, nil, err
	}
	return paginate(r, tags)
}

func (s *Server) v2CreateTag(r v2Request) (int, any, error) {
	var req struct {
		Scope string `json:"scope"`
		Name  string `json:"name"`
	}
	if err := r.decode(&req); err != nil {
		return 0, nil, err
	}
	t, err := s.createTag(r.claims, r.collection, req.Scope, req.Name)
	return http.StatusCreated, t, err
}

func (s *Server) v2DeleteTag(r v2Request) (int, any, error) {
	t, err := s.getTag(r.claims, r.collection, r.param("tagID"))
	if err != nil {
		return 0, nil, err
	}
	return http.StatusNoContent, nil, s.deleteTag(r.claims, t)
}

func (s *Server) v2TagItems(r v2Request) (int, any, error) {
	t, err := s.getTag(r.claims, r.collection, r.param("tagID"))
	if err != nil {
		return 0, nil, err
	}
	page, limit, err := pageParams(r)
	if err != nil {
		return 0, nil, err
	}
	var total int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM tag_assignments WHERE tag_id = ?`, t.ID).Scan(&total); err != nil {
		return 0, nil, err
	}
	offset := (page - 1) * limit
	refs, err := queryAll(s.db, `SELECT content_type, content_id FROM tag_assignments WHERE tag_id = ?
		ORDER BY created_at DESC, content_id LIMIT ? OFFSET ?`, []any{t.ID, limit, offset}, func(rows *sql.Rows) (catalogItemRef, error) {
		var ref catalogItemRef
		err := rows.Scan(&ref.Type, &ref.ID)
		return ref, err
	})
	if err != nil {
		return 0, nil, err
	}
	items, err := s.contentSummaries(r.claims, t.CollectionID, refs)
	if err != nil {
		return 0, nil, err
	}
	return http.StatusOK, listResponse[contentSummary]{Data: items, Page: pageInfo{Page: page, Limit: limit, Total: total, HasMore: offset+len(refs) < total}}, nil
}

func (s *Server) v2AssignTag(r v2Request) (int, any, error) {
	var req struct {
		TagID string `json:"tag_id"`
	}
	if err := r.decode(&req); err != nil {
		return 0, nil, err
	}
	if req.TagID == "" {
		return 0, nil, badRequest("tag_id is required")
	}
	item := r.item()
	created, err := s.assignTag(r.claims, r.collection, item, req.TagID)
	if err != nil {
		return 0, nil, err
	}
	return http.StatusOK, map[string]any{"tag_id": req.TagID, "item": item, "created_at": created}, nil
}

func (s *Server) v2UnassignTag(r v2Request) (int, any, error) {
	return http.StatusNoContent, nil, s.unassignTag(r.claims, r.collection, r.item(), r.param("tagID"))
}

func (s *Server) v2ItemOrganization(r v2Request) (int, any, error) {
	item := r.item()
	if err := s.requireCollectionItem(r.claims, r.collection, item); err != nil {
		if asOrgError(err).status == http.StatusUnprocessableEntity {
			err = notFound("item")
		}
		return 0, nil, err
	}
	orgs, err := s.itemOrganizations(r.claims, r.collection, []catalogItemRef{item})
	if err != nil {
		return 0, nil, err
	}
	return http.StatusOK, orgs[item], nil
}
