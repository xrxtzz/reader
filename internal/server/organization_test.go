package server

import (
	"net/http"
	"testing"
)

func orgCall[T any](t *testing.T, f accessFixture, token, method, path string, body any, want int) T {
	t.Helper()
	resp := performJSONRequest(t, f.srv, token, method, path, body)
	if resp.Code != want {
		t.Fatalf("%s %s: expected %d, got %d: %s", method, path, want, resp.Code, resp.Body.String())
	}
	var out T
	if resp.Body.Len() > 0 {
		decodeJSONResponse(t, resp, &out)
	}
	return out
}

type anyBody = map[string]any

func bookRef(id string) catalogItemRef { return catalogItemRef{Type: "book", ID: id} }

func TestCollectionShelves(t *testing.T) {
	f := newAccessFixture(t)
	base := "/api/v2/collections/" + f.publicLib + "/shelves"
	second := insertAccessTestBook(t, f.db, f.publicLib, "Second")

	shelf := orgCall[shelfResource](t, f, f.readerToken, "POST", base, anyBody{"name": " Reading ", "owner_user_id": "forged"}, 201)
	if shelf.OwnerUserID != f.readerID || shelf.CollectionID != f.publicLib || shelf.Visibility != shelfPrivate || shelf.Name != "Reading" {
		t.Fatalf("unexpected shelf: %+v", shelf)
	}
	path := base + "/" + shelf.ID
	orgCall[anyBody](t, f, f.readerToken, "POST", path+"/items", anyBody{"item": bookRef(f.publicBook)}, 201)
	orgCall[anyBody](t, f, f.readerToken, "POST", path+"/items", anyBody{"item": bookRef(second), "position": 1}, 201)
	orgCall[anyBody](t, f, f.readerToken, "POST", path+"/items", anyBody{"item": bookRef(second)}, 409)
	orgCall[anyBody](t, f, f.readerToken, "POST", path+"/items", anyBody{"item": bookRef("missing")}, 404)
	orgCall[anyBody](t, f, f.readerToken, "POST", path+"/items", anyBody{"item": bookRef(f.privateBook)}, 404)

	detail := orgCall[shelfDetail](t, f, f.readerToken, "GET", path, nil, 200)
	if detail.Shelf.ItemCount != 2 || len(detail.Items) != 2 || detail.Items[0].Item.ID != second || detail.Items[0].Item.Title != "Second" {
		t.Fatalf("unexpected detail: %+v", detail)
	}
	if o := detail.Items[0].Item.Organization; o == nil || len(o.Shelves) != 1 || detail.Items[0].Item.Format != "epub" {
		t.Fatalf("summary missing fields: %+v", detail.Items[0].Item)
	}

	orgCall[anyBody](t, f, f.readerToken, "PUT", path+"/order", anyBody{"ordered_items": []catalogItemRef{bookRef(second)}}, 422)
	orgCall[anyBody](t, f, f.readerToken, "PUT", path+"/order", anyBody{"ordered_items": []catalogItemRef{bookRef(second), bookRef(second)}}, 422)
	detail = orgCall[shelfDetail](t, f, f.readerToken, "PUT", path+"/order", anyBody{"ordered_items": []catalogItemRef{bookRef(f.publicBook), bookRef(second)}}, 200)
	if detail.Items[0].Item.ID != f.publicBook || detail.Items[1].Position != 2 {
		t.Fatalf("unexpected order: %+v", detail.Items)
	}

	_, other := createAccessTestUser(t, f.srv, "other")
	orgCall[anyBody](t, f, other, "GET", path, nil, 404)
	orgCall[anyBody](t, f, f.adminToken, "GET", path, nil, 404)
	orgCall[shelfResource](t, f, f.readerToken, "PUT", path, anyBody{"visibility": shelfMembers}, 200)
	orgCall[shelfDetail](t, f, other, "GET", path, nil, 200)
	orgCall[anyBody](t, f, other, "DELETE", path+"/items/book/"+second, nil, 403)
	orgCall[anyBody](t, f, f.adminToken, "DELETE", path, nil, 403)

	adminPrivate := "/api/v2/collections/" + f.privateLib + "/shelves"
	orgCall[anyBody](t, f, f.readerToken, "GET", adminPrivate, nil, 403)
	orgCall[anyBody](t, f, f.adminToken, "GET", adminPrivate+"/"+shelf.ID, nil, 404)
	privateShelf := orgCall[shelfResource](t, f, f.adminToken, "POST", adminPrivate, anyBody{"name": "Hidden", "visibility": shelfMembers}, 201)
	orgCall[anyBody](t, f, f.adminToken, "POST", adminPrivate+"/"+privateShelf.ID+"/items", anyBody{"item": bookRef(f.publicBook)}, 422)
	all := orgCall[listResponse[shelfResource]](t, f, f.readerToken, "GET", "/api/v2/organization/shelves", nil, 200)
	if all.Page.Total != 1 || all.Data[0].ID != shelf.ID {
		t.Fatalf("unexpected aggregation: %+v", all)
	}

	orgCall[anyBody](t, f, f.readerToken, "DELETE", path+"/items/book/"+f.publicBook, nil, 204)
	detail = orgCall[shelfDetail](t, f, f.readerToken, "GET", path, nil, 200)
	if len(detail.Items) != 1 || detail.Items[0].Position != 1 {
		t.Fatalf("unexpected items after removal: %+v", detail.Items)
	}
	orgCall[anyBody](t, f, f.readerToken, "DELETE", path, nil, 204)
}

