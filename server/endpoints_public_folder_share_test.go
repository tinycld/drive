package drive

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/filesystem"
	"tinycld.org/core/sharequota"
	"tinycld.org/packages/drive/api"
)

// folderShareEnv is a folder share link over this tree, made by env.member:
//
//	Shared/            <- the link's folder
//	    a.txt
//	    sub/
//	        b.txt
//	        deep/
//	            c.txt
//	    binned/        <- in the owner's trash
//	        x.txt
//	secret.txt         <- outside the link's folder
type folderShareEnv struct {
	app    core.App
	token  string
	linkID string
	items  map[string]*core.Record
}

func setupFolderShare(t *testing.T) *folderShareEnv {
	t.Helper()
	env := setupDriveGuestApp(t)
	app := env.app
	owner := env.member

	col, err := app.FindCollectionByNameOrId("drive_items")
	if err != nil {
		t.Fatal(err)
	}
	items := map[string]*core.Record{}
	save := func(key, name, parent string, content []byte) {
		t.Helper()
		rec := core.NewRecord(col)
		rec.Set("name", name)
		rec.Set("created_by", owner.Id)
		rec.Set("is_folder", content == nil)
		if parent != "" {
			rec.Set("parent", items[parent].Id)
		}
		if content != nil {
			f, err := filesystem.NewFileFromBytes(content, name)
			if err != nil {
				t.Fatal(err)
			}
			rec.Set("file", f)
			rec.Set("mime_type", "text/plain")
			rec.Set("size", len(content))
		}
		if err := app.Save(rec); err != nil {
			t.Fatalf("save %s: %v", key, err)
		}
		items[key] = rec
	}
	save("shared", "Shared", "", nil)
	save("a", "a.txt", "shared", []byte("a"))
	save("sub", "sub", "shared", nil)
	save("b", "b.txt", "sub", []byte("b"))
	save("deep", "deep", "sub", nil)
	save("c", "c.txt", "deep", []byte("c"))
	save("binned", "binned", "shared", nil)
	save("x", "x.txt", "binned", []byte("x"))
	save("secret", "secret.txt", "", []byte("secret"))

	stateCol, err := app.FindCollectionByNameOrId("drive_item_state")
	if err != nil {
		t.Fatal(err)
	}
	state := core.NewRecord(stateCol)
	state.Set("user", owner.Id)
	state.Set("item", items["binned"].Id)
	state.Set("trashed_at", time.Now().UTC().Format(time.RFC3339))
	if err := app.Save(state); err != nil {
		t.Fatalf("trash binned: %v", err)
	}

	linkCol, err := app.FindCollectionByNameOrId("drive_share_links")
	if err != nil {
		t.Fatal(err)
	}
	link := core.NewRecord(linkCol)
	link.Set("item", items["shared"].Id)
	link.Set("token", strings.Repeat("f", 64))
	link.Set("created_by", owner.Id)
	link.Set("role", "viewer")
	link.Set("is_active", true)
	if err := app.Save(link); err != nil {
		t.Fatalf("save link: %v", err)
	}

	return &folderShareEnv{app: app, token: link.GetString("token"), linkID: link.Id, items: items}
}

func (e *folderShareEnv) get(t *testing.T, handler func(core.App, *core.RequestEvent) error, endpoint, query string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/drive/share-link/"+e.token+endpoint+query, nil)
	req.SetPathValue("token", e.token)
	rec := httptest.NewRecorder()
	re := &core.RequestEvent{App: e.app}
	re.Request = req
	re.Response = rec
	if err := handler(e.app, re); err != nil {
		t.Fatalf("handler: %v", err)
	}
	return rec
}

func (e *folderShareEnv) downloadCount(t *testing.T) int {
	t.Helper()
	link, err := e.app.FindRecordById("drive_share_links", e.linkID)
	if err != nil {
		t.Fatal(err)
	}
	return link.GetInt("download_count")
}

