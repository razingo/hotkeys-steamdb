// @ts-check
'use strict';

// FindHoverTarget from hover-target.js, called directly on the same mock pages the page tests use (steamdb.spec.js,
// steam-*.spec.js).
// On SteamDB buttons are clicked right there (click); on Steam through the page's own context (page-click).
// No keys and no cooldown: each test just asks "what's under the mouse, and how would each shortcut work here?"

const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript } = require( './helpers' );
const { SteamDbPage } = require( './pages/steamdb' );
const { SteamStorePage } = require( './pages/steam-game' );
const { SteamListPage } = require( './pages/steam-list' );
const { SteamFrontPage } = require( './pages/steam-front' );
const { SteamSalePage } = require( './pages/steam-sale' );

/** Which site the page is on, as FindHoverTarget wants to be told */
const SiteOf = ( page ) => new URL( page.url() ).hostname === 'steamdb.info' ? 'steamdb' : 'steam';

const STEAMDB = 'https://steamdb.info/charts/';
const STORE_FRONT = 'https://store.steampowered.com/';
const GAME_PAGE = 'https://store.steampowered.com/app/730/CounterStrike_2/';
const SALE = 'https://store.steampowered.com/specials?snr=1_4_4_';

/**
 * The hover target in a form that's easy to compare: for each action, how it's done, the link it opens,
 * and the element it uses and flashes, named by their text, Steam app ID or link
 */
const Target = ( page ) => page.evaluate( ( site ) =>
{
	const target = FindHoverTarget( site );

	if( !target )
	{
		return null;
	}

	// A button with only a symbol, like a capsule's "...", is named by its tag and class
	const Name = ( el ) =>
	{
		const text = el.textContent.trim();

		if( el.dataset.dsAppid )
		{
			return `game ${el.dataset.dsAppid}`;
		}

		if( text && !/\w/.test( text ) )
		{
			return `${el.localName}.${el.className}`;
		}

		return text || el.getAttribute( 'href' );
	};

	return Object.fromEntries( Object.entries( target.actions ).map( ( [ action, todo ] ) => [ action, {
		how: todo.how,
		...( todo.how === 'open' ? { href: todo.href } : { element: Name( todo.element ) } ),
		flash: Name( todo.flash ),
	} ] ) );
}, SiteOf( page ) );

/**
 * The element each layout names as the game, which flashes amber when a key has no button on it. Named by each
 * layout, never guessed: 'none' on a game page, where the whole page is the game, so Q there flashes nothing.
 */
const Game = ( page ) => page.evaluate( ( site ) =>
{
	const game = FindHoverTarget( site )?.game;
	return game === undefined ? 'none' : game.dataset.dsAppid ? `game ${game.dataset.dsAppid}` : game.textContent.trim() || game.getAttribute( 'href' );
}, SiteOf( page ) );

/** Which layout found the target, named for the bug report details */
const Layout = ( page ) => page.evaluate( ( site ) => FindHoverTarget( site )?.layout, SiteOf( page ) );

test.describe( 'SteamDB popup', () =>
{
	test( 'with the SteamDB extension: Store opens the game, the others click their buttons', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STEAMDB, html: SteamDbPage() } );

		expect( await Target( page ) ).toEqual( {
			store: { how: 'open', href: 'https://store.steampowered.com/app/730/', flash: 'Store' },
			wishlist: { how: 'click', element: 'Wishlist', flash: 'Wishlist' },
			follow: { how: 'click', element: 'Follow', flash: 'Follow' },
			ignore: { how: 'click', element: 'Ignore', flash: 'Ignore' },
		} );
		expect( await Game( page ), 'the game' ).toBe( 'Store' );
	} );

	// SteamDB in another language: the link still goes to the game's page on the store, and the popup still has all three buttons
	test( 'a translated popup is found from its link to the store, not its English "Store" label', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STEAMDB, html: SteamDbPage( { hint: false } ) } );
		await page.evaluate( () => { document.querySelector( '.hover-buttons a' ).textContent = 'Sklep'; } );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store', 'wishlist', 'follow', 'ignore' ] );
		expect( ( await Target( page ) ).store.href ).toBe( 'https://store.steampowered.com/app/730/' );
	} );

	test( 'without it, only Store works', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STEAMDB, html: SteamDbPage( { popup: 'store-only' } ) } );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store' ] );
	} );

	test( 'no popup, or a hidden one, means no target, even with a Store link in the navigation', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STEAMDB, html: SteamDbPage( { popup: 'none' } ) } );
		expect( await Target( page ) ).toBeNull();

		await OpenWithContentScript( page, { url: STEAMDB, html: SteamDbPage( { hidden: true } ) } );
		expect( await Target( page ) ).toBeNull();
	} );
} );

