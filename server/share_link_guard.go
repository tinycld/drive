package drive

import (
	"crypto/rand"
	"encoding/hex"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// The drive_share_links rules let the item's owner create and update the row
// over REST, because the client revokes a link and sets its expiry with plain
// collection updates. The rules cannot say which fields a write may touch, so
// without these guards an owner could reset the download counters past the
// operator's sharequota ceilings, make a revoked link active again, move the
// link to another item, or pick the token (which must be random and never
// changes).
//
// The guards run only on REST requests. Go code that saves the row with
// app.Save, and the counter statements in share_link_counters.go, do not pass
// through them.

// shareLinkOwnerFields are the fields an owner may change over REST. role is
// here because the owner can change who a link admits (see
// tests/share-stub-role-change.spec.ts); is_active is checked apart, because
// it may only go from true to false.
var shareLinkOwnerFields = []string{"expires_at", "role"}

func bindShareLinkGuards(app core.App) {
	app.OnRecordCreateRequest("drive_share_links").BindFunc(guardShareLinkCreate)
	app.OnRecordUpdateRequest("drive_share_links").BindFunc(guardShareLinkUpdate)
}

// guardShareLinkCreate replaces what the client sent for the server-owned
// fields. The app creates links through /api/drive/share-link, so a REST
// create is not a normal path; it is not refused, only made safe.
func guardShareLinkCreate(e *core.RecordRequestEvent) error {
	if e.HasSuperuserAuth() {
		return e.Next()
	}
	token, err := newShareLinkToken()
	if err != nil {
		return e.InternalServerError("failed to generate token", err)
	}
	if item, err := e.App.FindRecordById("drive_items", e.Record.GetString("item")); err == nil {
		e.Record.Set("role", shareLinkRoleFor(item, e.Record.GetString("role")))
	}
	e.Record.Set("token", token)
	e.Record.Set("download_count", 0)
	e.Record.Set("day_download_count", 0)
	e.Record.Set("download_day", "")
	e.Record.Set("last_accessed_at", "")
	return e.Next()
}

func guardShareLinkUpdate(e *core.RecordRequestEvent) error {
	if e.HasSuperuserAuth() {
		return e.Next()
	}
	orig := e.Record.Original()
	for _, field := range e.Record.Collection().Fields {
		name := field.GetName()
		if field.Type() == core.FieldTypeAutodate || slices.Contains(shareLinkOwnerFields, name) {
			continue
		}
		if e.Record.GetString(name) == orig.GetString(name) {
			continue
		}
		if name == "is_active" && !e.Record.GetBool(name) {
			continue
		}
		return e.BadRequestError("this share link field cannot be changed: "+name, nil)
	}
	if role := e.Record.GetString("role"); role != orig.GetString("role") {
		item, err := e.App.FindRecordById("drive_items", e.Record.GetString("item"))
		if err == nil && shareLinkRoleFor(item, role) != role {
			return e.BadRequestError("a link to a folder can only be a viewer link", nil)
		}
	}
	return e.Next()
}

// newShareLinkToken is 32 random bytes as 64 hex characters, the same form
// the share-link endpoints mint.
func newShareLinkToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}
