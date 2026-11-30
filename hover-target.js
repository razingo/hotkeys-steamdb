'use strict';

// Finds what's under the mouse and what each shortcut can do with it. Used by content.js.
//
// Five finders: SteamDB's game popup, a Steam game page, games in Steam's older store sections (list rows and
// recommendation boxes), the front page's recommendation box with its own buttons, and any other game link
// (Steam's newer capsules and sale page tiles). Each result says, for every action that works there, how to do it
// and which element to flash.
//
// Only FindHoverTarget is shared. Everything else stays inside, because in Firefox all content scripts
// share one global space and these helpers would end up in it.

/**
 * How to do one action on the hover target:
 *  - open: open the Steam store page at href
 *  - click: press the element right here (on SteamDB)
 *  - page-click: press the element from the Steam page's own context, through steam-page-click.js, because
 *    Steam's Wishlist button is a javascript: link and browsers don't run those when an extension clicks them
 *  - toggle: Steam's own wishlist and ignore functions, for games in Steam's older store sections
 *  - capsule: the option in the ... menu of one of Steam's newer capsules (element is that ... button)
 * @typedef {{how: 'open', href: string, flash: HTMLElement} | {how: 'click'|'page-click'|'toggle'|'capsule', element: HTMLElement, flash: HTMLElement}} HoverAction
 * @typedef {{site: 'steam'|'steamdb', actions: Record<string, HoverAction>}} HoverTarget
 *   site: where this is, so content.js can apply the "Also on the Steam store" setting without working it out itself
 */