test.describe( 'Steam game page', () =>
{
	test( 'its own buttons are clicked, and "Played elsewhere" flashes the Ignore button', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage() } );

		expect( await Target( page ) ).toEqual( {
			wishlist: { how: 'page-click', element: 'Add to your wishlist', flash: 'Add to your wishlist' },
			follow: { how: 'page-click', element: 'Follow', flash: 'Follow' },
			ignore: { how: 'page-click', element: 'Ignore', flash: 'Ignore' },
			ignoreElsewhere: { how: 'page-click', element: expect.stringMatching( /^Played on Another Platform/ ), flash: 'Ignore' },
		} );
		expect( await Game( page ), 'the game is the page\'s title, so a key with no button here has something to flash' ).toBe( 'Counter-Strike 2' );
	} );

	test( 'once done, the buttons that undo it are the ones used', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage( { wishlisted: true, following: true, ignored: true } ) } );

		expect( await Target( page ) ).toMatchObject( {
			wishlist: { element: 'On Wishlist' },
			follow: { element: 'Following' },
			ignore: { element: 'Ignored' },
		} );
	} );

	// A list row for the page's own game (say in "More like this") is left to the page's buttons, which also have
	// Follow and "Played elsewhere". Not yet checked against a saved real game page.
	test( 'the page\'s own game in a list on its page uses the page\'s buttons, other games their own row', async( { page } ) =>
	{
		const rows = [ 730, 999 ].map( ( appid ) => `<div class="tab_item" data-ds-appid="${appid}" style="height: 40px"><a href="https://store.steampowered.com/app/${appid}/Game/">Game ${appid}</a><div class="ds_options"><div></div></div></div>` ).join( '' );
		await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage().replace( '</script>', `</script>${rows}` ) } );

		await page.hover( '[data-ds-appid="730"]' );
		expect( await Target( page ) ).toMatchObject( {
			wishlist: { how: 'page-click', element: 'Add to your wishlist' },
			follow: { how: 'page-click', element: 'Follow' },
			ignoreElsewhere: { how: 'page-click' },
		} );

		await page.hover( '[data-ds-appid="999"]' );
		expect( await Target( page ) ).toMatchObject( {
			wishlist: { how: 'toggle', element: 'game 999' },
			store: { how: 'open', href: 'https://store.steampowered.com/app/999/Game/' },
		} );
	} );

	// The page is still a game page, with nothing on it to press: that's a target with no actions, so the key can say so
	// (no-game-buttons) and flash the title, instead of "nothing under the mouse"
	test( 'signed out there\'s nothing to press, but it is still a game page: no actions, the title to flash', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage( { signedIn: false } ) } );

		expect( await Target( page ) ).toEqual( {} );
		expect( await Layout( page ) ).toBe( 'game-page' );
		expect( await Game( page ) ).toBe( 'Counter-Strike 2' );
	} );

	test( 'Steam renaming its button box leaves a game page with nothing to press, and the title still flashes', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage().replaceAll( 'queue_actions_ctn', 'renamed_ctn' ) } );

		expect( await Target( page ) ).toEqual( {} );
		expect( await Game( page ) ).toBe( 'Counter-Strike 2' );
	} );

	test( 'a page that is not a game page has no target for that', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: SteamStorePage( { signedIn: false } ) } );

		expect( await Target( page ) ).toBeNull();
	} );
} );

