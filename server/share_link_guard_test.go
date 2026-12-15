package drive

import (
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

// shareLinkGuardEnv gives an item the member owns and one link on it, with
// the guards bound the way Register binds them. The shipped rules let the
// item owner write the row over REST, so these tests run as that owner.
func shareLinkGuardEnv(t *testing.T) (*driveGuestEnv, *core.Record, *core.Record) {
	t.Helper()
	env := setupDriveGuestApp(t)
	bindShareLinkGuards(env.app)

	itemsCol, err := env.app.FindCollectionByNameOrId("drive_items")
	if err != nil {
		t.Fatal(err)
	}
	item := core.NewRecord(itemsCol)
	item.Set("name", "linked.txt")
	item.Set("created_by", env.member.Id)
	if err := env.app.Save(item); err != nil {
		t.Fatal(err)
	}

	linksCol, err := env.app.FindCollectionByNameOrId("drive_share_links")
	if err != nil {
		t.Fatal(err)
	}
	link := core.NewRecord(linksCol)
	link.Set("item", item.Id)
	link.Set("token", strings.Repeat("a", 64))
	link.Set("created_by", env.member.Id)
	link.Set("role", "viewer")
	link.Set("is_active", true)
	link.Set("download_count", 5)
	link.Set("day_download_count", 3)
	link.Set("download_day", "2026-12-09")
	link.Set("last_accessed_at", "2026-12-09 10:00:00.000Z")
	if err := env.app.Save(link); err != nil {
		t.Fatal(err)
	}
	return env, item, link
}

func shareLinkRequest(t *testing.T, env *driveGuestEnv, method, url, body string, status int) {
	t.Helper()
	(&tests.ApiScenario{
		Method:                method,
		URL:                   url,
		Body:                  strings.NewReader(body),
		Headers:               map[string]string{"Authorization": env.memberToken, "Content-Type": "application/json"},
		ExpectedStatus:        status,
		ExpectedContent:       []string{`"`},
		TestAppFactory:        func(_ testing.TB) *tests.TestApp { return env.app },
		DisableTestAppCleanup: true,
	}).Test(t)
}

func reloadGuardedLink(t *testing.T, env *driveGuestEnv, id string) *core.Record {
	t.Helper()
	rec, err := env.app.FindRecordById("drive_share_links", id)
	if err != nil {
		t.Fatal(err)
	}
	return rec
}

func TestShareLinkGuard_OwnerCannotWriteServerFields(t *testing.T) {
	for _, c := range []struct{ name, body string }{
		{"reset lifetime counter", `{"download_count":0}`},
		{"reset day counter", `{"day_download_count":0}`},
		{"move the download day", `{"download_day":"2000-01-01"}`},
		{"change the token", `{"token":"` + strings.Repeat("b", 64) + `"}`},
		{"clear last access", `{"last_accessed_at":""}`},
		{"move the link to another item", `{"item":"x"}`},
	} {
		t.Run(c.name, func(t *testing.T) {
			env, _, link := shareLinkGuardEnv(t)
			url := "/api/collections/drive_share_links/records/" + link.Id
			shareLinkRequest(t, env, http.MethodPatch, url, c.body, http.StatusBadRequest)

			got := reloadGuardedLink(t, env, link.Id)
			if got.GetInt("download_count") != 5 || got.GetInt("day_download_count") != 3 ||
				got.GetString("download_day") != "2026-12-09" || got.GetString("token") != link.GetString("token") {
				t.Fatalf("a refused write changed the row: %v", got.PublicExport())
			}
		})
	}
}

func TestShareLinkGuard_OwnerCannotReactivateRevokedLink(t *testing.T) {
	env, _, link := shareLinkGuardEnv(t)
	link.Set("is_active", false)
	if err := env.app.Save(link); err != nil {
		t.Fatal(err)
	}
	url := "/api/collections/drive_share_links/records/" + link.Id
	shareLinkRequest(t, env, http.MethodPatch, url, `{"is_active":true}`, http.StatusBadRequest)
	if reloadGuardedLink(t, env, link.Id).GetBool("is_active") {
		t.Fatal("a revoked link was made active again")
	}
}

func TestShareLinkGuard_OwnerCanRevokeExpireAndChangeRole(t *testing.T) {
	env, _, link := shareLinkGuardEnv(t)
	url := "/api/collections/drive_share_links/records/" + link.Id

	shareLinkRequest(t, env, http.MethodPatch, url, `{"expires_at":"2030-01-01 00:00:00.000Z"}`, http.StatusOK)
	shareLinkRequest(t, env, http.MethodPatch, url, `{"expires_at":""}`, http.StatusOK)
	shareLinkRequest(t, env, http.MethodPatch, url, `{"role":"editor"}`, http.StatusOK)
	shareLinkRequest(t, env, http.MethodPatch, url, `{"is_active":false}`, http.StatusOK)

	got := reloadGuardedLink(t, env, link.Id)
	if got.GetBool("is_active") || got.GetString("role") != "editor" {
		t.Fatalf("allowed writes did not land: %v", got.PublicExport())
	}
	if got.GetInt("download_count") != 5 {
		t.Fatalf("an allowed write changed the counter: %d", got.GetInt("download_count"))
	}
}

// A folder link is view-only, so the REST paths cannot make it anything else.
func TestShareLinkGuard_FolderLinkStaysViewer(t *testing.T) {
	env, item, link := shareLinkGuardEnv(t)
	item.Set("is_folder", true)
	if err := env.app.Save(item); err != nil {
		t.Fatal(err)
	}

	url := "/api/collections/drive_share_links/records/" + link.Id
	shareLinkRequest(t, env, http.MethodPatch, url, `{"role":"editor"}`, http.StatusBadRequest)
	if got := reloadGuardedLink(t, env, link.Id).GetString("role"); got != "viewer" {
		t.Fatalf("folder link role = %q, want viewer", got)
	}

	body := `{"item":"` + item.Id + `","created_by":"` + env.member.Id + `","role":"editor","is_active":true}`
	shareLinkRequest(t, env, http.MethodPost, "/api/collections/drive_share_links/records", body, http.StatusOK)
	created, err := env.app.FindFirstRecordByFilter("drive_share_links", "item = {:item} && id != {:seeded}",
		map[string]any{"item": item.Id, "seeded": link.Id})
	if err != nil {
		t.Fatal(err)
	}
	if got := created.GetString("role"); got != "viewer" {
		t.Fatalf("created folder link role = %q, want viewer", got)
	}
}

func TestShareLinkGuard_CreateIgnoresClientCountersAndToken(t *testing.T) {
	env, item, seeded := shareLinkGuardEnv(t)
	chosen := strings.Repeat("c", 64)
	body := `{"item":"` + item.Id + `","token":"` + chosen + `","created_by":"` + env.member.Id +
		`","role":"viewer","is_active":true,"download_count":3,"day_download_count":3,` +
		`"download_day":"2999-01-01","last_accessed_at":"2030-01-01 00:00:00.000Z"}`
	shareLinkRequest(t, env, http.MethodPost, "/api/collections/drive_share_links/records", body, http.StatusOK)

	got, err := env.app.FindFirstRecordByFilter("drive_share_links", "item = {:item} && id != {:seeded}",
		map[string]any{"item": item.Id, "seeded": seeded.Id})
	if err != nil {
		t.Fatal(err)
	}
	if got.GetString("token") == chosen || len(got.GetString("token")) != 64 {
		t.Fatalf("the client chose the token: %q", got.GetString("token"))
	}
	if got.GetInt("download_count") != 0 || got.GetInt("day_download_count") != 0 ||
		got.GetString("download_day") != "" || !got.GetDateTime("last_accessed_at").IsZero() {
		t.Fatalf("the client set server fields: %v", got.PublicExport())
	}
}