/** @type {() => HoverTarget|null} */
var FindHoverTarget = ( () =>
{
	// Buttons are found by their label, so this survives class name changes on the site.
	// Labels may change after a click (e.g. "Wishlisted", "Unfollow", "Ignored"), hence the loose patterns.
	const LABELS = {
		store: /^store$/i,
		wishlist: /wishlist/i,
		follow: /follow/i,
		ignore: /ignore/i,
	};

	const CLICKABLE = 'a, button, [role="button"]';

	// A fully transparent element doesn't count as shown. Every browser the manifest allows has checkVisibility.
	const IsVisible = ( el ) => el.checkVisibility( { checkOpacity: true, checkVisibilityCSS: true } );

	const LabelOf = ( el ) => ( el.textContent || el.getAttribute( 'aria-label' ) || '' ).trim().replace( /\s+/g, ' ' );

	const Matches = ( el, action ) => LABELS[ action ].test( LabelOf( el ) );

	// Text shown under the popup's screenshot, used to tell the popup apart from other "Store" links
	const POPUP_HINT = /click to view screenshots/i;

	// Finds the open popup, starting from its Store button. Wishlist, Follow and Ignore are optional:
	// steamdb.info only shows them when the SteamDB extension is installed.
	// Returns the buttons that are present, e.g. { store } or { store, wishlist, follow, ignore }.
	const FindPopupButtons = () =>
	{
		const candidates = [ ...document.querySelectorAll( CLICKABLE ) ]
			.filter( ( el ) => Matches( el, 'store' ) && IsVisible( el ) );

		// Prefer the most recently added one, popups are usually appended at the end of the page
		for( const store of candidates.reverse() )
		{
			let container = store.parentElement;

			// The popup never is the whole page, so stop below <body>
			for( let depth = 0; container && container !== document.body && depth < 6; depth++, container = container.parentElement )
			{
				const buttons = [ ...container.querySelectorAll( CLICKABLE ) ].filter( IsVisible );

				// Reached a container with another Store link, so we've walked out of the popup
				if( buttons.some( ( el ) => el !== store && Matches( el, 'store' ) ) )
				{
					break;
				}

				const found = { store };

				for( const action of [ 'wishlist', 'follow', 'ignore' ] )
				{
					found[ action ] = buttons.find( ( el ) => Matches( el, action ) );
				}

				// innerText only has visible text, so script contents and hidden elements don't count
				if( POPUP_HINT.test( container.innerText ) || ( found.wishlist && found.follow && found.ignore ) )
				{
					return found;
				}
			}
		}

		return null;
	};

	// Steam's own buttons are divs and links styled as buttons
	const STEAM_CLICKABLE = `${CLICKABLE}, [class*="btn"]`;

	// Finds Wishlist, Follow and Ignore on a Steam store game page (store.steampowered.com/app/...).
	// They're only shown when signed in to Steam. There's no Store button: you're already on the store.
	const FindSteamStoreButtons = () =>
	{
		// The box under the game's header that holds these buttons
		const container = document.querySelector( '.queue_actions_ctn' );

		if( !container )
		{
			return null;
		}

		const candidates = [ ...container.querySelectorAll( STEAM_CLICKABLE ) ].filter( IsVisible );
		const found = {};

		for( const action of [ 'wishlist', 'follow', 'ignore' ] )
		{
			const matching = candidates.filter( ( el ) => Matches( el, action ) );

			// Steam wraps each button in another element with "btn" in its class, so take the innermost match
			found[ action ] = matching.find( ( el ) => !matching.some( ( other ) => other !== el && el.contains( other ) ) );
		}

		// "Played on Another Platform" sits in the menu next to Ignore, which is usually closed.
		// It's pressed while hidden, so it only counts when the Ignore button is there too.
		if( found.ignore )
		{
			found.ignoreElsewhere = document.getElementById( 'queue_ignore_menu_option_owned_elsewhere' ) ??
				[ ...document.querySelectorAll( '[role="menuitem"]' ) ].find( ( el ) => /played on another platform/i.test( LabelOf( el ) ) );
		}

		return found;
	};

	const STEAM_GAME_LINK = /^https:\/\/store\.steampowered\.com\/app\/(\d+)/;
	const IS_STEAM_STORE = location.hostname === 'store.steampowered.com';

	// Read on every key press: Steam's newer pages can change the address without reloading
	const PageAppId = () => STEAM_GAME_LINK.exec( location.href )?.[ 1 ];

	const Hovered = () => [ ...document.querySelectorAll( ':hover' ) ].pop();

	// Steam's older header has an account menu, the newer one doesn't. Signed out, both show a link to the login page.
	const IsSignedInToSteam = () => !!document.getElementById( 'account_pulldown' ) ||
		!document.querySelector( 'a[href*="store.steampowered.com/login"], a[href^="/login"]' );

	const AppIdOf = ( link ) => link ? STEAM_GAME_LINK.exec( link.href )?.[ 1 ] : undefined;

	// Games in Steam's older store sections carry data-ds-appid: rows in store lists (front page tabs, search results),
	// recommendation rows ("Under 40 zł" and the like) and the recommendation boxes at the bottom of the front page
	// ("Since you wish for ..."). For these, steam-page-click.js uses Steam's own wishlist and ignore functions, so
	// Wishlist and Ignore toggle: they also remove from the wishlist and unignore, which the boxes' own buttons can't.
	// Only when signed in to Steam.
	const FindSteamDynamicItem = () =>
	{
		const hovered = Hovered();
		// The box, or the thin margin around it that belongs to its container
		const box = hovered?.closest( '.home_content.single' ) ?? hovered?.closest( '.home_content_single_ctn' );
		const item = hovered?.closest( '[data-ds-appid]' ) ?? box?.querySelector( '[data-ds-appid]' );
		const appid = item?.dataset.dsAppid;

		// Bundles list several apps; signed out, there's no wishlist to change
		if( !appid || !/^\d+$/.test( appid ) || !IsSignedInToSteam() )
		{
			return null;
		}

		// Hovering a link to another game, such as "Since you wish for ...", isn't about this game
		const hoveredAppId = AppIdOf( hovered.closest( 'a[href]' ) );

		if( hoveredAppId && hoveredAppId !== appid )
		{
			return null;
		}

		const links = [ item.closest( 'a[href]' ), ...item.querySelectorAll( 'a[href]' ), ...( box ? box.querySelectorAll( 'a[href]' ) : [] ) ];
		const link = links.find( ( el ) => el && AppIdOf( el ) === appid );

		return { item, link };
	};

	// Exact labels of Steam's action buttons, so links such as "Wishlist (2)" in Steam's header don't count
	const STEAM_BUTTON_LABELS = {
		wishlist: /^(add to (your )?wishlist|on wishlist|remove from (your )?wishlist)$/i,
		follow: /^(follow|following|unfollow)$/i,
		ignore: /^(ignore|ignored|ignore game)$/i,
	};

	// A box under the mouse with its own Wishlist / Ignore buttons, like the recommendation on Steam's front page.
	// Walks up from the mouse until it finds exactly one Wishlist button. It stops when it has clearly left the box:
	// a second Wishlist button, or links to more than two games (a box links to its game, and maybe to the game
	// it was recommended for, as in "Since you wish for ...").
	const FindSteamHoveredBox = () =>
	{
		const hovered = Hovered();
		const hoveredAppId = AppIdOf( hovered?.closest( 'a[href]' ) );
		let container = hovered;

		for( let depth = 0; container && container !== document.body && depth < 10; depth++, container = container.parentElement )
		{
			const gameLinks = [ ...container.querySelectorAll( 'a[href]' ) ].filter( ( el ) => STEAM_GAME_LINK.test( el.href ) );

			if( new Set( gameLinks.map( AppIdOf ) ).size > 2 )
			{
				return null;
			}

			// Links to a game page aren't action buttons, even when their text says "ON WISHLIST" (a badge on the image)
			const buttons = [ ...container.querySelectorAll( STEAM_CLICKABLE ) ]
				.filter( ( el ) => IsVisible( el ) && !AppIdOf( el.closest( 'a[href]' ) ) );
			const Innermost = ( label ) =>
			{
				const matching = buttons.filter( ( el ) => label.test( LabelOf( el ) ) );
				return matching.filter( ( el ) => !matching.some( ( other ) => other !== el && el.contains( other ) ) );
			};

			const wishlist = Innermost( STEAM_BUTTON_LABELS.wishlist );

			if( wishlist.length > 1 )
			{
				return null;
			}

			if( wishlist.length === 1 )
			{
				// The game page's own buttons are handled by FindSteamStoreButtons, which also knows "Played elsewhere"
				if( wishlist[ 0 ].closest( '.queue_actions_ctn' ) )
				{
					return null;
				}

				// The box's own game: its "Visit Product Page" link, otherwise its first game link
				const gameLink = gameLinks.find( ( el ) => /^visit product page$/i.test( LabelOf( el ) ) ) ?? gameLinks[ 0 ];

				// Hovering a link to another game, such as "Since you wish for ...", isn't about this box's game
				if( hoveredAppId && hoveredAppId !== AppIdOf( gameLink ) )
				{
					return null;
				}

				return {
					store: gameLink,
					wishlist: wishlist[ 0 ],
					follow: Innermost( STEAM_BUTTON_LABELS.follow )[ 0 ],
					ignore: Innermost( STEAM_BUTTON_LABELS.ignore )[ 0 ],
				};
			}
		}

		return null;
	};

	// Steam's newer capsules (Discounts & Events, the Personal Calendar, ...) are links marked "Focusable".
	// While the mouse is over one, Steam shows a "..." button next to it, whose menu Wishlist and Ignore use.
	// That button is found here and handed to steam-page-click.js, which only opens the menu and picks the option.
	const CapsuleMenuButton = ( link ) =>
	{
		let container = link;

		for( let depth = 0; depth < 4 && container; depth++, container = container.parentElement )
		{
			const buttons = [ ...container.querySelectorAll( 'button' ) ].filter( IsVisible );

			if( buttons.length )
			{
				return buttons.length === 1 ? buttons[ 0 ] : null;
			}
		}

		return null;
	};

	// Tiles on Steam's sale pages (e.g. /specials) show their own "Add to wishlist" / "Remove from wishlist" button
	// while the mouse is over them. There's no Ignore there. Only looks inside this one game's tile.
	const WISHLIST_TOGGLE = /^(add to|remove from) (your )?wishlist$/i;

	const FindTileWishlistButton = ( link ) =>
	{
		let container = link;

		for( let depth = 0; depth < 5 && container && container !== document.body; depth++, container = container.parentElement )
		{
			const games = new Set( [ ...container.querySelectorAll( 'a[href]' ) ].map( AppIdOf ).filter( Boolean ) );

			if( games.size > 1 )
			{
				return null;
			}

			// innerText only has visible text, so a wrapper around a hidden button doesn't count as the button
			const matching = [ ...container.querySelectorAll( 'div, span, button, a' ) ]
				.filter( ( el ) => IsVisible( el ) && WISHLIST_TOGGLE.test( ( el.innerText || '' ).trim().replace( /\s+/g, ' ' ) ) );
			const innermost = matching.find( ( el ) => !matching.some( ( other ) => other !== el && el.contains( other ) ) );

			if( innermost )
			{
				return innermost;
			}
		}

		return null;
	};

	// Any other game under the mouse: Store opens its page. On a game page, hovering a link to the same game
	// doesn't count, so the page's own buttons still work. A capsule's "..." menu or a sale tile's own wishlist
	// button handles Wishlist (and Ignore, for capsules).
	const FindSteamHoveredGame = () =>
	{
		const link = Hovered()?.closest( 'a[href]' );
		const appid = AppIdOf( link );

		if( !appid || appid === PageAppId() )
		{
			return null;
		}

		const menuButton = link.closest( '.Focusable' ) ? CapsuleMenuButton( link ) : null;

		if( menuButton )
		{
			return { link, menuButton };
		}

		return { link, tileWishlist: FindTileWishlistButton( link ) ?? undefined };
	};

	// Turns the buttons a finder found into actions: Store opens its link, the rest get clicked.
	// Nothing to press (a signed-out game page, say) means no target, like everywhere else.
	/** @param {Record<string, HTMLElement|undefined>} buttons */
	const PressButtons = ( buttons ) =>
	{
		/** @type {Record<string, HoverAction>} */
		const actions = {};

		for( const [ action, element ] of Object.entries( buttons ) )
		{
			if( !element )
			{
				continue;
			}

			// An option in Steam's closed Ignore menu can't show a flash, so the Ignore button shows it
			const flash = IsVisible( element ) ? element : ( buttons.ignore ?? element );
			const href = action === 'store' ? element.closest( 'a[href]' )?.href : undefined;

			actions[ action ] = href ? { how: 'open', href, flash } : { how: IS_STEAM_STORE ? 'page-click' : 'click', element, flash };
		}

		return Object.keys( actions ).length ? { actions } : null;
	};

	// A game in Steam's older store sections: Store opens its page, Wishlist and Ignore use Steam's own functions
	const FromDynamicItem = ( found ) =>
	{
		if( !found )
		{
			return null;
		}

		const { item, link } = found;

		/** @type {Record<string, HoverAction>} */
		const actions = {
			wishlist: { how: 'toggle', element: item, flash: item },
			ignore: { how: 'toggle', element: item, flash: item },
		};

		if( link )
		{
			actions.store = { how: 'open', href: link.href, flash: link };
		}

		return { actions };
	};

	// Any other game link under the mouse: one of Steam's newer capsules, or a tile on a sale page
	const FromHoveredGame = ( found ) =>
	{
		if( !found )
		{
			return null;
		}

		const { link, menuButton, tileWishlist } = found;

		// The event goes to the "..." button, the flash stays on the game you're looking at
		if( menuButton )
		{
			return {
				actions: {
					store: { how: 'open', href: link.href, flash: link },
					wishlist: { how: 'capsule', element: menuButton, flash: link },
					ignore: { how: 'capsule', element: menuButton, flash: link },
				},
			};
		}

		return PressButtons( { store: link, wishlist: tileWishlist } );
	};

	const FromButtons = ( buttons ) => buttons ? PressButtons( buttons ) : null;

	return () =>
	{
		if( IS_STEAM_STORE )
		{
			// Whatever is under the mouse comes first, then the game page's own buttons
			const target = FromDynamicItem( FindSteamDynamicItem() ) ??
				FromButtons( FindSteamHoveredBox() ) ??
				FromHoveredGame( FindSteamHoveredGame() ) ??
				FromButtons( FindSteamStoreButtons() );

			return target && { site: 'steam', ...target };
		}

		const target = FromButtons( FindPopupButtons() );
		return target && { site: 'steamdb', ...target };
	};
} )();