test.describe( 'Steam store list', () =>
{
	test( 'a hovered row: Store opens it, Wishlist and Ignore toggle with Steam\'s own functions, no Follow', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: SteamListPage() } );
		await page.hover( '[data-ds-appid="222"]' );

		const target = await Target( page );

		expect( target ).toMatchObject( {
			wishlist: { how: 'toggle', element: 'game 222', flash: 'game 222' },
			ignore: { how: 'toggle', element: 'game 222', flash: 'game 222' },
			store: { how: 'open', href: expect.stringMatching( /\/app\/222\// ) },
		} );
		expect( target ).not.toHaveProperty( 'follow' );
		expect( await Game( page ), 'the game' ).toBe( 'game 222' );
	} );

	test( 'signed out, a hovered row isn\'t a target', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: SteamListPage( { signedIn: false } ) } );
		await page.hover( '[data-ds-appid="111"]' );

		expect( await Target( page ) ).not.toHaveProperty( 'wishlist.how', 'toggle' );
	} );
} );

test.describe( 'Steam front page', () =>
{
	test.beforeEach( ( { page } ) => OpenWithContentScript( page, { url: STORE_FRONT, html: SteamFrontPage() } ) );

	test( 'the recommendation box\'s game toggles with Steam\'s own functions, from its picture or its buttons', async( { page } ) =>
	{
		for( const hovered of [ '.box-screenshot', '.home_content .actions', '.home_content .title' ] )
		{
			await page.hover( hovered );

			expect( await Target( page ), hovered ).toMatchObject( {
				store: { how: 'open', href: expect.stringMatching( /\/app\/333\// ) },
				wishlist: { how: 'toggle', element: 'game 333' },
				ignore: { how: 'toggle', element: 'game 333' },
			} );
		}
	} );

	test( 'hovering "Since you wish for ..." is about the other game, so the box isn\'t the target', async( { page } ) =>
	{
		await page.hover( '#since' );

		const target = await Target( page );

		expect( target ).not.toHaveProperty( 'wishlist' );
		expect( target ).toMatchObject( { store: { how: 'open', href: expect.stringMatching( /\/app\/777\// ) } } );
	} );

	test( 'an older box without Steam\'s functions clicks its own buttons', async( { page } ) =>
	{
		await page.hover( '.older-title' );

		expect( await Target( page ) ).toEqual( {
			store: { how: 'open', href: 'https://store.steampowered.com/app/666/Older/', flash: 'Visit Product Page' },
			wishlist: { how: 'page-click', element: 'Add to your wishlist', flash: 'Add to your wishlist' },
			ignore: { how: 'page-click', element: 'Ignore', flash: 'Ignore' },
		} );
		expect( await Game( page ), 'the game is its link' ).toBe( 'Visit Product Page' );
	} );

	test( 'a capsule uses its ... menu for Wishlist and Ignore, and flashes the game', async( { page } ) =>
	{
		await page.hover( 'a[href*="/app/444/"]' );

		const link = 'https://store.steampowered.com/app/444/Doom/';

		expect( await Target( page ) ).toEqual( {
			store: { how: 'open', href: link, flash: link },
			wishlist: { how: 'capsule', element: 'button.menu-button', flash: link },
			ignore: { how: 'capsule', element: 'button.menu-button', flash: link },
		} );
		expect( await Game( page ), 'the game' ).toBe( link );
	} );

	test( 'a plain game link only opens', async( { page } ) =>
	{
		await page.hover( '#plain-game' );

		expect( await Target( page ) ).toEqual( {
			store: { how: 'open', href: 'https://store.steampowered.com/app/888/Plain/', flash: 'A plain link to a game' },
		} );
	} );

	test( 'the header\'s "Wishlist (2)" link is never a target', async( { page } ) =>
	{
		await page.hover( '#header-wishlist' );

		expect( await Target( page ) ).toBeNull();
	} );
} );

test.describe( 'Steam sale page', () =>
{
	test( 'a hovered tile: Store opens it, Wishlist clicks the tile\'s own button, no Ignore', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: SALE, html: SteamSalePage() } );
		await page.hover( '.tile[data-app="2222"] img' );

		const link = 'https://store.steampowered.com/app/2222/Lysfanga?snr=1_2300_4';

		expect( await Target( page ) ).toEqual( {
			store: { how: 'open', href: link, flash: link },
			wishlist: { how: 'page-click', element: 'Add to wishlist', flash: 'Add to wishlist' },
		} );
		expect( await Game( page ), 'the game' ).toBe( link );
	} );

	test( 'signed out, the tile has no wishlist button, so only Store works', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: SALE, html: SteamSalePage( { signedIn: false } ) } );
		await page.hover( '.tile[data-app="1111"] img' );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store' ] );
	} );
} );

