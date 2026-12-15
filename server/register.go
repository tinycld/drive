package drive

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/filesystem"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"tinycld.org/core/approutes"
	"tinycld.org/core/audit"
	"tinycld.org/core/background"
	"tinycld.org/core/coreserver"
	"tinycld.org/core/driveshare"
	"tinycld.org/core/editcheckpoint"
	"tinycld.org/core/groups"
	"tinycld.org/core/notify"
	"tinycld.org/core/oauth"
	"tinycld.org/core/offboard"
	"tinycld.org/core/previewqueue"
	"tinycld.org/core/quota"
	"tinycld.org/core/readonly"
	"tinycld.org/core/realtime"
	"tinycld.org/core/search"
	"tinycld.org/core/versionhooks"
	"tinycld.org/core/webdav"
	"tinycld.org/packages/drive/api"
)

// Register composes the drive server — the package's single entry point,
// called by the generator's package_extensions.go. The self-mounted Source
// carries driveWebDAVHooks directly — the old
// materialized-mount hook bridge (webdav.RegisterSourceHooks) is gone with
// the mechanism that needed it.
func Register(app *pocketbase.PocketBase) {
	registerShared(app)
	if _, err := webdav.Register(app, []webdav.Source{webDAVSource}, coreserver.WebDAVHostBindings(app)); err != nil {
		app.Logger().Error("drive: WebDAV registration failed", "error", err)
	}
}

