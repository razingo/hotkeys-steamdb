// @ts-check
'use strict';

const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript, FLASH, FLASH_MS, Clicks, KeysSeenByPage, KeyResults, ANSWER_MS, PAST_COOLDOWN_MS } = require( './helpers' );
const { SteamListPage } = require( './pages/steam-list' );

const URL = 'https://store.steampowered.com/';

test( 'W adds a hovered game to the wishlist', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage() } );
	await page.hover( '[data-ds-appid="111"]' );
	await page.keyboard.press( 'KeyW' );

	await expect.poll( async() => ( await Clicks( page ) ).wishlist ).toEqual( [ '111' ] );
	expect( await Clicks( page ) ).toMatchObject( { ignore: [], opened: 0 } );
	expect( await KeysSeenByPage( page ) ).toEqual( [] );
} );

test( 'R ignores the game under the mouse', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage() } );
	await page.hover( '[data-ds-appid="222"]' );
	await page.keyboard.press( 'KeyR' );

	await expect.poll( async() => ( await Clicks( page ) ).ignore ).toEqual( [ '222' ] );
} );

test( 'W on a game that\'s already wishlisted removes it', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage( { wishlisted: true } ) } );
	await page.hover( '[data-ds-appid="111"]' );
	await page.keyboard.press( 'KeyW' );

	await expect.poll( async() => ( await Clicks( page ) ).wishlist ).toEqual( [ 'remove:111' ] );
} );

test( 'without Steam\'s own wishlist functions, W falls back to the row\'s options menu', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage( { dynamicStore: false, wishlisted: true } ) } );
	await page.hover( '[data-ds-appid="111"]' );
	await page.keyboard.press( 'KeyW' );

	// The menu offers "Remove from your wishlist" for a wishlisted game; the mock records the chosen option
	await expect.poll( async() => ( await Clicks( page ) ).wishlist ).toEqual( [ '111' ] );
} );

test( 'Q on a hovered game opens its store page in a background tab', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage() } );
	await page.hover( '[data-ds-appid="111"]' );
	await page.keyboard.press( 'KeyQ' );

	expect( await page.evaluate( () => window.__sentMessages ) ).toEqual( [
		{ type: 'open-store', url: 'https://store.steampowered.com/app/111/Fleshborn/', background: true },
	] );
	expect( ( await Clicks( page ) ).opened ).toBe( 0 );
} );

test( 'E and T are left alone: list menus don\'t have them', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage() } );
	await page.hover( '[data-ds-appid="111"]' );
	await page.keyboard.press( 'KeyE' );
	await page.keyboard.press( 'KeyT' );

	expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyE', 'KeyT' ] );
} );

test( 'keys are left alone when the mouse isn\'t over a game', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage() } );
	await page.hover( 'header' );
	await page.keyboard.press( 'KeyW' );
	await page.keyboard.press( 'KeyQ' );

	expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyW', 'KeyQ' ] );
	expect( await page.evaluate( () => window.__sentMessages ) ).toEqual( [] );
} );

test( 'when the page has no way to do it (no Steam functions, no menu), the row flashes amber, and the highlight does not get stuck', async( { page } ) =>
{
	// No Steam wishlist functions and no options menu: steam-page-click.js says so, content.js flashes amber
	const html = SteamListPage( { dynamicStore: false } ).replaceAll( '<div class="ds_options"><div></div></div>', '' );
	await OpenWithContentScript( page, { url: URL, html } );
	const row = page.locator( '[data-ds-appid="111"]' );

	await row.hover();
	await page.keyboard.press( 'KeyW' );

	await expect( row ).toHaveCSS( 'outline-color', FLASH.nothingDone );
	await page.clock.runFor( FLASH_MS );
	await expect( row ).toHaveCSS( 'outline-style', 'none' );
	expect( ( await Clicks( page ) ).wishlist ).toEqual( [] );
} );

