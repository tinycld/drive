package drive

import (
	"slices"
	"strings"
	"testing"
)

// The mount is /dav/drive, under the namespace core reserves for DAV mounts,
// so it never shadows the SPA. /drive, where the tree mounted before, stays an
// alias so a client set up then keeps working.
//
// No prefix may sit under a namespace core reserves for infrastructure: /api
// is PocketBase's REST API, /_ its dashboard, /.well-known protocol discovery.
// core/davprefix rejects those at registration; this pins the prefixes
// themselves so a well-meaning edit cannot quietly move the mount somewhere a
// client would have to be told about.
func TestWebDAVPrefix(t *testing.T) {
	if webDAVSource.Prefix != "/dav/drive" {
		t.Errorf("prefix = %q, want /dav/drive", webDAVSource.Prefix)
	}
	if !slices.Equal(webDAVSource.Aliases, []string{"/drive"}) {
		t.Errorf("aliases = %v, want [/drive]", webDAVSource.Aliases)
	}
	for _, prefix := range append([]string{webDAVSource.Prefix}, webDAVSource.Aliases...) {
		if !strings.HasPrefix(prefix, "/") || strings.HasSuffix(prefix, "/") {
			t.Errorf("prefix %q must start with a slash and not end with one", prefix)
		}
		for _, reserved := range []string{"/api", "/_", "/.well-known"} {
			if prefix == reserved || strings.HasPrefix(prefix, reserved+"/") {
				t.Errorf("prefix %q shadows the reserved %s namespace", prefix, reserved)
			}
		}
	}
}
