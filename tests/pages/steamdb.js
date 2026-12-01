// @ts-check
'use strict';

// SteamDB, with its game popup, as a mock page for the tests. Shaped like the real markup the finders look at.

/**
 * A SteamDB page with a "Store" link in its navigation and, optionally, a game popup.
 * Clicks on the popup's buttons are counted in window.clicks; window.keysSeenByPage lists keys the extension let through.
 * @param {{popup?: 'none'|'store-only'|'all-buttons', hint?: boolean, hidden?: boolean}} [options]
 */
const SteamDbPage = ( { popup = 'all-buttons', hint = true, hidden = false } = {} ) =>
{
	const buttons = popup === 'all-buttons'
		? '<button onclick="clicks.wishlist++">Wishlist</button><button onclick="clicks.follow++">Follow</button><button onclick="clicks.ignore++">Ignore</button>'
		: '';

	const popupHtml = popup === 'none' ? '' : `
		<div class="hover" style="${hidden ? 'display: none' : ''}">
			<div class="hover-buttons"><a href="https://store.steampowered.com/app/730/">Store</a>${buttons}</div>
			<div class="hover-screenshot"><img alt="" width="300" height="160"><div>${hint ? 'Click to view screenshots ↑' : ''}</div></div>
			<h3>Counter-Strike 2</h3>
			<div>Developer: Valve</div>
		</div>`;

	return `<!doctype html>
		<title>SteamDB</title>
		<nav><a id="nav-store" href="https://store.steampowered.com/">Store</a> <a href="/apps/">Apps</a></nav>
		<main><input id="search" placeholder="Search"><table><tr><td>Counter-Strike 2</td></tr></table></main>
		${popupHtml}
		<script>
			window.clicks = { wishlist: 0, follow: 0, ignore: 0, navStore: 0 };
			window.keysSeenByPage = [];
			window.addEventListener( 'keydown', ( e ) => keysSeenByPage.push( e.code ) );
			document.getElementById( 'nav-store' ).addEventListener( 'click', ( e ) => { e.preventDefault(); clicks.navStore++; } );
		</script>`;
};

module.exports = { SteamDbPage };
