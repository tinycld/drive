package drive

import (
	"context"
	"testing"
)

// A share notification opens the shared item, not the Drive root, and links
// under the app prefix rather than the bare /drive path (which is the older
// WebDAV alias, not an app route). A file opens in the preview, the same
// ?file=&preview=1 contract drive's own links use; a folder opens as the
// folder.
func TestShareNotification_LinksToTheSharedItem(t *testing.T) {
	f := setupShareNotifyFixture(t)
	itemID := f.share.GetString("item")

	notifyDriveShare(context.Background(), f.app, f.share)

	rows, err := f.app.FindRecordsByFilter("notifications",
		"user = {:user} && type = 'drive_file_shared'", "", 0, 0,
		map[string]any{"user": f.recipient.Id})
	if err != nil || len(rows) != 1 {
		t.Fatalf("notifications = %d (err %v), want 1", len(rows), err)
	}
	want := "/a/drive?file=" + itemID + "&preview=1"
	if got := rows[0].GetString("url"); got != want {
		t.Errorf("file share url = %q, want %q", got, want)
	}

	folder, err := f.app.FindRecordById("drive_items", itemID)
	if err != nil {
		t.Fatal(err)
	}
	folder.Set("is_folder", true)
	if got, want := sharedItemURL(folder), "/a/drive/folder/"+itemID; got != want {
		t.Errorf("folder share url = %q, want %q", got, want)
	}
}
