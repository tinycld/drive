package drive

import (
	"net/http"
	"net/url"
	"slices"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
	"tinycld.org/core/readonly"
	"tinycld.org/core/sharequota"
	"tinycld.org/packages/drive/api"
)

// A share link to a folder admits its visitor to everything below that folder:
// they can list each subfolder, preview and download each file, and download a
// folder as a zip. Folder links are view-only (see shareLinkRoleFor).
//
// Every public endpoint that takes an item id from the visitor passes it
// through resolveShareItem first. The token admits one tree, and without that
// check it would admit any item whose id the visitor can guess or has seen.

// resolveShareItem returns the item a share-link request names, and the
// folders from the link's root down to it. An empty itemID names the link's
// own item. Any other id must be inside the link's folder, and neither it nor
// a folder above it may be in the trash of the user who made the link: the
// visitor sees the folder as its owner does.
//
// An item outside the tree answers 404, the same as an item that does not
// exist, so the endpoint does not confirm ids to a visitor.
func resolveShareItem(app core.App, link, root *core.Record, itemID string) (*core.Record, []*core.Record, int, string) {
	if itemID == "" || itemID == root.Id {
		return root, []*core.Record{root}, 0, ""
	}
	if !root.GetBool("is_folder") {
		return nil, nil, http.StatusNotFound, "file not found"
	}

	item, err := app.FindRecordById("drive_items", itemID)
	if err != nil {
		return nil, nil, http.StatusNotFound, "file not found"
	}

	// chain is item, its parent, ... up to the child of root.
	chain := []*core.Record{item}
	seen := map[string]bool{item.Id: true}
	parentID := item.GetString("parent")
	for depth := 0; parentID != root.Id; depth++ {
		if parentID == "" || seen[parentID] || depth >= maxFolderDepth {
			return nil, nil, http.StatusNotFound, "file not found"
		}
		seen[parentID] = true
		parent, err := app.FindRecordById("drive_items", parentID)
		if err != nil {
			return nil, nil, http.StatusNotFound, "file not found"
		}
		chain = append(chain, parent)
		parentID = parent.GetString("parent")
	}

	trashed, err := anyTrashedBy(app, link.GetString("created_by"), chain)
	if err != nil {
		shareLog.Warn("could not read trash state for a share link item", "linkID", link.Id, "err", err)
		return nil, nil, http.StatusInternalServerError, "failed to load file"
	}
	if trashed {
		return nil, nil, http.StatusNotFound, "file not found"
	}

	path := make([]*core.Record, 0, len(chain)+1)
	path = append(path, root)
	for i := len(chain) - 1; i >= 0; i-- {
		path = append(path, chain[i])
	}
	return item, path, 0, ""
}

// anyTrashedBy reports whether userID has any of records in their trash.
func anyTrashedBy(app core.App, userID string, records []*core.Record) (bool, error) {
	if userID == "" || len(records) == 0 {
		return false, nil
	}
	ids := make([]any, len(records))
	for i, r := range records {
		ids[i] = r.Id
	}
	var count int
	err := app.DB().Select("COUNT(*)").
		From("drive_item_state").
		Where(dbx.HashExp{"user": userID}).
		AndWhere(dbx.NewExp("trashed_at != ''")).
		AndWhere(dbx.In("item", ids...)).
		Row(&count)
	return count > 0, err
}

// shareLinkPath is the path prefix of a link's public endpoints. The folder
// listing returns paths, not absolute URLs: the client joins them to the
// server address it already uses, which is right on web and native whatever
// the deployment's AppURL setting says.
func shareLinkPath(token string) string {
	return "/api/drive/share-link/" + url.PathEscape(token)
}

// handleGetShareLinkChildren lists one folder of a folder share link:
// ?folder=<id>, or the link's own folder when it is absent.
func handleGetShareLinkChildren(app core.App, re *core.RequestEvent) error {
	ip := getClientIP(re.Request)
	if !publicShareLimiter.For(app).AllowOrLog(ip, "drive.share.children") {
		return re.JSON(http.StatusTooManyRequests, api.ErrorResponse{Error: "rate limit exceeded"})
	}

	token := re.Request.PathValue("token")
	link, root, statusCode, errMsg := findShareLinkByToken(app, token)
	if link == nil {
		return re.JSON(statusCode, api.ErrorResponse{Error: errMsg})
	}
	if !root.GetBool("is_folder") {
		return re.JSON(http.StatusBadRequest, api.ErrorResponse{Error: "this share link is not for a folder"})
	}

	folder, path, statusCode, errMsg := resolveShareItem(app, link, root, re.Request.URL.Query().Get("folder"))
	if folder == nil {
		return re.JSON(statusCode, api.ErrorResponse{Error: errMsg})
	}
	if !folder.GetBool("is_folder") {
		return re.JSON(http.StatusNotFound, api.ErrorResponse{Error: "folder not found"})
	}

	children, err := listShareFolderChildren(app, folder.Id, link.GetString("created_by"))
	if err != nil {
		shareLog.Warn("could not list a share link folder", "linkID", link.Id, "err", err)
		return re.JSON(http.StatusInternalServerError, api.ErrorResponse{Error: "failed to list folder"})
	}

	baseURL := shareLinkPath(token)
	items := make([]api.ShareLinkChild, 0, len(children))
	for _, c := range children {
		itemQuery := "?item=" + url.QueryEscape(c.Id)
		child := api.ShareLinkChild{
			ID:       c.Id,
			Name:     c.GetString("name"),
			IsFolder: c.GetBool("is_folder"),
			MimeType: c.GetString("mime_type"),
			Size:     int64(c.GetInt("size")),
			Category: categorizeFromMime(c.GetString("mime_type")),
			Updated:  c.GetString("updated"),
		}
		if !child.IsFolder {
			child.FileURL = baseURL + "/file" + itemQuery
		}
		if c.GetString("thumbnail") != "" {
			child.ThumbnailURL = baseURL + "/thumbnail" + itemQuery
		}
		items = append(items, child)
	}

	crumbs := make([]api.ShareLinkCrumb, len(path))
	for i, p := range path {
		crumbs[i] = api.ShareLinkCrumb{ID: p.Id, Name: p.GetString("name")}
	}

	return re.JSON(http.StatusOK, api.ShareLinkChildrenResponse{
		FolderID: folder.Id,
		Path:     crumbs,
		Items:    items,
		ZipURL:   baseURL + "/zip?folder=" + url.QueryEscape(folder.Id),
	})
}

