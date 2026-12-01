/**
 * Partner logos a collection's Source may show (keys must match SOURCE_LOGOS in lib/content/collections.js).
 * Logos are picked from this list, never typed in as URLs. Friends data must always carry the Friends logo
 * (src/friends/popupCard.js draws it when the popup's `friends` flag is set).
 */
import { FRIENDS_LOGO_SRC } from '../friends/popupCard.js'

export const SOURCE_LOGOS = {
  friends: { name: 'Friends of the San Juans', src: FRIENDS_LOGO_SRC },
}
