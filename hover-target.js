// @ts-check
'use strict';

// Needs: nothing from the other files
//
// Finds what's under the mouse and what each shortcut can do with it. Used by content.js.
//
// One finder per layout, all with the same shape: given what's under the mouse, return which game it's about (appid,
// when known) and the actions that work there, or null if this layout doesn't apply. On SteamDB there's one, the game
// popup. On Steam there are four,
// tried in this order, because whatever is under the mouse comes before the game page's own buttons:
//  1. a game in Steam's older store sections: list rows and recommendation boxes (they carry data-ds-appid)
//  2. a box with its own Wishlist / Ignore buttons, such as an older front page recommendation
//  3. any other game link: Steam's newer capsules (their "..." menu) or sale page tiles (their wishlist button)
//  4. a game page's own buttons (and when none of them can be found, the game page itself, with nothing to press)
// They share a few helpers: walking up from an element, picking the innermost match, and the label patterns.
// One rule covers all of them: on a game's own page, anything about that same game (in a list or a box on the
// page) is left to the page's own buttons, which also have Follow and "Played elsewhere".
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
 * @typedef {{how: 'open', href: string, flash: HTMLElement} | {how: 'click'|'page-click'|'toggle'|'capsule', element:
 * HTMLElement, flash: HTMLElement}} HoverAction
 * @typedef {{appid?: string, actions: Record<string, HoverAction>, game?: HTMLElement, layout: string}} HoverTarget
 *   appid: the game's id, when the layout knows it. game: the element that is the game, flashed amber when a key has no button on it here. Each layout says which
 *   it is (the popup's Store button, a list row, the game's link, a game page's title).
 *   layout: which finder found it, for the bug report details: popup, game-page, list-row, box, capsule, tile or link.
 *   A game page with nothing to press on it still is a target, with no actions, so a key there can say so.
 */

/**
 * What's under the mouse on this site, and how each shortcut works there. content.js says which site it is, so this
 * doesn't read the address to find out (the game page's own address is still read, to tell which game the page is).
 * @type {( site: 'steam'|'steamdb' ) => HoverTarget|null}
 */
var FindHoverTarget = ( () =>
{
	// What Steam's buttons say, in each language we have: English, and the Polish seen on real Steam pages (the Polish
	// "remove from wishlist" is the likely wording, not a copy). One table, so a language is added in one place. The
	// page script can't load this file, so its menu patterns (MENU_LABELS in steam-page-click.js) are checked against
	// these words by tests/package-scripts.node.spec.js.
	const WORDS = {
		addToWishlist: [ 'add to wishlist', 'add to your wishlist', 'dodaj do listy życzeń' ],
		onWishlist: [ 'on wishlist' ],
		removeFromWishlist: [ 'remove from wishlist', 'remove from your wishlist', 'usuń z listy życzeń' ],
		follow: [ 'follow', 'obserwuj' ],
		following: [ 'following', 'unfollow', 'obserwujesz' ],
		ignore: [ 'ignore', 'ignore game', 'ignoruj', 'ignoruj grę' ],
		ignored: [ 'ignored', 'zignorowano' ],
		playedElsewhere: [ 'played on another platform', 'grane na innej platformie' ],
	};

	// Exactly one of these words, so links such as "Wishlist (2)" in Steam's header don't count
	const Exactly = ( ...kinds ) => new RegExp( `^(${kinds.flatMap( ( kind ) => WORDS[ kind ] ).join( '|' )})$`, 'i' );

	// Most buttons are found by their label, so this survives class name changes on the sites. The game page is the
	// exception: its buttons are found by Steam's ids first, so it works in every language (GAME_PAGE_AREAS below).
	const LABELS = {
		// SteamDB's popup and Steam's game page. Labels change after a click ("Wishlisted", "Unfollow", "Ignored"),
		// hence the loose patterns.
		loose: { store: /^store$/i, wishlist: /wishlist|życzeń/i, follow: /follow|obserw/i, ignore: /ignor/i },

		// Buttons in boxes on the store, exactly
		exact: {
			wishlist: Exactly( 'addToWishlist', 'onWishlist', 'removeFromWishlist' ),
			follow: Exactly( 'follow', 'following' ),
			ignore: Exactly( 'ignore', 'ignored' ),
		},

		// A sale tile's own button, which only adds or removes
		tileWishlist: Exactly( 'addToWishlist', 'removeFromWishlist' ),
		playedElsewhere: new RegExp( WORDS.playedElsewhere.join( '|' ), 'i' ),
		visitProductPage: /^visit product page$/i,

		// Text shown under SteamDB's popup screenshot, used to tell the popup apart from other "Store" links
		popupHint: /click to view screenshots/i,
	};

	// Where a game page keeps each button: Wishlist has an area for each state, Follow and Ignore have both their
	// states (say "Follow" and "Following") in one, with one of them hidden
	const GAME_PAGE_AREAS = {
		wishlist: '#add_to_wishlist_area, #add_to_wishlist_area_success',
		follow: '.queue_actions_ctn .queue_btn_follow',
		ignore: '.queue_actions_ctn .queue_btn_ignore',
	};

	const CLICKABLE = 'a, button, [role="button"]';

	// Steam's own buttons are divs and links styled as buttons
	const STEAM_CLICKABLE = `${CLICKABLE}, [class*="btn"]`;

	const STEAM_GAME_LINK = /^https:\/\/store\.steampowered\.com\/app\/(\d+)/;

	// Text people wrote (a game's description, reviews): a link or a button in there can say anything, so it is never
	// one of Steam's own buttons, however its words read
	const USER_TEXT = '#game_area_description, .game_area_description, .review_box, .apphub_Card';

	// A fully transparent element doesn't count as shown. Every browser the manifest allows has checkVisibility.
	const IsVisible = ( el ) => el.checkVisibility( { checkOpacity: true, checkVisibilityCSS: true } );

	// The elements under root that match the selector and are shown
	const Shown = ( root, selector ) => [ ...root.querySelectorAll( selector ) ].filter( IsVisible );

	// The label in the page's markup, hidden parts included
	const LabelOf = ( el ) => ( el.textContent.trim() || el.getAttribute( 'aria-label' ) || '' ).trim().replace( /\s+/g, ' ' );

	// Only the text you can see: innerText leaves out hidden elements and scripts. For containers that hold
	// both a visible and a hidden version of a button.
	const VisibleTextOf = ( el ) => ( el.innerText || '' ).trim().replace( /\s+/g, ' ' );

	// Steam wraps buttons in more elements that match too, so of nested matches keep the innermost ones
	const Innermost = ( elements ) => elements.filter( ( el ) => !elements.some( ( other ) => other !== el && el.contains( other ) ) );

	const STOP = Symbol( 'stop' );

	/**
	 * Walks up from start, at most maxDepth levels and never as far as <body> (no layout is the whole page).
	 * Returns the first thing visit returns, or null if it returns STOP (it has walked out of the layout) or nothing.
	 * @template T
	 * @param {Element|null|undefined} start @param {number} maxDepth @param {( container: Element ) => T|typeof
	 * STOP|undefined} visit
	 * @returns {T|null}
	 */
	const WalkUp = ( start, maxDepth, visit ) =>
	{
		let container = start;

		for( let depth = 0; container && container !== document.body && depth < maxDepth; depth++, container = container.parentElement )
		{
			const result = visit( container );

			if( result === STOP )
			{
				return null;
			}

			if( result !== undefined )
			{
				return result;
			}
		}

		return null;
	};

	const AppIdOf = ( link ) => link ? STEAM_GAME_LINK.exec( link.href )?.[ 1 ] : undefined;

	// The games a part of the page links to. Every finder asks this to tell one game's box from a row or a page of many.
	const GamesIn = ( container ) => new Set( [ ...container.querySelectorAll( 'a[href]' ) ].map( AppIdOf ).filter( Boolean ) );

	// Read on every key press: Steam's newer pages can change the address without reloading
	const PageAppId = () => STEAM_GAME_LINK.exec( location.href )?.[ 1 ];

	// Hovering a link to another game, such as "Since you wish for ...", isn't about this one
	const AboutOtherGame = ( hovered, appid ) =>
	{
		const hoveredAppId = AppIdOf( hovered?.closest( 'a[href]' ) );
		return !!hoveredAppId && hoveredAppId !== appid;
	};

	// Steam's older header has an account menu, the newer one doesn't. Signed out, both show a link to the login page.
	const IsSignedInToSteam = () => !!document.getElementById( 'account_pulldown' ) ||
		!document.querySelector( 'a[href*="store.steampowered.com/login"], a[href^="/login"]' );

	// Turns the buttons a layout found into the layout's target: Store opens its link, the rest get pressed the way
	// `how` says (click on SteamDB, page-click on Steam). appid is the game, when the layout knows it; game is the element
	// that is the game; layout names the finder. Nothing to press means no target here (GamePage is the exception, below).
	/** @param {'click'|'page-click'} how @param {Record<string, Element|undefined>} buttons @param {{appid?: string, game?: Element, layout: string}} about @returns {{appid?: string, actions: Record<string, HoverAction>, game?: HTMLElement, layout: string}|null} */
	const PressButtons = ( how, buttons, { appid, game, layout } ) =>
	{
		/** @type {Record<string, HoverAction>} */
		const actions = {};

		for( const [ action, found ] of Object.entries( buttons ) )
		{
			if( !found )
			{
				continue;
			}

			// Steam's and SteamDB's buttons and links are all HTML elements, as the finders look for them
			const element = /** @type {HTMLElement} */ ( found );

			// An option in Steam's closed Ignore menu can't show a flash, so the Ignore button shows it
			const flash = /** @type {HTMLElement} */ ( IsVisible( element ) ? element : ( buttons.ignore ?? element ) );
			const href = action === 'store' ? /** @type {HTMLAnchorElement|null} */ ( element.closest( 'a[href]' ) )?.href : undefined;

			actions[ action ] = href ? { how: 'open', href, flash } : { how, element, flash };
		}

		return Object.keys( actions ).length ? { appid, actions, game: /** @type {HTMLElement|undefined} */ ( game ), layout } : null;
	};

	// SteamDB's game popup, found from its Store button: a link to the game's page on the Steam store (whatever it says,
	// so a translated page works) or a button called Store. A page's other links to a store game are everywhere on
	// SteamDB, so that only starts the search: the popup around it also has to say what it is, by its screenshot hint or
	// by having all three buttons. Wishlist, Follow and Ignore are optional: steamdb.info only shows them when the
	// SteamDB extension is installed.
	const SteamDbPopup = () =>
	{
		// Link first: it's cheap, and checking whether every link on the page is shown isn't
		const IsStore = ( el ) => AppIdOf( el ) || LABELS.loose.store.test( LabelOf( el ) );
		const stores = [ ...document.querySelectorAll( CLICKABLE ) ].filter( IsStore ).filter( IsVisible );

		// Prefer the most recently added one, popups are usually appended at the end of the page
		for( const store of stores.reverse() )
		{
			const found = WalkUp( store.parentElement, 6, ( container ) =>
			{
				const buttons = Shown( container, CLICKABLE );

				// Reached a container with another Store button or a link to another game, so we've walked out of the popup
				if( buttons.some( ( el ) => el !== store && IsStore( el ) && AppIdOf( el ) !== AppIdOf( store ) ) )
				{
					return STOP;
				}

				const [ wishlist, follow, ignore ] = [ 'wishlist', 'follow', 'ignore' ].map( ( action ) => buttons.find( ( el ) => LABELS.loose[ action ].test( LabelOf( el ) ) ) );

				if( LABELS.popupHint.test( VisibleTextOf( container ) ) || ( wishlist && follow && ignore ) )
				{
					return { store, wishlist, follow, ignore };
				}

				return undefined;
			} );

			if( found )
			{
				return PressButtons( 'click', found, { game: found.store, layout: 'popup' } );
			}
		}

		return null;
	};

	// 1. Games in Steam's older store sections carry data-ds-appid: rows in store lists (front page tabs, search
	// results), recommendation rows ("Under 40 zł" and the like) and the recommendation boxes at the bottom of the
	// front page ("Since you wish for ..."). steam-page-click.js uses Steam's own wishlist and ignore functions for
	// these, so Wishlist and Ignore toggle: they also remove and unignore, which the boxes' own buttons can't.
	// Only when signed in to Steam.
	const OlderStoreSection = ( hovered ) =>
	{
		// The box, or the thin margin around it that belongs to its container
		const box = hovered?.closest( '.home_content.single' ) ?? hovered?.closest( '.home_content_single_ctn' );
		const item = hovered?.closest( '[data-ds-appid]' ) ?? box?.querySelector( '[data-ds-appid]' );
		const appid = item?.dataset.dsAppid;

		// Bundles list several apps; signed out, there's no wishlist to change
		if( !appid || !/^\d+$/.test( appid ) || !IsSignedInToSteam() || AboutOtherGame( hovered, appid ) )
		{
			return null;
		}

		const links = [ item.closest( 'a[href]' ), ...item.querySelectorAll( 'a[href]' ), ...( box ? box.querySelectorAll( 'a[href]' ) : [] ) ];
		const link = links.find( ( el ) => el && AppIdOf( el ) === appid );

		/** @type {Record<string, HoverAction>} */
		const actions = {
			wishlist: { how: 'toggle', element: item, flash: item },
			ignore: { how: 'toggle', element: item, flash: item },
		};

		if( link )
		{
			actions.store = { how: 'open', href: link.href, flash: link };
		}

		return { appid, actions, game: item, layout: box ? 'box' : 'list-row' };
	};

	// 2. A box under the mouse with its own Wishlist / Ignore buttons and no data-ds-appid, such as an older front
	// page recommendation. Walks up until it finds exactly one Wishlist button. It stops when it has clearly left the
	// box: a second Wishlist button, or links to more than two games (a box links to its game, and maybe to the game
	// it was recommended for).
	const BoxWithButtons = ( hovered ) => WalkUp( hovered, 10, ( container ) =>
	{
		if( GamesIn( container ).size > 2 )
		{
			return STOP;
		}

		// Links to a game page aren't action buttons, even when their text says "ON WISHLIST" (a badge on the image)
		const buttons = Shown( container, STEAM_CLICKABLE ).filter( ( el ) => !AppIdOf( el.closest( 'a[href]' ) ) && !el.closest( USER_TEXT ) );
		const Labelled = ( action ) => Innermost( buttons.filter( ( el ) => LABELS.exact[ action ].test( LabelOf( el ) ) ) );
		const wishlist = Labelled( 'wishlist' );

		if( wishlist.length !== 1 )
		{
			return wishlist.length > 1 ? STOP : undefined;
		}

		// The game page's own buttons are layout 4, which also knows "Played elsewhere"
		if( wishlist[ 0 ].closest( '.queue_actions_ctn' ) )
		{
			return STOP;
		}

		const gameLinks = [ ...container.querySelectorAll( 'a[href]' ) ].filter( AppIdOf );

		// The box's own game: its "Visit Product Page" link, otherwise its first game link. A box that links to no game
		// can't say which game its buttons are for.
		const gameLink = gameLinks.find( ( el ) => LABELS.visitProductPage.test( LabelOf( el ) ) ) ?? gameLinks[ 0 ];

		if( !gameLink || AboutOtherGame( hovered, AppIdOf( gameLink ) ) )
		{
			return STOP;
		}

		// The button has to be this game's: the closest part of the page around it that links to a game links only to
		// this one. Otherwise it belongs to the game next door (two tiles in a row, one of them showing its button).
		const buttonsGames = WalkUp( wishlist[ 0 ].parentElement, 10, ( around ) =>
		{
			const games = GamesIn( around );
			return games.size ? games : undefined;
		} );

		if( buttonsGames && ( buttonsGames.size > 1 || !buttonsGames.has( AppIdOf( gameLink ) ) ) )
		{
			return STOP;
		}

		return PressButtons( 'page-click', { store: gameLink, wishlist: wishlist[ 0 ], follow: Labelled( 'follow' )[ 0 ], ignore: Labelled( 'ignore' )[ 0 ] }, { appid: AppIdOf( gameLink ), game: gameLink, layout: 'box' } );
	} );

	// Steam's newer capsules (Discounts & Events, the Personal Calendar, ...) are links marked "Focusable".
	// While the mouse is over one, Steam shows a "..." button next to it, whose menu Wishlist and Ignore use.
	// That button is found here and handed to steam-page-click.js, which only opens the menu and picks the option.
	// Steam marks it as a button that opens something (aria-expanded or aria-haspopup), so a carousel arrow, a Follow
	// button or a sale tile's Wishlist button beside it is never taken for it, and without the mark there is no menu.
	// Walking up stops at a part of the page that links to a second game: that is more than one capsule.
	const CapsuleMenuButton = ( link ) => WalkUp( link, 4, ( container ) =>
	{
		if( GamesIn( container ).size > 1 )
		{
			return STOP;
		}

		const menus = Shown( container, 'button' ).filter( ( el ) => !el.classList.contains( 'WishlistButton' ) && ( el.hasAttribute( 'aria-expanded' ) || el.hasAttribute( 'aria-haspopup' ) ) );

		if( menus.length )
		{
			return menus.length === 1 ? menus[ 0 ] : STOP;
		}

		return undefined;
	} );

	// Tiles on Steam's sale pages (e.g. /specials) show their own "Add to wishlist" / "Remove from wishlist" button
	// while the mouse is over them. There's no Ignore there. Only looks inside this one game's tile.
	const TileWishlistButton = ( link ) => WalkUp( link, 5, ( container ) =>
	{
		if( GamesIn( container ).size > 1 )
		{
			return STOP;
		}

		// Steam marks the button with a WishlistButton class, the same in every language
		const marked = Shown( container, '.WishlistButton' ).find( ( el ) => !el.closest( USER_TEXT ) );

		if( marked )
		{
			return marked;
		}

		// Otherwise by its text, in English or Polish. Visible text only, so a wrapper around a hidden button doesn't count as the button.
		const matching = Shown( container, 'div, span, button, a' ).filter( ( el ) => !el.closest( USER_TEXT ) && LABELS.tileWishlist.test( VisibleTextOf( el ) ) );
		return Innermost( matching )[ 0 ];
	} );

	// 3. Any other game under the mouse: Store opens its page. A capsule's "..." menu or a sale tile's own wishlist
	// button handles Wishlist (and Ignore, for capsules).
	const OtherGameLink = ( hovered ) =>
	{
		const link = hovered?.closest( 'a[href]' );
		const appid = AppIdOf( link );

		if( !appid )
		{
			return null;
		}

		const menuButton = link.closest( '.Focusable' ) ? CapsuleMenuButton( link ) : null;

		// The event goes to the "..." button, the flash stays on the game you're looking at
		if( menuButton )
		{
			/** @type {HoverTarget} */
			const capsule = {
				appid,
				game: link,
				layout: 'capsule',
				actions: {
					store: { how: 'open', href: link.href, flash: link },
					wishlist: { how: 'capsule', element: menuButton, flash: link },
					ignore: { how: 'capsule', element: menuButton, flash: link },
				},
			};

			return capsule;
		}

		const tileButton = TileWishlistButton( link ) ?? undefined;
		return PressButtons( 'page-click', { store: link, wishlist: tileButton }, { appid, game: link, layout: tileButton ? 'tile' : 'link' } );
	};

	// 4. Wishlist, Follow and Ignore on a Steam game page (store.steampowered.com/app/...), in the box under the
	// game's header. Only shown when signed in to Steam. There's no Store button: you're already on the store.
	const GamePage = () =>
	{
		const container = document.querySelector( '.queue_actions_ctn' );

		if( !container )
		{
			return null;
		}

		// Found by Steam's own ids and classes, which are the same in every language. The labels, in English or Polish,
		// are only a fallback, in case Steam renames those.
		const candidates = Shown( container, STEAM_CLICKABLE );
		const ShownIn = ( areas ) => Innermost( [ ...document.querySelectorAll( areas ) ].flatMap( ( area ) => Shown( area, STEAM_CLICKABLE ) ) )[ 0 ];
		const ByLabel = ( action ) => Innermost( candidates.filter( ( el ) => LABELS.loose[ action ].test( LabelOf( el ) ) ) )[ 0 ];
		const [ wishlist, follow, ignore ] = [ 'wishlist', 'follow', 'ignore' ].map( ( action ) => ShownIn( GAME_PAGE_AREAS[ action ] ) ?? ByLabel( action ) );

		// "Played on Another Platform" sits in the menu next to Ignore, which is usually closed.
		// It's pressed while hidden, so it only counts when the Ignore button is there too.
		const ignoreElsewhere = ignore ? document.getElementById( 'queue_ignore_menu_option_owned_elsewhere' ) ??
			[ ...document.querySelectorAll( '[role="menuitem"]' ) ].find( ( el ) => LABELS.playedElsewhere.test( LabelOf( el ) ) ) : undefined;

		// No appid: the whole page is the game, and the page's own buttons are never skipped for being about it. The
		// title is what flashes when a key has no button here.
		return PressButtons( 'page-click', { wishlist, follow, ignore, ignoreElsewhere }, { game: GameTitle(), layout: 'game-page' } );
	};

	// The game's name at the top of its page, which flashes when a key has no button on the page
	const GameTitle = () => document.querySelector( '#appHubAppName, .apphub_AppName' ) ?? undefined;

	const STEAM_LAYOUTS = [ OlderStoreSection, BoxWithButtons, OtherGameLink, GamePage ];

	const Find = ( site ) =>
	{
		if( site === 'steam' )
		{
			const hovered = [ ...document.querySelectorAll( ':hover' ) ].pop();
			const pageAppId = PageAppId();

			for( const Layout of STEAM_LAYOUTS )
			{
				const target = Layout( hovered );

				// The page's own game, shown again in a list or box on its page: the page's buttons handle it
				if( !target || ( pageAppId && target.appid === pageAppId ) )
				{
					continue;
				}

				return { actions: target.actions, game: target.game, layout: target.layout };
			}

			// A game page where none of its buttons can be found: signed out, or Steam changed the page. It's still a
			// target, with nothing to press, so the key can say that instead of "nothing under the mouse".
			return pageAppId ? { actions: {}, game: GameTitle(), layout: 'game-page' } : null;
		}

		const target = SteamDbPopup();
		return target && { actions: target.actions, game: target.game, layout: target.layout };
	};

	// WORDS too, so the tests can check steam-page-click.js's menu patterns against them
	return Object.assign( Find, { WORDS } );
} )();
