// @ts-check
'use strict';

// A Steam store list, as a mock page for the tests. Shaped like the real markup the finders look at.

const { FakeDynamicStore } = require( './dynamic-store' );

/**
 * A Steam store list (like the tabs on the front page), built like Steam's markup: each game row has data-ds-appid
 * and, when signed in, an options button (.ds_options). Clicking it shows a .ds_options_tooltip menu a moment later.
 * Menu choices are recorded in window.clicks.wishlist / .ignore as app IDs; window.clicks.opened counts rows opened by a click.
 * With dynamicStore (the default), the page also has Steam's own wishlist functions, which the extension prefers.
 * store is how Steam's server answers its functions (see FakeDynamicStore).
 * @param {{signedIn?: boolean, wishlisted?: boolean, dynamicStore?: boolean, store?: 'succeed'|'fail'|'never'}} [options]
 */
const SteamListPage = ( { signedIn = true, wishlisted = false, dynamicStore = true, store = 'succeed' } = {} ) =>
{
	const Row = ( appid, name ) => `
		<a class="tab_item" data-ds-appid="${appid}" href="https://store.steampowered.com/app/${appid}/${name}/" style="display: block; height: 60px">
			<div class="tab_item_name">${name}</div>
			${signedIn ? '<div class="ds_options"><div></div></div>' : ''}
		</a>`;

	return `<!doctype html>
		<title>Welcome to Steam</title>
		<header style="height: 80px"><input id="store_nav_search_term">${signedIn ? '<span id="account_pulldown">Account</span>' : '<a class="global_action_link" href="https://store.steampowered.com/login/?redir=">login</a>'}</header>
		<div class="tab_content">${Row( 111, 'Fleshborn' )}${Row( 222, 'Me_and_You' )}</div>
		<script>
			window.clicks = { wishlist: [], ignore: [], opened: 0 };
			${dynamicStore ? FakeDynamicStore( wishlisted ? [ 111 ] : [], store ) : ''}
			window.keysSeenByPage = [];
			window.addEventListener( 'keydown', ( e ) => keysSeenByPage.push( e.code ) );

			document.addEventListener( 'click', ( e ) =>
			{
				const options = e.target.closest( '.ds_options' );

				if( !options )
				{
					if( e.target.closest( 'a.tab_item' ) )
					{
						e.preventDefault();
						clicks.opened++;
					}

					return;
				}

				e.preventDefault();
				e.stopPropagation();

				const appid = options.closest( '[data-ds-appid]' ).dataset.dsAppid;
				document.querySelectorAll( '.ds_options_tooltip' ).forEach( ( menu ) => menu.remove() );

				setTimeout( () =>
				{
					const menu = document.createElement( 'div' );
					menu.className = 'ds_options_tooltip';
					menu.innerHTML = '<div class="option" data-choice="wishlist">${wishlisted ? 'Remove from your wishlist' : 'Add to your wishlist'}</div>' +
						'<div class="option" data-choice="ignore">Ignore</div><a class="option" href="#">Store preferences</a>';
					menu.addEventListener( 'click', ( event ) =>
					{
						event.preventDefault();
						const choice = event.target.closest( '.option' ).dataset.choice;

						if( choice )
						{
							clicks[ choice ].push( appid );
						}

						menu.remove();
					} );
					document.body.append( menu );
				}, 30 );
			}, true );
		</script>`;
};

module.exports = { SteamListPage };
