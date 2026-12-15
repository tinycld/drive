package drive

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"tinycld.org/packages/drive/api"
)

const (
	downloadTokenTTL = 60 * time.Second
	maxDownloadFiles = 10_000
	maxDownloadBytes = 5 * 1024 * 1024 * 1024 // 5 GB
)

type downloadToken struct {
	folderID string
}

func handleCreateDownloadToken(app core.App, re *core.RequestEvent) error {
	var body api.DownloadTokenRequest
	if err := json.NewDecoder(re.Request.Body).Decode(&body); err != nil {
		return re.BadRequestError("invalid request body", nil)
	}
	if body.Item == "" {
		return re.BadRequestError("missing item", nil)
	}

	item, _, err := resolveItemAndUser(app, re, body.Item, false)
	if err != nil {
		return err
	}

	if !item.GetBool("is_folder") {
		return re.BadRequestError("item is not a folder", nil)
	}

	token, err := downloadTokens(app).issue(downloadToken{folderID: item.Id}, downloadTokenTTL)
	if err != nil {
		return re.InternalServerError("failed to generate token", nil)
	}

	return re.JSON(http.StatusOK, api.TokenResponse{
		Token: token,
		URL:   "/api/drive/download-folder?token=" + token,
	})
}

func handleDownloadFolder(app core.App, re *core.RequestEvent) error {
	token := re.Request.URL.Query().Get("token")
	if token == "" {
		return re.UnauthorizedError("missing token", nil)
	}

	dt, ok := downloadTokens(app).redeem(token)
	if !ok {
		return re.UnauthorizedError("invalid or expired token", nil)
	}

	items, err := loadFolderTree(app, dt.folderID, "")
	if err != nil {
		return re.InternalServerError("query failed", nil)
	}
	if len(items) == 0 {
		return re.NotFoundError("folder not found", nil)
	}
	if msg := checkZipLimits(items); msg != "" {
		return re.BadRequestError(msg, nil)
	}

	return streamFolderZip(app, re, items)
}

// folderEntry is one row of a folder tree that is to be zipped.
type folderEntry struct {
	ID       string
	Name     string
	IsFolder bool
	Parent   string
	File     string
	Size     int64
}

// loadFolderTree returns the folder rootID and all its descendants, the root
// first. When hideTrashedBy is a user id, an item that user has in their trash
// is left out together with everything below it: a share link shows the folder
// as its owner sees it. An empty hideTrashedBy hides nothing.
func loadFolderTree(app core.App, rootID, hideTrashedBy string) ([]folderEntry, error) {
	// The `depth` column caps the recursion so a pre-existing parent cycle
	// (which the acyclicity hook now prevents, but old/imported data may still
	// carry) terminates instead of looping forever. maxFolderDepth also bounds
	// how deep a legitimate tree can be walked.
	rows, err := app.DB().NewQuery(`
		WITH RECURSIVE descendants AS (
			SELECT id, name, is_folder, parent, file, size, 0 AS depth
			FROM drive_items WHERE id = {:rootId}
			UNION ALL
			SELECT di.id, di.name, di.is_folder, di.parent, di.file, di.size, d.depth + 1
			FROM drive_items di
			JOIN descendants d ON di.parent = d.id
			WHERE d.depth < {:maxDepth}
			  AND ({:hideTrashedBy} = '' OR di.id NOT IN (
			        SELECT item FROM drive_item_state
			        WHERE user = {:hideTrashedBy} AND trashed_at != ''
			      ))
		)
		SELECT id, name, is_folder, parent, file, size FROM descendants
	`).Bind(map[string]any{
		"rootId":        rootID,
		"maxDepth":      maxFolderDepth,
		"hideTrashedBy": hideTrashedBy,
	}).Rows()
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []folderEntry
	for rows.Next() {
		var d folderEntry
		if err := rows.Scan(&d.ID, &d.Name, &d.IsFolder, &d.Parent, &d.File, &d.Size); err != nil {
			return nil, err
		}
		items = append(items, d)
	}
	return items, rows.Err()
}