// registerShared binds everything except the WebDAV mount. Register is its
// only production caller; the OTP test fixture also calls it.
func registerShared(app *pocketbase.PocketBase) {
	// What an OAuth token may reach in this package. Core knows nothing about
	// it until this runs; see oauth.Package for the shape.
	oauth.RegisterPackage(oauthPackage())

	// Reassignable authorship FKs surfaced to the account-offboarding
	// transaction. All point at users with cascadeDelete:false, so without
	// reassignment an account with any drive content can't be deleted.
	for _, ref := range []offboard.ReassignableRef{
		{Collection: "drive_items", Field: "created_by"},
		{Collection: "drive_shares", Field: "created_by"},
		{Collection: "drive_item_versions", Field: "created_by"},
		{Collection: "drive_share_links", Field: "created_by"},
	} {
		offboard.RegisterReassignable(ref)
	}

	// Core expands a group grant (group set, user empty) on this table into one
	// derived row per member, inside the same transaction. Every rule in drive,
	// text and calc tests `drive_shares_via_item.user`, so a derived row is a
	// share like any other; driveshare.ResolveRole already takes the highest
	// role across a user's rows.
	groups.RegisterGrantTable(groups.GrantTable{
		Collection:    "drive_shares",
		ResourceField: "item",
	})

	// Audit logging for drive collections. Single-org: audit rows carry no org,
	// so only drive_items customizes anything (its display label).
	audit.RegisterCollection(app, "drive_items", &audit.CollectionConfig{
		ExtractLabel: audit.LabelFromField("name"),
	})
	audit.RegisterCollection(app, "drive_item_state", &audit.CollectionConfig{})
	audit.RegisterCollection(app, "drive_shares", &audit.CollectionConfig{})

	registerDriveItemCreateHook(app)

	registerAutomation()

	// A REST write that replaces the file of an item open in an editor would
	// be overwritten by the room's next save; close the room first.
	app.OnRecordUpdateRequest("drive_items").BindFunc(guardFileUpdateRequest)

	// Reject reparenting that would create a folder cycle. Move-cycle
	// prevention is otherwise client-only (dnd.ts), so a direct PATCH of
	// `parent` — e.g. making A a child of its own descendant — could form a
	// cycle. A cyclic tree then makes the recursive download CTE and buildPath
	// loop (see the guards there). This DB-level check is the authoritative
	// backstop: it fires for every update path, not just the drag UI, and only
	// does work when `parent` actually changes.
	app.OnRecordUpdate("drive_items").BindFunc(func(e *core.RecordEvent) error {
		newParent := e.Record.GetString("parent")
		if newParent != e.Record.Original().GetString("parent") {
			cyclic, err := moveWouldCreateCycle(e.App, e.Record.Id, newParent)
			if err != nil {
				return fmt.Errorf("check drive_item move cycle: %w", err)
			}
			if cyclic {
				return router.NewApiError(http.StatusUnprocessableEntity,
					"cannot move a folder into itself or one of its descendants", nil)
			}
		}
		return e.Next()
	})

	registerBackgroundJobHooks(app)

	// Automatic versions: core's realtime rooms fire a checkpoint after an
	// idle period and when the last editor leaves.
	editcheckpoint.Register(app, handleEditCheckpoint(app))

	// Drive's org settings (automatic versions) are owner/admin-only.
	app.OnRecordCreateRequest("settings").BindFunc(guardDriveSettings)
	app.OnRecordUpdateRequest("settings").BindFunc(guardDriveSettings)
	app.OnRecordDeleteRequest("settings").BindFunc(guardDriveSettings)

	// Owners may write share links over REST; keep them off the
	// server-owned fields.
	bindShareLinkGuards(app)

	// Version retention, daily. The scheduler skips jobs while read-only.
	app.Cron().MustAdd("drive_version_retention", "23 3 * * *", func() {
		if err := pruneVersions(app, time.Now()); err != nil {
			versionLog.Warn("version retention failed", "err", err)
		}
	})

	// Storage ceilings: declare the collections, core binds the enforcement.
	quota.RegisterSources(quotaSources...)

	// Drive's contribution to the federated GET /api/search.
	search.RegisterSources(searchSource())

	// $drive.* JS binding for TS hooks that need Go-backed drive logic.
	registerJSVMBinding(app)

	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		// Search API endpoint
		e.Router.GET("/api/drive/search", func(re *core.RequestEvent) error {
			return handleDriveSearch(app, re)
		}).BindFunc(requireAuth)

		// Share endpoint (creates shares + sends invite emails)
		e.Router.POST("/api/drive/share", func(re *core.RequestEvent) error {
			return handleShare(app, re)
		}).BindFunc(requireAuth)

		// Version history endpoints
		e.Router.POST("/api/drive/upload-version", func(re *core.RequestEvent) error {
			return handleUploadVersion(app, re)
		}).BindFunc(requireAuth)

		e.Router.POST("/api/drive/versions/restore", func(re *core.RequestEvent) error {
			return handleRestoreVersion(app, re)
		}).BindFunc(requireAuth)

		e.Router.POST("/api/drive/versions/snapshot", func(re *core.RequestEvent) error {
			return handleSnapshotVersion(app, re)
		}).BindFunc(requireAuth)

		// Public share link endpoints (no auth required)
		e.Router.GET("/api/drive/share-link/{token}", func(re *core.RequestEvent) error {
			return handleGetShareLinkMetadata(app, re)
		})

		e.Router.GET("/api/drive/share-link/{token}/file", func(re *core.RequestEvent) error {
			return handleGetShareLinkFile(app, re)
		})

		e.Router.GET("/api/drive/share-link/{token}/thumbnail", func(re *core.RequestEvent) error {
			return handleGetShareLinkThumbnail(app, re)
		})

		// Folder links: list one folder, and download one folder as a zip.
		e.Router.GET("/api/drive/share-link/{token}/children", func(re *core.RequestEvent) error {
			return handleGetShareLinkChildren(app, re)
		})

		e.Router.GET("/api/drive/share-link/{token}/zip", func(re *core.RequestEvent) error {
			return handleGetShareLinkZip(app, re)
		})

		// Images attached to a shared document, for its anonymous visitors;
		// the share session in ?session= is the credential.
		e.Router.GET("/api/drive/share-session/attachments/{id}", func(re *core.RequestEvent) error {
			return handleShareAttachment(app, re)
		})

		// Mint/resume an anonymous share session for a public link. The
		// returned session token is the bearer credential for anon
		// render/comment/edit actions.
		e.Router.POST("/api/drive/share-link/{token}/session", func(re *core.RequestEvent) error {
			return handleCreateShareSession(app, re)
		})

		bindShareOTPRoutes(app, e.Router)

		// Share link management (auth required)
		e.Router.POST("/api/drive/share-link", func(re *core.RequestEvent) error {
			return handleCreateShareLink(app, re)
		}).BindFunc(requireAuth)

		e.Router.DELETE("/api/drive/share-link/{id}", func(re *core.RequestEvent) error {
			return handleDeleteShareLink(app, re)
		}).BindFunc(requireAuth)

		e.Router.GET("/api/drive/share-links", func(re *core.RequestEvent) error {
			return handleListShareLinks(app, re)
		}).BindFunc(requireAuth)

		// Stable file endpoints: the current blob by record id, flushed from a
		// live editor room first. Auth is the SDK's header or a `?token=`
		// file token (endpoints_file.go), so no requireAuth here.
		e.Router.GET("/api/drive/items/{id}/file", func(re *core.RequestEvent) error {
			return handleItemFile(app, re)
		})

		e.Router.GET("/api/drive/versions/{id}/file", func(re *core.RequestEvent) error {
			return handleVersionFile(app, re)
		})

		// Read-only HTML of one version, through its type's versionhooks.
		e.Router.GET("/api/drive/versions/{id}/render", func(re *core.RequestEvent) error {
			return handleVersionRender(app, re)
		}).BindFunc(requireAuth)

		// The same version with the changes from an earlier one marked.
		e.Router.GET("/api/drive/versions/{id}/diff", func(re *core.RequestEvent) error {
			return handleVersionDiff(app, re)
		}).BindFunc(requireAuth)

		// Folder download endpoints
		e.Router.POST("/api/drive/download-token", func(re *core.RequestEvent) error {
			return handleCreateDownloadToken(app, re)
		}).BindFunc(requireAuth)

		e.Router.GET("/api/drive/download-folder", func(re *core.RequestEvent) error {
			return handleDownloadFolder(app, re)
		})

		// Export (convert-and-download) endpoints. Same auth shape as the
		// folder download above: authed POST mints a single-use token; the
		// unauthed GET streams the converted bytes using the token in the URL.
		e.Router.POST("/api/drive/export-token", func(re *core.RequestEvent) error {
			return handleCreateExportToken(app, re)
		}).BindFunc(requireAuth)

		e.Router.GET("/api/drive/export", func(re *core.RequestEvent) error {
			return handleExport(app, re)
		})

		// Storage usage endpoint
		e.Router.GET("/api/drive/storage-usage", func(re *core.RequestEvent) error {
			return handleStorageUsage(app, re)
		}).BindFunc(requireAuth)

		return e.Next()
	})
}