// Each finder stops looking when it has walked out of the game under the mouse, so a key never presses another game's
// button. Small pages with exactly the one thing that guard is for: each should find nothing, or only what is right.
test.describe( 'the finders stop before they press the wrong game\'s button', () =>
{
	const Page = ( body ) => `<!doctype html><title>Steam</title><body><div style="padding: 20px">${body}</div></body>`;
	const GameLink = ( appid, text = `Game ${appid}`, attributes = '' ) => `<a href="https://store.steampowered.com/app/${appid}/G/" ${attributes} style="display: inline-block; height: 30px" onclick="return false">${text}</a>`;
	const WishlistButton = '<a class="btn_small" href="javascript:void( 0 )"><span>Add to your wishlist</span></a>';

	test( 'SteamDB: with two popups the newest one is the target', async( { page } ) =>
	{
		const second = '<div class="hover"><div class="hover-buttons"><a href="https://store.steampowered.com/app/999/">Store</a><button>Wishlist</button><button>Follow</button><button>Ignore</button></div><div class="hover-screenshot"><div>Click to view screenshots ↑</div></div></div>';
		await OpenWithContentScript( page, { url: STEAMDB, html: SteamDbPage().replace( '<script>', `${second}<script>` ) } );

		expect( await Target( page ) ).toMatchObject( { store: { href: 'https://store.steampowered.com/app/999/' } } );
	} );

	test( 'a row that links to many games is never one game\'s box', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( `<div id="row" style="height: 80px"><span id="gap">Games like these:</span> ${GameLink( 1 )} ${GameLink( 2 )} ${GameLink( 3 )} ${WishlistButton}</div>` ) } );
		await page.hover( '#gap' );

		expect( await Target( page ) ).toBeNull();
	} );

	test( 'a second Wishlist button means the walk has left the box', async( { page } ) =>
	{
		const box = ( appid ) => `<div class="box" style="margin: 10px; height: 60px">${GameLink( appid, 'Visit Product Page' )} ${WishlistButton}</div>`;
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( `<div id="row" style="height: 160px"><span id="gap">Two boxes</span>${box( 1 )}${box( 2 )}</div>` ) } );
		await page.hover( '#gap' );

		expect( await Target( page ) ).toBeNull();
	} );

	test( 'hovering a game page\'s own buttons uses all of them, not a lone Wishlist button', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage() } );
		await page.hover( '#add_to_wishlist_area a' );

		expect( await Target( page ) ).toMatchObject( { wishlist: { how: 'page-click' }, follow: { how: 'page-click' }, ignore: { how: 'page-click' }, ignoreElsewhere: { how: 'page-click' } } );
	} );

	test( 'a capsule whose container has more than one button has no menu to press', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( `<div class="Focusable" style="height: 80px">${GameLink( 5, 'Capsule', 'class="Focusable" id="capsule"' )}<button>⋯</button><button>Other</button></div>` ) } );
		await page.hover( '#capsule' );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store' ] );
	} );

	test( 'a capsule takes the button marked as opening a menu, not a carousel arrow beside it', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( `<div class="Focusable" style="height: 80px">${GameLink( 5, 'Capsule', 'class="Focusable" id="capsule"' )}<button class="arrow">Next</button><button class="menu" aria-expanded="false" aria-label="Wishlist and ignore options">...</button></div>` ) } );
		await page.hover( '#capsule' );

		expect( await Target( page ) ).toMatchObject( { wishlist: { how: 'capsule', element: 'button.menu' }, ignore: { how: 'capsule', element: 'button.menu' } } );
	} );

	test( 'a button with only an icon is found by its label, though its markup has spaces and line breaks in it', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( `<div class="box" style="margin: 10px; height: 60px">${GameLink( 3, 'Visit Product Page' )} <div role="button" aria-label="Add to your wishlist">\n  <svg width="10" height="10"></svg>\n</div></div>` ) } );
		await page.hover( 'a[href*="/app/3/"]' );

		expect( await Target( page ) ).toMatchObject( { wishlist: { how: 'page-click' } } );
	} );
	test( 'a sale tile never borrows the wishlist button of a tile next to it', async( { page } ) =>
	{
		const tile = ( appid, button ) => `<div class="tile" style="display: inline-block; width: 200px; height: 80px">${GameLink( appid, `Tile ${appid}`, `id="tile-${appid}"` )}${button}</div>`;
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( `<div class="row">${tile( 1, '' )}${tile( 2, '<div class="WishlistButton" role="button">Add to wishlist</div>' )}</div>` ) } );
		await page.hover( '#tile-1' );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store' ] );
	} );

	test( 'a sale tile\'s wishlist button is also found by its English text, when Steam drops the class', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( `<div class="tile" style="width: 200px; height: 80px">${GameLink( 7, 'Tile', 'id="tile"' )}<div role="button">Add to wishlist</div></div>` ) } );
		await page.hover( '#tile' );

		expect( await Target( page ) ).toMatchObject( { store: { how: 'open' }, wishlist: { how: 'page-click', element: 'Add to wishlist' } } );
	} );

	test( 'a sale tile never takes "Add to wishlist" from a review or a game\'s description as its button', async( { page } ) =>
	{
		const written = '<div class="review_box"><div class="WishlistButton" role="button">Add to wishlist</div><span>Add to wishlist</span></div>';
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( `<div class="tile" style="width: 200px; height: 80px">${GameLink( 7, 'Tile', 'id="tile"' )}${written}</div>` ) } );
		await page.hover( '#tile' );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store' ] );
	} );

	test( 'a game page without Steam\'s ids still finds its buttons by their English labels', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: GAME_PAGE, html: Page( '<div class="queue_actions_ctn"><a class="btn_medium" href="javascript:void( 0 )">Add to your wishlist</a><div class="btn_medium">Follow</div><div class="btn_medium">Ignore</div></div>' ) } );

		expect( await Target( page ) ).toMatchObject( { wishlist: { element: 'Add to your wishlist' }, follow: { element: 'Follow' }, ignore: { element: 'Ignore' } } );
	} );

	test( 'a link inside a game\'s own description is never a button, even with a button\'s words', async( { page } ) =>
	{
		const description = '<div id="game_area_description"><p>Please <a id="ugc" href="https://example.com/x" style="display: inline-block; height: 30px" onclick="return false">Add to wishlist</a> now</p></div>';
		await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage().replace( '<script>', `${description}<script>` ) } );
		await page.hover( '#ugc' );

		// The page's own buttons are the target, not the look-alike
		expect( await Target( page ) ).toMatchObject( { wishlist: { element: 'Add to your wishlist' } } );
	} );
} );
// Which finder found it goes into the key log, so a bug report says where on the page it happened
test.describe( 'layout names', () =>
{
	const Hover = async( page, url, html, selector ) =>
	{
		await OpenWithContentScript( page, { url, html } );

		if( selector )
		{
			await page.hover( selector );
		}

		return Layout( page );
	};

	test( 'each finder names itself', async( { page } ) =>
	{
		expect( await Hover( page, STEAMDB, SteamDbPage() ) ).toBe( 'popup' );
		expect( await Hover( page, GAME_PAGE, SteamStorePage() ) ).toBe( 'game-page' );
		expect( await Hover( page, STORE_FRONT, SteamListPage(), '[data-ds-appid="111"]' ) ).toBe( 'list-row' );
		expect( await Hover( page, STORE_FRONT, SteamFrontPage(), '.box-screenshot' ) ).toBe( 'box' );
		expect( await Hover( page, STORE_FRONT, SteamFrontPage(), '.older_box .btn_small' ) ).toBe( 'box' );
		expect( await Hover( page, STORE_FRONT, SteamFrontPage(), 'a[href*="/app/444/"]' ) ).toBe( 'capsule' );
		expect( await Hover( page, STORE_FRONT, SteamFrontPage(), '#plain-game' ) ).toBe( 'link' );

		// A sale tile whose button says the English words is a box with its own buttons. In another language it is found by Steam's class.
		expect( await Hover( page, SALE, SteamSalePage(), '.tile a' ) ).toBe( 'box' );
		await page.evaluate( () => document.querySelectorAll( '.WishlistButtonText' ).forEach( ( el ) => el.textContent = '★' ) );
		expect( await Layout( page ) ).toBe( 'tile' );
	} );
} );