test( 'when the options menu never shows the choice, the row flashes amber', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage( { dynamicStore: false } ) } );

	// The menu opens, but its options never become visible
	await page.addStyleTag( { content: '.ds_options_tooltip { display: none !important; }' } );
	const row = page.locator( '[data-ds-appid="111"]' );

	await row.hover();
	await page.keyboard.press( 'KeyW' );

	// The page waits up to PageBridge.PAGE_WAIT_MS (0.8 s) for the option first
	await expect( row ).toHaveCSS( 'outline-color', FLASH.nothingDone, { timeout: 2000 } );
	expect( ( await Clicks( page ) ).wishlist ).toEqual( [] );
} );


// Steam's own functions answer when Steam's server does. Blue means it did, amber that it didn't or never said.
test.describe( 'waiting for Steam\'s answer', () =>
{
	const Open = ( page, options ) => OpenWithContentScript( page, { url: URL, html: SteamListPage( options ) } );

	test( 'W flashes blue only once Steam has answered, and the record says waiting until then', async( { page } ) =>
	{
		// Paused, so the mock server's 300 ms can be stepped over by hand
		await Open( page );
		const row = page.locator( '[data-ds-appid="111"]' );
		await row.hover();
		await page.keyboard.press( 'KeyW' );

		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist waiting' ] );
		await expect( row ).toHaveCSS( 'outline-style', 'none' );

		await page.clock.runFor( 300 );
		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist done' ] );
		await expect( row ).toHaveCSS( 'outline-color', FLASH.done );
	} );

	test( 'Steam saying the request failed flashes amber and records steam-failed, not "the button wasn\'t there"', async( { page } ) =>
	{
		await Open( page, { store: 'fail' } );
		const row = page.locator( '[data-ds-appid="222"]' );
		await row.hover();
		await page.keyboard.press( 'KeyR' );
		await page.clock.runFor( 300 );

		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'ignore steam-failed' ] );
		await expect( row ).toHaveCSS( 'outline-color', FLASH.nothingDone );
		await expect( row ).not.toHaveClass( /ds_ignored/ );
	} );

	test( 'Steam never answering is amber and no-answer after 5 seconds, not after 1', async( { page } ) =>
	{
		await Open( page, { store: 'never' } );
		const row = page.locator( '[data-ds-appid="111"]' );
		await row.hover();
		await page.keyboard.press( 'KeyW' );

		await page.clock.runFor( ANSWER_MS * 4 );
		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist waiting' ] );

		await page.clock.runFor( ANSWER_MS );
		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist no-answer' ] );
		await expect( row ).toHaveCSS( 'outline-color', FLASH.nothingDone );
	} );

	test( 'while Steam hasn\'t answered, a second press is ignored as Steam still busy, not sent as a second request', async( { page } ) =>
	{
		await Open( page, { store: 'never' } );
		await page.locator( '[data-ds-appid="111"]' ).hover();
		await page.keyboard.press( 'KeyW' );
		await page.clock.runFor( PAST_COOLDOWN_MS );
		await page.keyboard.press( 'KeyR' );

		expect( await Clicks( page ) ).toMatchObject( { wishlist: [ '111' ], ignore: [] } );
		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist waiting', 'ignore steam-busy' ] );
	} );

	test( 'a page whose Steam functions can\'t say whether a game is wishlisted or ignored uses the options menu instead', async( { page } ) =>
	{
		await Open( page );
		await page.evaluate( () => { delete window.GDynamicStore.BIsAppOnWishlist; delete window.GDynamicStore.BIsAppIgnored; } );
		await page.locator( '[data-ds-appid="111"]' ).hover();
		await page.keyboard.press( 'KeyR' );

		await expect.poll( async() => ( await Clicks( page ) ).ignore ).toEqual( [ '111' ] );
	} );

	test( 'Steam\'s functions throwing is an answer too, and the badges failing to redraw does not spoil a success', async( { page } ) =>
	{
		await Open( page );
		await page.evaluate( () => { window.GDynamicStore.DecorateDynamicItems = () => { throw new Error( 'Steam changed' ); }; } );
		await page.locator( '[data-ds-appid="111"]' ).hover();
		await page.keyboard.press( 'KeyW' );
		await page.clock.runFor( 300 );

		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist done' ] );
	} );
} );
