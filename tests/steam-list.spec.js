// @ts-check
'use strict';

const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript, FLASH, FLASH_MS } = require( './helpers' );
const { SteamListPage } = require( './pages/steam-list' );

const URL = 'https://store.steampowered.com/';

const Clicks = ( page ) => page.evaluate( () => window.clicks );
const KeysSeenByPage = ( page ) => page.evaluate( () => window.keysSeenByPage );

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

test( 'signed out: W is left alone', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamListPage( { signedIn: false } ) } );
	await page.hover( '[data-ds-appid="111"]' );
	await page.keyboard.press( 'KeyW' );

	expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyW' ] );
} );
