// First: the guard of the package level comes before each other code
import './guards'
import './access-rows'
import './package-guests'
import './storage'
import './sizes'
import './notify'
import './offboard'
import './texts'
import './export'
import './retention'
import './tree-jobs'
import './trash'
import './dav'
import './automation'
import './rpc'
import './versions-render'
import './share/open'
import './share/file'
import './share/visitor'
import './share/folder'
import './share/guest'
import './zip'
// Last: the log takes each change as the hooks before it left it
import './audit'

export const unguardedCollections = {
    'drive/access': 'No client writes it',
    'drive/share_links': 'No client writes it',
    'drive/item_texts': 'No client writes it',
    'drive/tree_marks': 'No client writes it',
}
