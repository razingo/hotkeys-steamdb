// @ts-check
'use strict';

// A Steam sale page, as a mock page for the tests. Shaped like the real markup the finders look at.

/**
 * A Steam sale page like /specials, built like the real one (checked on the live page while signed in): each game is a
 * tile whose link covers the image; while the mouse is over the tile, Steam adds an "Add to wishlist" /
 * "Remove from wishlist" button next to the link, marked with a WishlistButton class (checked on a saved sale page). There's no Ignore. Button presses are recorded in
 * window.clicks.wishlist as app IDs ("remove:<app ID>" when removing).
 * @param {{signedIn?: boolean}} [options]
 */
const SteamSalePage = ( { signedIn = true } = {} ) => `<!doctype html>
	<title>Special Offers</title>
	<header style="height: 60px"><input id="store_nav_search_term"></header>
	<div class="sale-row" style="display: flex; gap: 30px">
		${[ [ 1111, 'Castaway' ], [ 2222, 'Lysfanga' ] ].map( ( [ appid, name ] ) => `
		<div class="tile Panel" data-app="${appid}">
			<div class="hover-wrap">
				<a href="https://store.steampowered.com/app/${appid}/${name}?snr=1_2300_4" onclick="clicks.opened++; return false"><img alt="" width="220" height="110"></a>
				<div class="vlV-ugrnJq4- WishlistButton Panel" role="button" tabindex="0" style="display: none"><svg viewBox="0 0 100 100"></svg><div class="WishlistButtonText">Add to wishlist</div></div>
			</div>
		</div>` ).join( '' )}
	</div>
	<script>
		window.clicks = { wishlist: [], opened: 0 };
		window.keysSeenByPage = [];
		window.addEventListener( 'keydown', ( e ) => keysSeenByPage.push( e.code ) );

		for( const tile of document.querySelectorAll( '.tile' ) )
		{
			const button = tile.querySelector( '.WishlistButton' );
			const text = button.querySelector( '.WishlistButtonText' );
			${signedIn ? `tile.addEventListener( 'mouseenter', () => button.style.display = '' );
			tile.addEventListener( 'mouseleave', () => button.style.display = 'none' );` : ''}
			button.addEventListener( 'click', () =>
			{
				const remove = text.textContent === 'Remove from wishlist';
				clicks.wishlist.push( ( remove ? 'remove:' : '' ) + tile.dataset.app );
				text.textContent = remove ? 'Add to wishlist' : 'Remove from wishlist';
			} );
		}
	</script>`;

module.exports = { SteamSalePage };