func TestCollectionTags(t *testing.T) {
	f := newAccessFixture(t)
	coll := "/api/v2/collections/" + f.publicLib
	item := coll + "/items/book/" + f.publicBook
	_, other := createAccessTestUser(t, f.srv, "other")

	orgCall[anyBody](t, f, f.readerToken, "POST", coll+"/tags", anyBody{"name": "x"}, 400)
	mine := orgCall[tagResource](t, f, f.readerToken, "POST", coll+"/tags", anyBody{"name": "Todo", "scope": tagPersonal}, 201)
	if mine.OwnerUserID != f.readerID {
		t.Fatalf("unexpected owner: %+v", mine)
	}
	orgCall[anyBody](t, f, f.readerToken, "POST", coll+"/tags", anyBody{"name": "todo ", "scope": tagPersonal}, 409)
	orgCall[tagResource](t, f, other, "POST", coll+"/tags", anyBody{"name": "Todo", "scope": tagPersonal}, 201)
	orgCall[anyBody](t, f, f.readerToken, "POST", coll+"/tags", anyBody{"name": "Shared", "scope": tagShared}, 403)
	shared := orgCall[tagResource](t, f, f.adminToken, "POST", coll+"/tags", anyBody{"name": "Shared", "scope": tagShared}, 201)
	if shared.OwnerUserID != "" {
		t.Fatalf("shared tag has owner: %+v", shared)
	}

	orgCall[anyBody](t, f, f.readerToken, "POST", item+"/tags", anyBody{"tag_id": mine.ID}, 200)
	orgCall[anyBody](t, f, f.readerToken, "POST", item+"/tags", anyBody{"tag_id": shared.ID}, 403)
	orgCall[anyBody](t, f, f.adminToken, "POST", item+"/tags", anyBody{"tag_id": shared.ID}, 200)
	orgCall[anyBody](t, f, other, "GET", coll+"/tags/"+mine.ID+"/items", nil, 404)
	orgCall[anyBody](t, f, f.adminToken, "DELETE", coll+"/tags/"+mine.ID, nil, 404)
	orgCall[anyBody](t, f, f.readerToken, "DELETE", coll+"/tags/"+shared.ID, nil, 403)

	org := orgCall[organizationSummary](t, f, f.readerToken, "GET", item+"/organization", nil, 200)
	if len(org.Tags) != 2 {
		t.Fatalf("expected 2 tags for owner, got %+v", org)
	}
	org = orgCall[organizationSummary](t, f, other, "GET", item+"/organization", nil, 200)
	if len(org.Tags) != 1 || org.Tags[0].ID != shared.ID {
		t.Fatalf("expected only shared tag, got %+v", org)
	}

	items := orgCall[listResponse[contentSummary]](t, f, f.readerToken, "GET", coll+"/tags/"+shared.ID+"/items?limit=1", nil, 200)
	if items.Page.Total != 1 || items.Data[0].Title != "Public Book" || len(items.Data[0].Organization.Tags) != 2 {
		t.Fatalf("unexpected tag items: %+v", items)
	}

	privateTag := orgCall[tagResource](t, f, f.adminToken, "POST", "/api/v2/collections/"+f.privateLib+"/tags", anyBody{"name": "P", "scope": tagShared}, 201)
	orgCall[anyBody](t, f, f.adminToken, "POST", item+"/tags", anyBody{"tag_id": privateTag.ID}, 422)
	orgCall[anyBody](t, f, f.readerToken, "POST", item+"/tags", anyBody{"tag_id": privateTag.ID}, 403)
	orgCall[anyBody](t, f, f.readerToken, "GET", "/api/v2/organization/tags?collection_id="+f.privateLib, nil, 403)
	all := orgCall[listResponse[tagResource]](t, f, f.readerToken, "GET", "/api/v2/organization/tags?scope=collection_shared", nil, 200)
	if all.Page.Total != 1 || all.Data[0].ID != shared.ID {
		t.Fatalf("unexpected tag aggregation: %+v", all)
	}

	orgCall[anyBody](t, f, f.readerToken, "DELETE", item+"/tags/"+mine.ID, nil, 204)
	orgCall[anyBody](t, f, f.readerToken, "DELETE", coll+"/tags/"+mine.ID, nil, 204)
}