// quotaSources are the collections whose bytes count toward the storage
// ceilings. Versions are included because a restore-able history is real disk;
// both carry created_by, so they count per-user as well as per-org.
//
// core/quota binds the enforcement hooks — drive does not, so no write path
// (REST, WebDAV, the version endpoints) can route around the limit.
var quotaSources = []quota.Source{
	{Slug: "drive", Collection: "drive_items", SizeField: "size", OwnerField: "created_by"},
	{Slug: "drive", Collection: "drive_item_versions", SizeField: "size", OwnerField: "created_by"},
}

// webDAVSource maps drive_items onto a WebDAV file tree. The protocol server,
// its path resolution and its blob handling all live in core/webdav; drive
// contributes the field map plus the few decisions a field map can't express.
var webDAVSource = webdav.Source{
	Slug: "drive",
	// Under the reserved /dav namespace, like every DAV mount: a mount is a
	// literal route, so at a bare slug it shadows the SPA at that path.
	Prefix: "/dav/drive",
	// The tree mounted at /drive before it moved. A client set up then keeps
	// working there: the alias serves the full protocol, not a redirect.
	Aliases:    []string{"/drive"},
	Collection: "drive_items",
	Fields: webdav.FieldMap{
		Name:     "name",
		Parent:   "parent",
		IsFolder: "is_folder",
		Size:     "size",
		MimeType: "mime_type",
		File:     "file",
		Owner:    "created_by",
		Updated:  "updated",
	},
	// DAV DELETE stamps the per-user trash state (restorable from the Trash
	// screen) instead of destroying the record.
	Trash: &webdav.TrashConfig{
		Collection:     "drive_item_state",
		ItemField:      "item",
		UserField:      "user",
		TrashedAtField: "trashed_at",
	},
	// No permission or quota callbacks: core evaluates drive_items' own
	// List/View/Update/Delete rules (shipped in the migrations, restated by
	// 1782100000_restore_guest_clause_and_settle_commentor.js and changed again by
	// 2040000002_group_grants_on_shares.js and 2040000030_drive_attached_files.js) and
	// core/quota enforces the ceilings as record hooks, so WebDAV gets both
	// from the same definitions the REST API and the web UI use.
	Hooks: driveWebDAVHooks,
}

