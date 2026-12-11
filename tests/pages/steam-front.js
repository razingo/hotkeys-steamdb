// @ts-check
'use strict';

// Steam's front page, as a mock page for the tests. Shaped like the real markup the finders look at.

const { FakeDynamicStore } = require( './dynamic-store' );

const CAPSULE_MENU = {
	english: { wishlist: 'Add to wishlist', unwishlist: 'Remove from wishlist', ignore: 'Ignore Game', unignore: 'Remove from ignore list', preferences: 'Preferences' },
	polish: { wishlist: 'Dodaj do listy życzeń', unwishlist: 'Usuń z listy życzeń', ignore: 'Ignoruj grę', unignore: 'Usuń z listy ignorowanych', preferences: 'Preferencje' },
};

/**
 * Steam's front page, built like the real one (checked on the live page while signed in):
 * - the header's "Wishlist" link, which must never be pressed
 * - a recommendation box (.home_content.single): its game has data-ds-appid and an "ON WISHLIST" badge, its own
 *   buttons only add (never remove), and it links to the game it was recommended for ("Since you wish for ...")
 * - an older box without data-ds-appid, with only its own buttons
 * - newer capsules (Discounts & Events, the Calendar): "Focusable" links; hovering one shows a "..." button whose menu
 *   offers "Add to wishlist" / "Remove from wishlist" and "Ignore Game" / "Remove from ignore list"
 * - a plain link to a game
 * Steam's own wishlist functions record into window.clicks.wishlist / .ignore, capsule menus into
 * .capsuleWishlist / .capsuleIgnore ("remove:<app ID>" when removing), and buttons into their own counters.
 * language polish gives the capsule menu Polish options. The add options and "Preferencje" are as seen on Steam in
 * Polish; the menu closes when the page is saved, so the remove options are the likely wording, not a copy.
 * store is how Steam's server answers its functions (see FakeDynamicStore).
 * @param {{language?: 'english'|'polish', store?: 'succeed'|'fail'|'never'}} [options]
 */
