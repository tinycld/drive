// First: the guard of the package level comes before each other code
import './guards'
import './access-rows'
import './storage'
import './retention'
import './rpc'
import './versions-render'

export const unguardedCollections = {
    'drive/access': 'No client writes it',
    'drive/share_links': 'No client writes it',
    'drive/item_texts': 'No client writes it',
}