func decodeChildren(t *testing.T, rec *httptest.ResponseRecorder) api.ShareLinkChildrenResponse {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var out api.ShareLinkChildrenResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func childNames(resp api.ShareLinkChildrenResponse) []string {
	names := make([]string, len(resp.Items))
	for i, c := range resp.Items {
		names[i] = c.Name
	}
	return names
}

func TestShareLinkChildren_ListsTheLinkFolderWithoutTrash(t *testing.T) {
	e := setupFolderShare(t)

	resp := decodeChildren(t, e.get(t, handleGetShareLinkChildren, "/children", ""))

	// Folders first, then files; the owner's trashed folder is not shown.
	if got, want := childNames(resp), []string{"sub", "a.txt"}; !slices.Equal(got, want) {
		t.Errorf("children = %v, want %v", got, want)
	}
	if len(resp.Path) != 1 || resp.Path[0].Name != "Shared" {
		t.Errorf("path = %+v, want only the link's folder", resp.Path)
	}
	for _, c := range resp.Items {
		if c.IsFolder && c.FileURL != "" {
			t.Errorf("folder %s has a file URL", c.Name)
		}
		if !c.IsFolder && !strings.Contains(c.FileURL, "/file?item="+c.ID) {
			t.Errorf("file %s has file URL %q", c.Name, c.FileURL)
		}
	}
}

func TestShareLinkChildren_ListsASubfolderWithItsPath(t *testing.T) {
	e := setupFolderShare(t)

	resp := decodeChildren(t, e.get(t, handleGetShareLinkChildren, "/children", "?folder="+e.items["deep"].Id))

	if got, want := childNames(resp), []string{"c.txt"}; !slices.Equal(got, want) {
		t.Errorf("children = %v, want %v", got, want)
	}
	var path []string
	for _, p := range resp.Path {
		path = append(path, p.Name)
	}
	if want := []string{"Shared", "sub", "deep"}; !slices.Equal(path, want) {
		t.Errorf("path = %v, want %v", path, want)
	}
}

// The token admits one tree. An id from outside it, or from a part of it the
// owner has put in the trash, must answer as if it did not exist.
func TestShareLink_RefusesItemsOutsideTheTree(t *testing.T) {
	e := setupFolderShare(t)

	cases := []struct {
		name     string
		handler  func(core.App, *core.RequestEvent) error
		endpoint string
		query    string
	}{
		{"children outside", handleGetShareLinkChildren, "/children", "?folder=" + e.items["secret"].Id},
		{"children in trash", handleGetShareLinkChildren, "/children", "?folder=" + e.items["binned"].Id},
		{"file outside", handleGetShareLinkFile, "/file", "?item=" + e.items["secret"].Id},
		{"file below trash", handleGetShareLinkFile, "/file", "?item=" + e.items["x"].Id},
		{"file that is a folder", handleGetShareLinkFile, "/file", "?item=" + e.items["sub"].Id},
		{"thumbnail outside", handleGetShareLinkThumbnail, "/thumbnail", "?item=" + e.items["secret"].Id},
		{"zip outside", handleGetShareLinkZip, "/zip", "?folder=" + e.items["secret"].Id},
		{"zip in trash", handleGetShareLinkZip, "/zip", "?folder=" + e.items["binned"].Id},
		{"unknown id", handleGetShareLinkFile, "/file", "?item=doesnotexist123"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := e.get(t, tc.handler, tc.endpoint, tc.query)
			if rec.Code != http.StatusNotFound {
				t.Errorf("status = %d, want 404: %s", rec.Code, rec.Body.String())
			}
		})
	}
	if got := e.downloadCount(t); got != 0 {
		t.Errorf("download_count = %d after refused requests, want 0", got)
	}
}

func TestShareLinkFile_ServesAFileInsideTheFolder(t *testing.T) {
	e := setupFolderShare(t)

	rec := e.get(t, handleGetShareLinkFile, "/file", "?item="+e.items["c"].Id)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	if rec.Body.String() != "c" {
		t.Errorf("body = %q, want %q", rec.Body.String(), "c")
	}
	if got := e.downloadCount(t); got != 1 {
		t.Errorf("download_count = %d, want 1", got)
	}
}

// A link to a single file serves only that file: ?item= cannot reach a
// sibling.
func TestShareLinkFile_FileLinkIgnoresNoOtherItem(t *testing.T) {
	e := setupFolderShare(t)
	link, err := e.app.FindRecordById("drive_share_links", e.linkID)
	if err != nil {
		t.Fatal(err)
	}
	link.Set("item", e.items["a"].Id)
	if err := e.app.Save(link); err != nil {
		t.Fatal(err)
	}

	rec := e.get(t, handleGetShareLinkFile, "/file", "?item="+e.items["b"].Id)
	if rec.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404: %s", rec.Code, rec.Body.String())
	}
}

func readZipNames(t *testing.T, body []byte) map[string]string {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		t.Fatalf("open zip: %v", err)
	}
	out := map[string]string{}
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(rc)
		rc.Close()
		out[f.Name] = string(b)
	}
	return out
}

