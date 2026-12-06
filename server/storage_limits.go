package drive

import (
	"fmt"
	"os"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"tinycld.org/packages/drive/api"
)

// getUserStorageUsed returns total bytes for a user across drive_items + drive_item_versions.
func getUserStorageUsed(app core.App, userID string) (int64, error) {
	var result struct {
		Total int64 `db:"total"`
	}

	err := app.DB().NewQuery(`
		SELECT COALESCE(
			(SELECT SUM(size) FROM drive_items WHERE created_by = {:userID}), 0
		) + COALESCE(
			(SELECT SUM(v.size) FROM drive_item_versions v
			 JOIN drive_items i ON v.item = i.id
			 WHERE v.created_by = {:userID}), 0
		) AS total
	`).Bind(map[string]any{"userID": userID}).One(&result)
	if err != nil {
		return 0, err
	}

	return result.Total, nil
}

// getDeploymentStorageUsed returns the bytes drive holds across the whole
// deployment. Single-org: the deployment IS the org, so there is nothing to
// scope by.
//
// Drive's own bytes only. This used to also sum mail_messages, which meant one
// package querying another's tables directly — it broke silently when mail was
// absent and, being hardcoded, never counted any package added later. Usage
// across packages is core's to report, from the quota sources each package
// registers: GET /api/storage-usage.
func getDeploymentStorageUsed(app core.App) (int64, error) {
	var driveResult struct {
		Total int64 `db:"total"`
	}
	err := app.DB().NewQuery(`
		SELECT COALESCE(
			(SELECT SUM(size) FROM drive_items), 0
		) + COALESCE(
			(SELECT SUM(v.size) FROM drive_item_versions v
			 JOIN drive_items i ON v.item = i.id), 0
		) AS total
	`).Bind(map[string]any{}).One(&driveResult)
	if err != nil {
		return 0, err
	}
	return driveResult.Total, nil
}

// getStorageLimitBytes returns the per-user limit in bytes (0 = unlimited).
func getStorageLimitBytes(app core.App) int64 {
	var result struct {
		Value int64 `db:"val"`
	}
	err := app.DB().NewQuery(`
		SELECT COALESCE(CAST(value AS INTEGER), 0) AS val
		FROM settings
		WHERE app = 'core' AND key = 'storage_limit_bytes'
		LIMIT 1
	`).Bind(map[string]any{}).One(&result)
	if err != nil {
		return 0
	}
	return result.Value
}

// checkUserStorageQuota returns an error if the user would exceed their limit by adding additionalBytes.
// Returns nil if unlimited or within limit.
func checkUserStorageQuota(app core.App, userID string, additionalBytes int64) error {
	limit := getStorageLimitBytes(app)
	if limit <= 0 {
		return nil
	}

	used, err := getUserStorageUsed(app, userID)
	if err != nil {
		return fmt.Errorf("failed to calculate storage usage: %w", err)
	}

	if used+additionalBytes > limit {
		available := max(limit-used, 0)
		return &errStorageLimitExceeded{
			message: fmt.Sprintf("storage limit exceeded: %s used of %s limit, %s available but %s requested",
				formatBytesHuman(used), formatBytesHuman(limit),
				formatBytesHuman(available), formatBytesHuman(additionalBytes)),
		}
	}

	return nil
}

func formatBytesHuman(b int64) string {
	const unit = 1024
	if b < unit {
		return fmt.Sprintf("%d B", b)
	}
	div, exp := int64(unit), 0
	for n := b / unit; n >= unit; n /= unit {
		div *= unit
		exp++
	}
	units := []string{"KB", "MB", "GB", "TB"}
	return fmt.Sprintf("%.1f %s", float64(b)/float64(div), units[exp])
}

// errStorageLimitExceeded is a sentinel type for quota violations.
type errStorageLimitExceeded struct {
	message string
}

func (e *errStorageLimitExceeded) Error() string {
	return e.message
}

// checkUserStorageQuotaWebDAV wraps checkUserStorageQuota in the error shape
// a golang.org/x/net/webdav FileSystem method returns. Only tests call it:
// the WebDAV server lives in core (tinycld.org/core/webdav) and core/quota's
// record hooks enforce the ceiling there, so no drive code path uses it.
//
// Why the wrapping shape:
//   - The stdlib handler maps PUT close errors to 405 unconditionally
//     (golang.org/x/net/webdav/webdav.go:285) — there's no clean way to
//     surface 507 Insufficient Storage. So Finder will see 405 either
//     way; the wrap exists to make errors.Is(err, os.ErrPermission) hold
//     for any other call site that wants to discriminate quota from
//     transport/IO errors.
//   - We preserve the inner error with %w so the human-readable "X used
//     of Y limit" message lands in the WebDAV Logger callback for ops
//     debugging, instead of being discarded.
func checkUserStorageQuotaWebDAV(app core.App, userID string, additionalBytes int64) error {
	if err := checkUserStorageQuota(app, userID, additionalBytes); err != nil {
		return &os.PathError{Op: "write", Err: fmt.Errorf("%w: %s", os.ErrPermission, err.Error())}
	}
	return nil
}

// getUsersStorageBreakdown returns per-user storage usage across the deployment.
func getUsersStorageBreakdown(app core.App) ([]api.UserStorageBreakdown, error) {
	type row struct {
		UserID    string `db:"user_id"`
		UserName  string `db:"user_name"`
		UserEmail string `db:"user_email"`
		DriveUsed int64  `db:"drive_used"`
	}

	var rows []row
	err := app.DB().NewQuery(`
		SELECT
			u.id AS user_id,
			u.name AS user_name,
			u.email AS user_email,
			COALESCE(di_totals.total, 0) + COALESCE(v_totals.total, 0) AS drive_used
		FROM users u
		LEFT JOIN (
			SELECT created_by, SUM(size) AS total
			FROM drive_items
			GROUP BY created_by
		) di_totals ON di_totals.created_by = u.id
		LEFT JOIN (
			SELECT v.created_by, SUM(v.size) AS total
			FROM drive_item_versions v
			GROUP BY v.created_by
		) v_totals ON v_totals.created_by = u.id
		ORDER BY drive_used DESC
	`).Bind(map[string]any{}).All(&rows)
	if err != nil {
		return nil, err
	}

	result := make([]api.UserStorageBreakdown, len(rows))
	for i, r := range rows {
		result[i] = api.UserStorageBreakdown{
			UserID:    r.UserID,
			UserName:  r.UserName,
			UserEmail: r.UserEmail,
			DriveUsed: r.DriveUsed,
		}
	}
	return result, nil
}