// driveWebDAVHooks are drive's Go side effects on the WebDAV tree. They ride
// on webDAVSource directly — Register mounts the source itself, so the
// closures need no side channel.
var driveWebDAVHooks = webdav.Hooks{
	// Archive the outgoing blob before an overwrite replaces it, so a
	// WebDAV PUT gets the same version history as a UI upload.
	BeforeOverwrite: func(app core.App, userID string, record *core.Record) error {
		_, err := snapshotCurrentFile(app, record, snapshotOpts{UserID: userID, Source: "upload"})
		return err
	},
	// A document open in an editor is written on a debounce; a DAV client
	// reading it gets the edits the editor shows, not the last save.
	BeforeRead: func(app core.App, record *core.Record) error {
		return realtime.FlushItem(app, record.Id)
	},
	// A PUT over a document open in an editor would be overwritten by the
	// room's next save; close the room first.
	GuardWrite: func(app core.App, record *core.Record, write func() error) error {
		return realtime.WriteItem(app, record.Id, write)
	},
}

func requireAuth(re *core.RequestEvent) error {
	if re.Auth == nil {
		return re.UnauthorizedError("Authentication required", nil)
	}
	return re.Next()
}

// resolveItemAndUser loads the item and validates the caller's share access to
// it, returning the item plus the caller's user id. Single-org: there is no org
// membership to match, so the authenticated user id IS the access key.
// If requireWrite is true, validates editor/owner share permission.
func resolveItemAndUser(app core.App, re *core.RequestEvent, itemID string, requireWrite bool) (*core.Record, string, error) {
	item, err := app.FindRecordById("drive_items", itemID)
	if err != nil {
		return nil, "", re.NotFoundError("item not found", nil)
	}

	userID := re.Auth.Id

	if requireWrite {
		if err := driveshare.CheckWrite(app, userID, item.Id); err != nil {
			return nil, "", re.ForbiddenError("editor or owner access required", nil)
		}
	} else if err := driveshare.CheckReadItem(app, userID, item); err != nil {
		return nil, "", re.ForbiddenError("no access to item", nil)
	}

	return item, userID, nil
}

// handleUploadVersion snapshots the current file and replaces it with the uploaded one.
func handleUploadVersion(app core.App, re *core.RequestEvent) error {
	itemID := re.Request.FormValue("item")
	if itemID == "" {
		return re.BadRequestError("missing item parameter", nil)
	}

	item, userID, err := resolveItemAndUser(app, re, itemID, true)
	if err != nil {
		return err
	}

	file, header, err := re.Request.FormFile("file")
	if err != nil {
		return re.BadRequestError("missing file", nil)
	}
	defer file.Close()

	data, err := io.ReadAll(file)
	if err != nil {
		return re.BadRequestError("failed to read file", nil)
	}

	// Pre-flight quota check. core/quota is the authoritative enforcement (a
	// record hook every write passes through); this rejects early, before the
	// snapshot and blob write, rather than doing that work only to have the
	// save refused.
	sizeDelta := int64(len(data)) - int64(item.GetInt("size"))
	if sizeDelta > 0 {
		if err := checkUserStorageQuota(app, userID, sizeDelta); err != nil {
			return router.NewApiError(http.StatusRequestEntityTooLarge, err.Error(), nil)
		}
	}

	if err := writeItemFile(app, item.Id, func() error {
		fresh, err := app.FindRecordById("drive_items", item.Id)
		if err != nil {
			return re.NotFoundError("item not found", nil)
		}
		item = fresh
		if _, err := snapshotCurrentFile(app, item, snapshotOpts{
			UserID:  userID,
			Source:  "upload",
			Editors: realtime.TakeEditors(app, item.Id),
		}); err != nil {
			app.Logger().Warn("version snapshot failed during upload", "id", item.Id, "error", err)
		}

		f, err := filesystem.NewFileFromBytes(data, header.Filename)
		if err != nil {
			return re.BadRequestError("failed to create file", nil)
		}

		item.Set("file", f)
		item.Set("size", len(data))
		item.Set("mime_type", header.Header.Get("Content-Type"))

		// Clear editor hashes so the freshly uploaded bytes force a one-shot full
		// regen via the upload fallback path rather than being skipped as stale.
		item.Set("thumb_region_hash", "")
		item.Set("index_hash", "")

		if err := app.Save(item); err != nil {
			return re.BadRequestError("failed to save item", nil)
		}
		return nil
	}); err != nil {
		return err
	}

	return re.JSON(http.StatusOK, api.VersionFileResponse{
		ID:       item.Id,
		Name:     item.GetString("name"),
		File:     item.GetString("file"),
		Size:     int64(item.GetInt("size")),
		MimeType: item.GetString("mime_type"),
	})
}

