package drive

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"tinycld.org/core/webdav"
)

// Drive's WebDAV tree mounts at /dav/drive and still answers at /drive, the
// path clients were set up with before the move. Both paths serve the full
// protocol over drive's real schema and rules: a file written through one is
// read through the other, and each answers with hrefs under its own prefix.
func TestWebDAV_NewPathAndOldAliasServeTheSameTree(t *testing.T) {
	env := setupDriveGuestApp(t)
	handler, _, err := webdav.HandlerFor(env.app, []webdav.Source{webDAVSource}, webdav.HostBindings{})
	if err != nil {
		t.Fatal(err)
	}
	do := func(method, path, body string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if method == "PROPFIND" {
			req.Header.Set("Depth", "1")
		}
		req.SetBasicAuth(testUsername("member@test.local"), "Password123!")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}

	if rec := do(http.MethodPut, "/drive/alias-notes.txt", "written via the alias"); rec.Code != http.StatusCreated {
		t.Fatalf("PUT via /drive = %d %s", rec.Code, rec.Body)
	}

	rec := do(http.MethodGet, "/dav/drive/alias-notes.txt", "")
	body, _ := io.ReadAll(rec.Body)
	if rec.Code != http.StatusOK || string(body) != "written via the alias" {
		t.Fatalf("GET via /dav/drive = %d %q", rec.Code, body)
	}

	for _, tc := range []struct{ prefix, foreign string }{
		{"/dav/drive", ""},
		{"/drive", "/dav/drive/"},
	} {
		rec := do("PROPFIND", tc.prefix+"/", "")
		listing := rec.Body.String()
		if rec.Code != http.StatusMultiStatus || !strings.Contains(listing, tc.prefix+"/alias-notes.txt") {
			t.Errorf("PROPFIND %s = %d %s", tc.prefix, rec.Code, listing)
		}
		if tc.foreign != "" && strings.Contains(listing, tc.foreign) {
			t.Errorf("PROPFIND %s answered with hrefs under %s: %s", tc.prefix, tc.foreign, listing)
		}
	}

	wk := httptest.NewRecorder()
	handler.ServeHTTP(wk, httptest.NewRequest(http.MethodGet, "/.well-known/webdav", nil))
	if loc := wk.Header().Get("Location"); loc != "/dav/drive/" {
		t.Errorf(".well-known/webdav redirects to %q, want /dav/drive/", loc)
	}
}