// checkZipLimits checks the file count and the total size of a tree against
// the zip ceilings. It returns an empty message when the tree fits.
func checkZipLimits(items []folderEntry) string {
	var fileCount int
	var totalSize int64
	for _, d := range items {
		if !d.IsFolder {
			fileCount++
			totalSize += d.Size
		}
	}
	if fileCount > maxDownloadFiles {
		return fmt.Sprintf("too many files (%d, max %d)", fileCount, maxDownloadFiles)
	}
	if totalSize > maxDownloadBytes {
		return fmt.Sprintf("total size too large (%d bytes, max %d)", totalSize, maxDownloadBytes)
	}
	return ""
}

// streamFolderZip writes a tree from loadFolderTree as a zip response. Paths in
// the zip are relative to the root folder, which itself gets no entry.
func streamFolderZip(app core.App, re *core.RequestEvent, items []folderEntry) error {
	byID := map[string]folderEntry{}
	for _, d := range items {
		byID[d.ID] = d
	}

	rootName := items[0].Name
	pathCache := map[string]string{items[0].ID: ""}

	// `inProgress` guards against a cyclic parent chain: pathCache is only
	// written after the recursive call returns, so without this a cycle would
	// recurse forever before any cache entry is set. Revisiting an id mid-walk
	// means a cycle — treat it as a root-relative path and stop descending.
	inProgress := map[string]bool{}
	var buildPath func(id string) string
	buildPath = func(id string) string {
		if p, ok := pathCache[id]; ok {
			return p
		}
		if inProgress[id] {
			return ""
		}
		inProgress[id] = true
		d := byID[id]
		parentPath := buildPath(d.Parent)
		var path string
		if parentPath == "" {
			path = d.Name
		} else {
			path = parentPath + "/" + d.Name
		}
		pathCache[id] = path
		delete(inProgress, id)
		return path
	}

	for _, d := range items {
		buildPath(d.ID)
	}

	// Stream zip response
	re.Response.Header().Set("Content-Type", "application/zip")
	re.Response.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.zip"`, sanitizeFilename(rootName)))

	zipWriter := zip.NewWriter(re.Response)
	var skippedFiles []string

	for _, d := range items {
		if d.ID == items[0].ID {
			continue // skip root folder entry
		}

		path := pathCache[d.ID]
		if d.IsFolder {
			// Add directory entry
			_, err := zipWriter.Create(path + "/")
			if err != nil {
				app.Logger().Warn("zip: failed to create dir entry", "path", path, "error", err)
			}
			continue
		}

		if d.File == "" {
			continue
		}

		// Look up the record to use readFileContent
		record, err := app.FindRecordById("drive_items", d.ID)
		if err != nil {
			skippedFiles = append(skippedFiles, fmt.Sprintf("%s: record lookup failed", path))
			continue
		}

		reader, err := readFileContent(app, record)
		if err != nil {
			skippedFiles = append(skippedFiles, fmt.Sprintf("%s: failed to read file", path))
			continue
		}

		header := &zip.FileHeader{
			Name:   path,
			Method: zip.Deflate,
		}
		writer, err := zipWriter.CreateHeader(header)
		if err != nil {
			reader.Close()
			skippedFiles = append(skippedFiles, fmt.Sprintf("%s: failed to create zip entry", path))
			continue
		}

		if _, err := io.Copy(writer, reader); err != nil {
			reader.Close()
			skippedFiles = append(skippedFiles, fmt.Sprintf("%s: copy error", path))
			continue
		}
		reader.Close()
	}

	if len(skippedFiles) > 0 {
		w, err := zipWriter.Create("_download_errors.txt")
		if err == nil {
			content := "The following files could not be included:\n\n" + strings.Join(skippedFiles, "\n") + "\n"
			w.Write([]byte(content))
		}
	}

	return zipWriter.Close()
}

func sanitizeFilename(name string) string {
	r := strings.NewReplacer(`"`, "", `\`, "", "/", "_")
	return r.Replace(name)
}