const SteamFrontPage = ( { language = 'english', store = 'succeed' } = {} ) => `<!doctype html>
	<meta charset="utf-8">
	<title>Welcome to Steam</title>
	<header style="height: 60px"><a id="header-wishlist" href="https://store.steampowered.com/wishlist/" onclick="clicks.headerWishlist++; return false">Wishlist (2)</a> <span id="account_pulldown">Account</span></header>
	<div class="home_page_content" style="padding: 20px">
		<div class="home_content single">
			<div class="title">The Wolf Among Us Remastered</div>
			<div class="reason">Since you wish for <a id="since" href="https://store.steampowered.com/app/777/Golden_Idol/" onclick="return false">The Rise of the Golden Idol</a></div>
			<div class="actions">
				<a class="btnv6_white_transparent btn_small_tall" href="https://store.steampowered.com/app/333/The_Wolf_Among_Us/?snr=1_239" onclick="clicks.opened++; return false">Visit Product Page</a>
				<a class="btnv6_white_transparent btn_small_tall" href="#" onclick="clicks.boxButtonWishlist++; return false">Add to your wishlist</a>
				<a class="btnv6_white_transparent btn_small_tall" onclick="clicks.boxButtonIgnore++; return false">Ignore</a>
				<a class="btnv6_white_transparent btn_small_tall" href="https://store.steampowered.com/recommended/morelike/app/333/" onclick="return false">Find More like this</a>
			</div>
			<div class="gamelink home_content_items ds_flagged ds_wishlist" data-ds-appid="333">
				<a class="capsule_image_ctn" href="https://store.steampowered.com/app/333/The_Wolf_Among_Us/?snr=1_239" onclick="clicks.opened++; return false">
					<div class="ds_flag ds_wishlist_flag">ON WISHLIST</div><img class="box-screenshot" alt="" width="300" height="100">
				</a>
			</div>
		</div>
		<div class="older_box" style="margin-top: 20px">
			<div class="older-title">An older recommendation</div>
			<a class="btn_small" href="https://store.steampowered.com/app/666/Older/" onclick="return false">Visit Product Page</a>
			<a class="btn_small" href="javascript:void( clicks.olderBoxWishlist++ )"><span>Add to your wishlist</span></a>
			<a class="btn_small" href="javascript:void( clicks.olderBoxIgnore++ )"><span>Ignore</span></a>
		</div>
		<div class="capsules" style="display: flex; gap: 40px; margin-top: 20px">
			${[ [ 444, 'Doom' ], [ 555, 'Cat_Cafe' ] ].map( ( [ appid, name ] ) => `
			<div class="capsule-ctn Panel Focusable" data-app="${appid}">
				<div class="hover-wrap"><a class="Focusable" href="https://store.steampowered.com/app/${appid}/${name}/" style="display: block; width: 200px; height: 120px" onclick="clicks.opened++; return false"></a></div>
				<div class="menu-ctn"><button class="menu-button" aria-label="Wishlist and ignore options" aria-expanded="false" style="display: none">⋯</button></div>
			</div>` ).join( '<div class="gap" style="width: 40px; height: 120px"></div>' )}
		</div>
		<a id="plain-game" href="https://store.steampowered.com/app/888/Plain/" style="display: block; height: 40px; margin-top: 20px" onclick="clicks.opened++; return false">A plain link to a game</a>
	</div>
	<script>
		window.clicks = { wishlist: [], ignore: [], boxButtonWishlist: 0, boxButtonIgnore: 0, olderBoxWishlist: 0, olderBoxIgnore: 0, headerWishlist: 0, opened: 0, capsuleWishlist: [], capsuleIgnore: [] };
		window.keysSeenByPage = [];
		window.addEventListener( 'keydown', ( e ) => keysSeenByPage.push( e.code ) );
		${FakeDynamicStore( [ 333 ], store )}

		// Like Steam: hovering a capsule shows its "..." button, which opens a menu a moment later
		const capsuleState = { wishlist: new Set(), ignored: new Set() };

		for( const capsule of document.querySelectorAll( '.capsule-ctn' ) )
		{
			const button = capsule.querySelector( '.menu-button' );
			capsule.addEventListener( 'mouseenter', () => button.style.display = '' );
			capsule.addEventListener( 'mouseleave', () => button.style.display = 'none' );

			button.addEventListener( 'click', () =>
			{
				const appid = capsule.dataset.app;
				document.querySelectorAll( '.contextMenuPopup' ).forEach( ( menu ) => menu.remove() );

				setTimeout( () =>
				{
					const wishlisted = capsuleState.wishlist.has( appid );
					const ignored = capsuleState.ignored.has( appid );
					const menu = document.createElement( 'div' );
					menu.className = 'contextMenuPopup visible ready';
					const text = ${JSON.stringify( CAPSULE_MENU[ language ] )};
					menu.innerHTML = '<div class="contextMenuItem" role="menuitem" data-choice="wishlist">' + ( wishlisted ? text.unwishlist : text.wishlist ) + '</div>' +
						'<div class="contextMenuItem" role="menuitem" data-choice="ignore">' + ( ignored ? text.unignore : text.ignore ) + '</div>' +
						'<div class="contextMenuItem" role="menuitem">' + text.preferences + '</div>';
					menu.addEventListener( 'click', ( event ) =>
					{
						const choice = event.target.closest( '.contextMenuItem' ).dataset.choice;
						const set = choice === 'wishlist' ? capsuleState.wishlist : capsuleState.ignored;
						const list = choice === 'wishlist' ? clicks.capsuleWishlist : clicks.capsuleIgnore;

						if( choice )
						{
							list.push( ( set.has( appid ) ? 'remove:' : '' ) + appid );
							set.has( appid ) ? set.delete( appid ) : set.add( appid );
						}

						menu.remove();
					} );
					document.body.append( menu );
				}, 30 );
			} );
		}
	</script>`;

module.exports = { SteamFrontPage };