// A capsule's "..." button has to be marked as opening something. A lone unmarked button used to be taken for it, which
// could press a carousel arrow or a Follow button instead.
test.describe( 'a capsule\'s menu button', () =>
{
	const Page = ( body ) => `<!doctype html><title>Steam</title><body><div style="padding: 20px">${body}</div></body>`;
	const GameLink = ( appid, attributes = '' ) => `<a href="https://store.steampowered.com/app/${appid}/G/" ${attributes} style="display: inline-block; height: 30px" onclick="return false">Game ${appid}</a>`;
	const Capsule = ( inside ) => `<div class="Focusable" style="height: 80px">${GameLink( 5, 'class="Focusable" id="capsule"' )}${inside}</div>`;

	test( 'a lone button with no mark is not taken for the menu', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( Capsule( '<button class="arrow">Next</button>' ) ) } );
		await page.hover( '#capsule' );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store' ] );
		expect( await Layout( page ) ).toBe( 'link' );
	} );

	test( 'a button marked aria-haspopup is the menu too', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( Capsule( '<button class="menu" aria-haspopup="menu">...</button>' ) ) } );
		await page.hover( '#capsule' );

		expect( await Target( page ) ).toMatchObject( { wishlist: { how: 'capsule', element: 'button.menu' } } );
	} );

	test( 'a container that holds a second game is not one capsule, so its button is nobody\'s menu', async( { page } ) =>
	{
		const row = `<div class="Focusable" style="height: 80px">${GameLink( 5, 'class="Focusable" id="capsule"' )}${GameLink( 6 )}<button class="menu" aria-expanded="false">...</button></div>`;
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( row ) } );
		await page.hover( '#capsule' );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store' ] );
	} );

	test( 'a sale tile\'s Wishlist button is never the menu, even when it is a marked button', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: STORE_FRONT, html: Page( Capsule( '<button class="WishlistButton" aria-expanded="false">Add to wishlist</button>' ) ) } );
		await page.hover( '#capsule' );

		expect( ( await Target( page ) ).wishlist ).toMatchObject( { how: 'page-click' } );
		expect( ( await Target( page ) ).wishlist.element ).not.toBe( 'button.menu' );
	} );
} );