// handleSnapshotVersion snapshots the current file on a drive_item as a labeled
// version without uploading any new bytes. Used by calc/text "Save version".
func handleSnapshotVersion(app core.App, re *core.RequestEvent) error {
	var body api.SnapshotVersionRequest
	if err := json.NewDecoder(re.Request.Body).Decode(&body); err != nil {
		return re.BadRequestError("invalid request body", nil)
	}
	if body.Item == "" {
		return re.BadRequestError("missing item", nil)
	}

	label := strings.TrimSpace(body.Label)
	if len(label) > 500 {
		label = label[:500]
	}

	item, userID, err := resolveItemAndUser(app, re, body.Item, true)
	if err != nil {
		return err
	}

	if item.GetString("file") == "" {
		return router.NewApiError(http.StatusUnprocessableEntity, "nothing to snapshot — file is empty", nil)
	}

	// A live editor room writes the file on a debounce; a version taken
	// from the stored blob alone would trail the edits the user just made.
	item, err = flushItemForRead(app, re, item)
	if err != nil {
		return err
	}

	// The editors since the last version belong to this one, so the next
	// automatic version names only later editors.
	version, err := snapshotCurrentFile(app, item, snapshotOpts{
		UserID:  userID,
		Source:  "user",
		Label:   label,
		Editors: realtime.TakeEditors(app, item.Id),
	})
	if err != nil {
		app.Logger().Warn("version snapshot failed", "id", item.Id, "error", err)
		return re.InternalServerError("failed to save version", nil)
	}

	if version != nil {
		mimeType := item.GetString("mime_type")
		if hook := versionhooks.For(app, mimeType); hook.OnSnapshot != nil {
			if err := hook.OnSnapshot(app, item, version); err != nil {
				app.Logger().Warn("drive: version snapshot hook failed",
					"itemID", item.Id, "versionID", version.Id, "mimeType", mimeType, "err", err)
				// continue — the docx blob is already saved; the hook is supplementary
			}
		}
	}

	return re.JSON(http.StatusOK, api.SnapshotVersionResponse{Item: item.Id})
}