func TestLegacyOrganizationAdapterRequiresCollection(t *testing.T) {
	f := newAccessFixture(t)
	orgCall[anyBody](t, f, f.readerToken, "POST", "/api/v1/shelves", anyBody{"name": "S"}, 400)
	orgCall[anyBody](t, f, f.readerToken, "POST", "/api/v1/tags", anyBody{"name": "T"}, 400)
	orgCall[anyBody](t, f, f.readerToken, "POST", "/api/v1/shelves", anyBody{"name": "S", "library_id": f.privateLib}, 403)

	shelf := orgCall[shelfResponse](t, f, f.adminToken, "POST", "/api/v1/shelves", anyBody{"name": "S", "library_id": f.publicLib, "is_public": true}, 201)
	items := "/api/v1/shelves/" + shelf.ID + "/items"
	orgCall[anyBody](t, f, f.adminToken, "POST", items, anyBody{"content_type": "book", "content_id": f.publicBook}, 201)
	orgCall[anyBody](t, f, f.adminToken, "POST", items, anyBody{"content_type": "book", "content_id": f.publicBook}, 201)
	orgCall[anyBody](t, f, f.adminToken, "POST", items, anyBody{"content_type": "book", "content_id": f.privateBook}, 422)
	detail := orgCall[struct {
		Items []shelfItemResponse `json:"items"`
	}](t, f, f.readerToken, "GET", "/api/v1/shelves/"+shelf.ID, nil, 200)
	if len(detail.Items) != 1 {
		t.Fatalf("unexpected legacy items: %+v", detail)
	}

	tag := orgCall[tagResponse](t, f, f.readerToken, "POST", "/api/v1/tags", anyBody{"name": "T", "library_id": f.publicLib}, 201)
	if tag.Scope != tagPersonal {
		t.Fatalf("expected personal tag, got %+v", tag)
	}
	orgCall[anyBody](t, f, f.readerToken, "POST", "/api/v1/tags/book/"+f.publicBook, anyBody{"tag_id": tag.ID}, 200)
	orgCall[anyBody](t, f, f.readerToken, "POST", "/api/v1/tags/book/"+f.privateBook, anyBody{"tag_id": tag.ID}, 403)
	listed := orgCall[[]tagResponse](t, f, f.readerToken, "GET", "/api/v1/tags/book/"+f.publicBook, nil, 200)
	if len(listed) != 1 || listed[0].ID != tag.ID {
		t.Fatalf("unexpected legacy tags: %+v", listed)
	}
	orgCall[anyBody](t, f, f.readerToken, "DELETE", "/api/v1/tags/"+tag.ID, nil, 204)
}

func TestPendingOrganizationMigration(t *testing.T) {
	f := newAccessFixture(t)
	mustExec := func(q string, args ...any) {
		if _, err := f.db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	mustExec(`INSERT INTO shelves (id, user_id, name, migration_status) VALUES ('legacy', ?, 'Old', 'needs_owner_choice')`, f.readerID)
	mustExec(`INSERT INTO shelves (id, user_id, library_id, name, migration_status) VALUES ('conflict', ?, ?, 'C', 'access_conflict')`, f.readerID, f.privateLib)
	mustExec(`INSERT INTO tags (id, name, normalized_name, migration_status) VALUES ('oldtag', 'OldTag', 'oldtag', 'needs_scope_choice')`)

	type pending struct {
		Shelves []pendingOrganization `json:"shelves"`
		Tags    []pendingOrganization `json:"tags"`
	}
	p := orgCall[pending](t, f, f.readerToken, "GET", "/api/v1/organization/migration", nil, 200)
	if len(p.Shelves) != 2 || len(p.Tags) != 0 {
		t.Fatalf("unexpected pending: %+v", p)
	}
	orgCall[anyBody](t, f, f.adminToken, "POST", "/api/v1/organization/migration/shelves/legacy", anyBody{"library_id": f.publicLib}, 404)
	orgCall[anyBody](t, f, f.readerToken, "POST", "/api/v1/organization/migration/shelves/conflict", anyBody{"library_id": f.privateLib}, 403)
	orgCall[anyBody](t, f, f.readerToken, "POST", "/api/v1/organization/migration/shelves/conflict", anyBody{"library_id": f.publicLib}, 422)
	resolved := orgCall[shelfResponse](t, f, f.readerToken, "POST", "/api/v1/organization/migration/shelves/legacy", anyBody{"library_id": f.publicLib}, http.StatusOK)
	if resolved.LibraryID != f.publicLib {
		t.Fatalf("unexpected resolved shelf: %+v", resolved)
	}
	orgCall[anyBody](t, f, f.readerToken, "DELETE", "/api/v1/organization/migration/shelves/conflict", nil, 204)

	orgCall[anyBody](t, f, f.readerToken, "POST", "/api/v1/organization/migration/tags/oldtag", anyBody{"library_id": f.publicLib}, 403)
	tag := orgCall[tagResponse](t, f, f.adminToken, "POST", "/api/v1/organization/migration/tags/oldtag", anyBody{"library_id": f.publicLib}, 200)
	if tag.Scope != tagShared {
		t.Fatalf("unexpected resolved tag: %+v", tag)
	}
}
