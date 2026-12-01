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

	test( 'signed out there\'s nothing to do, so there\'s no target', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage( { signedIn: false } ) } );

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
	} );

	test( 'signed out, the tile has no wishlist button, so only Store works', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: SALE, html: SteamSalePage( { signedIn: false } ) } );
		await page.hover( '.tile[data-app="1111"] img' );

		expect( Object.keys( await Target( page ) ) ).toEqual( [ 'store' ] );
	} );
} );

// The element flashed amber when a key has no button on this game. Named by each layout, never guessed.
test( 'each layout says which element is the game, and a game page says none', async( { page } ) =>
{
	const Game = () => page.evaluate( ( site ) =>
	{
		const game = FindHoverTarget( site )?.game;
		return game === undefined ? 'none' : game.dataset.dsAppid ? `game ${game.dataset.dsAppid}` : game.textContent.trim() || game.getAttribute( 'href' );
	}, SiteOf( page ) );

	await OpenWithContentScript( page, { url: STEAMDB, html: SteamDbPage() } );
	expect( await Game() ).toBe( 'Store' );

	await OpenWithContentScript( page, { url: STORE_FRONT, html: SteamListPage() } );
	await page.hover( '[data-ds-appid="222"]' );
	expect( await Game() ).toBe( 'game 222' );

	await OpenWithContentScript( page, { url: STORE_FRONT, html: SteamFrontPage() } );
	await page.hover( 'a[href*="/app/444/"]' );
	expect( await Game() ).toBe( 'https://store.steampowered.com/app/444/Doom/' );
	// An older box: its link to the game
	await page.hover( '.older-title' );
	expect( await Game() ).toBe( 'Visit Product Page' );

	await OpenWithContentScript( page, { url: SALE, html: SteamSalePage() } );
	await page.hover( '.tile[data-app="2222"] img' );
	expect( await Game() ).toBe( 'https://store.steampowered.com/app/2222/Lysfanga?snr=1_2300_4' );

	// The whole page is the game, so Q there flashes nothing
	await OpenWithContentScript( page, { url: GAME_PAGE, html: SteamStorePage() } );
	expect( await Game() ).toBe( 'none' );
} );