// listShareFolderChildren returns the direct children of folderID, folders
// first and then by name, leaving out what hideTrashedBy has in their trash.
func listShareFolderChildren(app core.App, folderID, hideTrashedBy string) ([]*core.Record, error) {
	var children []*core.Record
	err := app.RecordQuery("drive_items").
		AndWhere(dbx.HashExp{"parent": folderID}).
		AndWhere(dbx.NewExp(`({:hideTrashedBy} = '' OR id NOT IN (
			SELECT item FROM drive_item_state
			WHERE user = {:hideTrashedBy} AND trashed_at != ''
		))`, dbx.Params{"hideTrashedBy": hideTrashedBy})).
		All(&children)
	if err != nil {
		return nil, err
	}
	slices.SortFunc(children, func(a, b *core.Record) int {
		if fa, fb := a.GetBool("is_folder"), b.GetBool("is_folder"); fa != fb {
			if fa {
				return -1
			}
			return 1
		}
		return strings.Compare(strings.ToLower(a.GetString("name")), strings.ToLower(b.GetString("name")))
	})
	return children, nil
}

// handleGetShareLinkZip streams a folder of a folder share link as a zip:
// ?folder=<id>, or the link's own folder when it is absent.
//
// A zip is charged as one download, whatever number of files it holds: the
// person who shared the folder counts downloads by visitor transfers, and
// "3 downloads" after one visitor saved one zip reads as three visitors.
func handleGetShareLinkZip(app core.App, re *core.RequestEvent) error {
	ip := getClientIP(re.Request)
	if !publicShareLimiter.For(app).AllowOrLog(ip, "drive.share.zip") {
		return re.JSON(http.StatusTooManyRequests, api.ErrorResponse{Error: "rate limit exceeded"})
	}

	token := re.Request.PathValue("token")
	link, root, statusCode, errMsg := findShareLinkByToken(app, token)
	if link == nil {
		return re.JSON(statusCode, api.ErrorResponse{Error: errMsg})
	}
	if !root.GetBool("is_folder") {
		return re.JSON(http.StatusBadRequest, api.ErrorResponse{Error: "this share link is not for a folder"})
	}

	folder, _, statusCode, errMsg := resolveShareItem(app, link, root, re.Request.URL.Query().Get("folder"))
	if folder == nil {
		return re.JSON(statusCode, api.ErrorResponse{Error: errMsg})
	}
	if !folder.GetBool("is_folder") {
		return re.JSON(http.StatusNotFound, api.ErrorResponse{Error: "folder not found"})
	}

	items, err := loadFolderTree(app, folder.Id, link.GetString("created_by"))
	if err != nil {
		return re.JSON(http.StatusInternalServerError, api.ErrorResponse{Error: "failed to load folder"})
	}
	if len(items) == 0 {
		return re.JSON(http.StatusNotFound, api.ErrorResponse{Error: "folder not found"})
	}
	if msg := checkZipLimits(items); msg != "" {
		return re.JSON(http.StatusBadRequest, api.ErrorResponse{Error: msg})
	}

	// HEAD serves no body, so it is not charged (see handleGetShareLinkFile).
	if re.Request.Method == http.MethodHead {
		re.Response.Header().Set("Content-Type", "application/zip")
		re.Response.WriteHeader(http.StatusOK)
		return nil
	}

	if readonly.Active(app) {
		// As for a single file: read-only mode serves the zip uncharged.
		shareLog.Info("share link zip served uncharged: the server is read-only", "linkID", link.Id)
	} else {
		allowed, err := claimShareLinkDownload(app, token, sharequota.Limits(app))
		switch {
		case err != nil:
			// Fail open, for the reason given in handleGetShareLinkFile.
			shareLog.Warn("could not claim share link zip download", "token", token, "err", err)
		case !allowed:
			return refuseShareDownload(app, re, token)
		}
	}

	return streamFolderZip(app, re, items)
}