// handleRestoreVersion restores a previous version as the current file.
func handleRestoreVersion(app core.App, re *core.RequestEvent) error {
	var body api.RestoreVersionRequest
	if err := json.NewDecoder(re.Request.Body).Decode(&body); err != nil {
		return re.BadRequestError("invalid request body", nil)
	}

	if body.Item == "" || body.Version == "" {
		return re.BadRequestError("missing item or version", nil)
	}

	item, userID, err := resolveItemAndUser(app, re, body.Item, true)
	if err != nil {
		return err
	}

	version, err := app.FindRecordById("drive_item_versions", body.Version)
	if err != nil {
		return re.NotFoundError("version not found", nil)
	}

	if version.GetString("item") != item.Id {
		return re.BadRequestError("version does not belong to item", nil)
	}

	// Pre-flight quota check; core/quota is the authoritative one. See
	// handleUploadVersion.
	sizeDelta := int64(version.GetInt("size")) - int64(item.GetInt("size"))
	if sizeDelta > 0 {
		if err := checkUserStorageQuota(app, userID, sizeDelta); err != nil {
			return router.NewApiError(http.StatusRequestEntityTooLarge, err.Error(), nil)
		}
	}

	// Keep the state being replaced as a visible automatic version. The write
	// runs after a live room's final save, so it holds the editors' last
	// edits; those exist nowhere else, and the user can restore them.
	if err := writeItemFile(app, item.Id, func() error {
		fresh, err := app.FindRecordById("drive_items", item.Id)
		if err != nil {
			return re.NotFoundError("item not found", nil)
		}
		item = fresh
		if _, err := snapshotCurrentFile(app, item, snapshotOpts{
			UserID:  userID,
			Source:  "auto",
			Editors: realtime.TakeEditors(app, item.Id),
		}); err != nil {
			app.Logger().Warn("version snapshot failed during restore", "id", item.Id, "error", err)
		}

		versionFilename := version.GetString("file")
		if versionFilename == "" {
			return re.BadRequestError("version has no file", nil)
		}

		fsys, err := app.NewFilesystem()
		if err != nil {
			return re.BadRequestError("filesystem error", nil)
		}
		defer fsys.Close()

		key := version.BaseFilesPath() + "/" + versionFilename
		reader, err := fsys.GetReader(key)
		if err != nil {
			return re.BadRequestError("failed to read version file", nil)
		}
		defer reader.Close()

		data, err := io.ReadAll(reader)
		if err != nil {
			return re.BadRequestError("failed to read version data", nil)
		}

		f, err := filesystem.NewFileFromBytes(data, versionFilename)
		if err != nil {
			return re.BadRequestError("failed to create file from version", nil)
		}

		item.Set("file", f)
		item.Set("size", version.GetInt("size"))
		item.Set("mime_type", version.GetString("mime_type"))

		// Clear editor hashes so the restored bytes force a one-shot full regen via
		// the upload fallback path rather than being skipped as stale.
		item.Set("thumb_region_hash", "")
		item.Set("index_hash", "")

		if err := app.Save(item); err != nil {
			return re.BadRequestError("failed to save restored item", nil)
		}

		mimeType := item.GetString("mime_type")
		if hook := versionhooks.For(app, mimeType); hook.OnRestore != nil {
			if err := hook.OnRestore(app, item, version); err != nil {
				app.Logger().Warn("drive: version restore hook failed",
					"itemID", item.Id, "versionID", version.Id, "mimeType", mimeType, "err", err)
			}
		}
		return nil
	}); err != nil {
		return err
	}

	// The restored state becomes a visible version, so the timeline shows
	// where the current state came from; the copy above is the undo.
	restored, err := snapshotCurrentFile(app, item, snapshotOpts{UserID: userID, Source: "user", Label: restoredFromLabel(version)})
	if err != nil {
		app.Logger().Warn("drive: restored-from version failed", "id", item.Id, "error", err)
	} else if restored != nil {
		if hook := versionhooks.For(app, item.GetString("mime_type")); hook.OnSnapshot != nil {
			if err := hook.OnSnapshot(app, item, restored); err != nil {
				app.Logger().Warn("drive: restored-from snapshot hook failed",
					"itemID", item.Id, "versionID", restored.Id, "err", err)
			}
		}
	}

	return re.JSON(http.StatusOK, api.VersionFileResponse{
		ID:       item.Id,
		Name:     item.GetString("name"),
		File:     item.GetString("file"),
		Size:     int64(item.GetInt("size")),
		MimeType: item.GetString("mime_type"),
	})
}

// handleStorageUsage returns storage usage info for the requesting user and the
// deployment. Single-org: the deployment IS the org, so there is no org
// parameter and the caller's role comes off their auth record.
func handleStorageUsage(app core.App, re *core.RequestEvent) error {
	userUsed, err := getUserStorageUsed(app, re.Auth.Id)
	if err != nil {
		return re.InternalServerError("failed to get user storage", nil)
	}

	orgDriveBytes, err := getDeploymentStorageUsed(app)
	if err != nil {
		return re.InternalServerError("failed to get deployment storage", nil)
	}

	limitBytes := getStorageLimitBytes(app)

	result := api.StorageUsageResponse{
		UserUsedBytes: userUsed,
		OrgDriveBytes: orgDriveBytes,
		LimitBytes:    limitBytes,
		HasLimit:      limitBytes > 0,
	}

	if re.Request.URL.Query().Get("breakdown") == "users" {
		if role := re.Auth.GetString("role"); role == "owner" || role == "admin" {
			breakdown, err := getUsersStorageBreakdown(app)
			if err != nil {
				return re.InternalServerError("failed to get breakdown", nil)
			}
			result.Users = breakdown
		}
	}

	return re.JSON(http.StatusOK, result)
}

