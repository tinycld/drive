package drive

import (
	"os"
	"path/filepath"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"tinycld.org/core/rlstest"
)

const mimeFromNameMigration = "2040000031_drive_items_mime_from_name.js"

// Builds before Go 1.26 stored application/octet-stream for a .docx, .xlsx,
// .pptx or .rtf put through WebDAV or the CLI: Go's built-in type table had
// no entry for them, and the runtime image ships no /etc/mime.types. Text and
// the previewers gate on the stored mime, so such a file could not be opened.
// The migration sets the mime from the name for those rows only.
func TestMimeFromNameMigration_FixesUnknownOfficeTypes(t *testing.T) {
	app := rlstest.NewApp(t)

	items := core.NewBaseCollection("drive_items")
	items.Fields.Add(&core.TextField{Name: "name", Required: true})
	items.Fields.Add(&core.TextField{Name: "mime_type"})
	items.Fields.Add(&core.BoolField{Name: "is_folder"})
	if err := app.Save(items); err != nil {
		t.Fatalf("create drive_items: %v", err)
	}

	cases := []struct {
		name, mime, want string
		folder           bool
	}{
		{"Report.DOCX", "application/octet-stream", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", false},
		{"budget.xlsx", "application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", false},
		{"deck.pptx", "", "application/vnd.openxmlformats-officedocument.presentationml.presentation", false},
		{"letter.rtf", "application/octet-stream", "application/rtf", false},
		{"letter2.rtf", "text/rtf", "text/rtf", false},
		{"archive.bin", "application/octet-stream", "application/octet-stream", false},
		{"notes.md", "application/octet-stream", "application/octet-stream", false},
		{"odd.docx", "", "", true},
	}
	ids := make([]string, len(cases))
	for i, c := range cases {
		r := core.NewRecord(items)
		r.Set("name", c.name)
		r.Set("mime_type", c.mime)
		r.Set("is_folder", c.folder)
		if err := app.Save(r); err != nil {
			t.Fatalf("save %s: %v", c.name, err)
		}
		ids[i] = r.Id
	}

	dir := t.TempDir()
	src, err := os.ReadFile(filepath.Join("..", "pb-migrations", mimeFromNameMigration))
	if err != nil {
		t.Fatalf("read migration: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, mimeFromNameMigration), src, 0o600); err != nil {
		t.Fatalf("stage migration: %v", err)
	}
	rlstest.Apply(t, app, dir)

	for i, c := range cases {
		r, err := app.FindRecordById("drive_items", ids[i])
		if err != nil {
			t.Fatalf("find %s: %v", c.name, err)
		}
		if got := r.GetString("mime_type"); got != c.want {
			t.Errorf("%s: mime_type = %q, want %q", c.name, got, c.want)
		}
	}
}