func TestShareLinkZip_ZipsTheFolderAsOneDownload(t *testing.T) {
	e := setupFolderShare(t)

	rec := e.get(t, handleGetShareLinkZip, "/zip", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}

	got := readZipNames(t, rec.Body.Bytes())
	want := map[string]string{
		"a.txt":          "a",
		"sub/":           "",
		"sub/b.txt":      "b",
		"sub/deep/":      "",
		"sub/deep/c.txt": "c",
	}
	if len(got) != len(want) {
		t.Errorf("zip entries = %v, want %v", got, want)
	}
	for name, content := range want {
		if got[name] != content {
			t.Errorf("zip %s = %q, want %q (entries %v)", name, got[name], content, got)
		}
	}
	if got := e.downloadCount(t); got != 1 {
		t.Errorf("download_count = %d, want 1: a zip is one download", got)
	}
}

func TestShareLinkZip_ZipsASubfolder(t *testing.T) {
	e := setupFolderShare(t)

	rec := e.get(t, handleGetShareLinkZip, "/zip", "?folder="+e.items["sub"].Id)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	got := readZipNames(t, rec.Body.Bytes())
	if _, ok := got["b.txt"]; !ok {
		t.Errorf("zip entries = %v, want paths relative to sub", got)
	}
	if e.downloadCount(t) != 1 {
		t.Errorf("download_count = %d, want 1", e.downloadCount(t))
	}
}

// A zip of 3 files fits in the 1 download left, and the next zip is refused
// as the link being over.
func TestShareLinkZip_RefusedAtTheLifetimeCeiling(t *testing.T) {
	e := setupFolderShare(t)
	sharequota.SetLimits(e.app, func(core.App) sharequota.ShareLimits {
		return sharequota.ShareLimits{Lifetime: 1}
	})

	if rec := e.get(t, handleGetShareLinkZip, "/zip", ""); rec.Code != http.StatusOK {
		t.Fatalf("first zip: status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	rec := e.get(t, handleGetShareLinkZip, "/zip", "")
	if rec.Code != http.StatusGone {
		t.Fatalf("second zip: status = %d, want 410: %s", rec.Code, rec.Body.String())
	}
	if got := e.downloadCount(t); got != 1 {
		t.Errorf("download_count = %d, want 1", got)
	}
}

func TestShareLinkZip_DailyRefusalIs429(t *testing.T) {
	e := setupFolderShare(t)
	sharequota.SetLimits(e.app, func(core.App) sharequota.ShareLimits {
		return sharequota.ShareLimits{PerDay: 1}
	})

	if rec := e.get(t, handleGetShareLinkZip, "/zip", ""); rec.Code != http.StatusOK {
		t.Fatalf("first zip: status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	rec := e.get(t, handleGetShareLinkZip, "/zip", "")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429: %s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Error("a daily refusal must carry Retry-After")
	}
}

func TestShareLinkZip_RefusesAFileLink(t *testing.T) {
	e := setupFolderShare(t)
	link, err := e.app.FindRecordById("drive_share_links", e.linkID)
	if err != nil {
		t.Fatal(err)
	}
	link.Set("item", e.items["a"].Id)
	if err := e.app.Save(link); err != nil {
		t.Fatal(err)
	}

	if rec := e.get(t, handleGetShareLinkZip, "/zip", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("zip of a file link: status = %d, want 400", rec.Code)
	}
	if rec := e.get(t, handleGetShareLinkChildren, "/children", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("children of a file link: status = %d, want 400", rec.Code)
	}
}

func TestShareLinkMetadata_ReportsAFolder(t *testing.T) {
	e := setupFolderShare(t)

	rec := e.get(t, handleGetShareLinkMetadata, "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}
	var meta api.ShareLinkMetadataResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &meta); err != nil {
		t.Fatal(err)
	}
	if !meta.IsFolder {
		t.Error("is_folder = false for a folder link")
	}
}

func TestShareLinkRoleFor_FolderIsAlwaysViewer(t *testing.T) {
	e := setupFolderShare(t)
	for _, role := range []string{"editor", "commentor", "viewer", ""} {
		if got := shareLinkRoleFor(e.items["shared"], role); got != "viewer" {
			t.Errorf("folder role %q -> %q, want viewer", role, got)
		}
	}
	if got := shareLinkRoleFor(e.items["a"], "editor"); got != "editor" {
		t.Errorf("file role editor -> %q, want editor", got)
	}
	if got := shareLinkRoleFor(e.items["a"], "owner"); got != "viewer" {
		t.Errorf("file role owner -> %q, want viewer", got)
	}
}
