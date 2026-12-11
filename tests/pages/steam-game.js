// @ts-check
'use strict';

// A Steam game page, as a mock page for the tests. Shaped like the real markup the finders look at.

/**
 * A Steam store game page, built like Steam's own markup: each button comes as an inactive and an active
 * version (e.g. "Follow" and "Following"), and only one of them is shown.
 * Like on Steam, the Wishlist buttons are javascript: links, which content scripts can't run by clicking them.
 * @param {{signedIn?: boolean, wishlisted?: boolean, following?: boolean, ignored?: boolean, owned?: boolean}} [options]
 */
const SteamStorePage = ( { signedIn = true, wishlisted = false, following = false, ignored = false, owned = false } = {} ) =>
{
	const hide = ( hidden ) => hidden ? 'style="display: none"' : '';

	const Pair = ( name, active, inactiveLabel, activeLabel ) => `
		<div class="queue_control_button queue_btn_${name}">
			<div class="btnv6_blue_hoverfade btn_medium queue_btn_inactive" ${hide( active )} onclick="clicks.${name}++"><span>${inactiveLabel}</span></div>
			<div class="btnv6_blue_hoverfade btn_medium queue_btn_active" ${hide( !active )} onclick="clicks.un${name}++"><span>${activeLabel}</span></div>
		</div>`;

	// An owned game has no Wishlist button at all, like on the real page
	const wishlistAreas = owned ? '' : `
		<div id="add_to_wishlist_area" ${hide( wishlisted )}>
			<a class="btnv6_blue_hoverfade btn_medium" href="javascript:void( clicks.wishlist++ )"><span>Add to your wishlist</span></a>
		</div>
		<div id="add_to_wishlist_area_success" ${hide( !wishlisted )}>
			<a class="btnv6_blue_hoverfade btn_medium queue_btn_active" href="javascript:void( clicks.unwishlist++ )"><span>On Wishlist</span></a>
		</div>`;

	const actions = signedIn ? `${wishlistAreas}
		${Pair( 'follow', following, 'Follow', 'Following' )}
		<div class="queue_control_button queue_btn_ignore">
			<button class="btnv6_blue_hoverfade btn_medium queue_btn_inactive" ${hide( ignored )} onclick="clicks.ignore++"><span>Ignore</span></button>
			<div class="btnv6_blue_hoverfade btn_medium queue_btn_active" ${hide( !ignored )} onclick="clicks.unignore++"><span>Ignored</span></div>
		</div>
		<div class="queue_ignore_menu" style="display: none">
			<button id="queue_ignore_menu_option_not_interested" class="queue_menu_option" role="menuitem" onclick="clicks.ignore++">
				<div class="option_title">Ignore This (Default)</div>
				<div class="option_subtitle">Hide from store, ignore notifications, and don't use this to generate other recommendations.</div>
			</button>
			<button id="queue_ignore_menu_option_owned_elsewhere" class="queue_menu_option" role="menuitem" onclick="clicks.ignoreElsewhere++">
				<div class="queue_menu_option_label"><div class="option_title">Played on Another Platform</div> Hide from store. Can be used to generate recommendations.</div>
			</button>
		</div>`
		: '<p>Sign in to add this item to your wishlist, follow it, or mark it as ignored</p>';

	return `<!doctype html>
		<title>Counter-Strike 2 on Steam</title>
		<header><a class="menuitem" href="https://store.steampowered.com/wishlist/">Wishlist</a> <input id="store_nav_search_term"></header>
		<div id="appHubAppName" class="apphub_AppName">Counter-Strike 2</div>
		<div class="queue_actions_ctn">${actions}</div>
		<script>
			window.clicks = { wishlist: 0, unwishlist: 0, follow: 0, unfollow: 0, ignore: 0, unignore: 0, ignoreElsewhere: 0 };
			window.keysSeenByPage = [];
			window.addEventListener( 'keydown', ( e ) => keysSeenByPage.push( e.code ) );
		</script>`;
};

module.exports = { SteamStorePage };