// registerBackgroundJobHooks binds the drive_items FTS sync hooks and the hooks
// that hand slow work (text extraction, thumbnails, share notifications) to
// background jobs, which the app's terminate waits for.
func registerBackgroundJobHooks(app core.App) {
	jobs := background.For(app, "drive")

	startItemJobs := func(rec *core.Record) {
		payload, has := previewqueue.Take(app, rec.Id)
		jobs.Run("drive item text extraction", func(ctx context.Context) {
			extractAndIndexDriveItem(ctx, app, rec, payload, has)
		})
		jobs.Run("drive item thumbnail", func(ctx context.Context) {
			generateThumbnail(ctx, app, rec, payload, has)
		})
	}

	app.OnRecordAfterCreateSuccess("drive_items").BindFunc(func(e *core.RecordEvent) error {
		syncDriveItemToFTS(app, e.Record, "create")
		startItemJobs(e.Record)
		return e.Next()
	})

	app.OnRecordAfterUpdateSuccess("drive_items").BindFunc(func(e *core.RecordEvent) error {
		syncDriveItemToFTS(app, e.Record, "update")
		startItemJobs(e.Record)
		return e.Next()
	})

	app.OnRecordAfterDeleteSuccess("drive_items").BindFunc(func(e *core.RecordEvent) error {
		syncDriveItemToFTS(app, e.Record, "delete")
		return e.Next()
	})

	// Notify the recipient when a drive item is shared with them.
	app.OnRecordAfterCreateSuccess("drive_shares").BindFunc(func(e *core.RecordEvent) error {
		share := e.Record
		jobs.Run("drive share notification", func(ctx context.Context) {
			notifyDriveShareWhenWritable(ctx, app, share)
		})
		return e.Next()
	})
}

const shareNotifyDroppedMsg = "drive share notification dropped: the server stayed read-only past the wait"

// notifyDriveShareWhenWritable notifies for a share whose row a request
// already wrote, possibly just before the server went read-only.
func notifyDriveShareWhenWritable(ctx context.Context, app core.App, share *core.Record) {
	whenWritable(ctx, app, shareNotifyDroppedMsg, func() {
		notifyDriveShare(ctx, app, share)
	}, "shareID", share.Id)
}

// whenWritable runs write, a background write that follows a request already
// accepted (possibly just before the server went read-only), once the mode is
// off. A write during the mode is lost if the next build rolls back. The wait
// is bounded by readonly.TailWait and by ctx, which ends when the app
// terminates; a write still waiting then is dropped and logged as dropMsg
// with attrs.
func whenWritable(ctx context.Context, app core.App, dropMsg string, write func(), attrs ...any) {
	waitCtx, cancel := context.WithTimeout(ctx, readonly.TailWait)
	defer cancel()
	err := readonly.WhenWritable(waitCtx, app, func() error {
		write()
		return nil
	})
	if err != nil {
		shareLog.Warn(dropMsg, append(attrs, "err", err)...)
	}
}

// notifyDriveShare tells a share's recipient about it. ctx bounds the push
// dispatches; the notification row is written regardless, and a failure is
// logged by notify.
func notifyDriveShare(ctx context.Context, app core.App, shareRecord *core.Record) {
	userID := shareRecord.GetString("user")
	itemID := shareRecord.GetString("item")
	createdBy := shareRecord.GetString("created_by")

	if userID == "" || itemID == "" {
		return
	}

	// Self-shares (owner/author sharing with themselves) aren't real notifications
	// for the recipient — they're the bookkeeping rows created alongside every
	// upload/folder so the author retains access after rule changes.
	if userID == createdBy {
		return
	}

	item, err := app.FindRecordById("drive_items", itemID)
	if err != nil {
		return
	}

	_ = notify.DeliverToUserContext(ctx, app, notify.NotifyParams{
		UserID:  userID,
		Type:    "drive_file_shared",
		Package: "drive",
		Title:   fmt.Sprintf("File shared with you: %s", item.GetString("name")),
		URL:     sharedItemURL(item),
	})
}

// sharedItemURL is the app link a share notification opens: a folder as the
// folder, a file in the preview. The client twins are buildDriveHref
// (hooks/useDriveNavigation.ts) and the ?file=&preview=1 contract of
// usePreviewUrlSync; keep them in step.
func sharedItemURL(item *core.Record) string {
	if item.GetBool("is_folder") {
		return approutes.Href("drive/folder/" + item.Id)
	}
	query := url.Values{"file": {item.Id}, "preview": {"1"}}
	return approutes.Href("drive") + "?" + query.Encode()
}
