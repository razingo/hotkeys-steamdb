// @ts-check
'use strict';

// Opening a store page with Q, all the way through the real background.js (loaded into the test page by
// OpenWithContentScript, with a pretend tabs.create). Uses SteamDB's popup, but it's the same on the Steam store.

const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript, SettingsWith, KeyResults, FLASH } = require( './helpers' );
const { SteamDbPage } = require( './pages/steamdb' );

const URL = 'https://steamdb.info/charts/';
const GAME = 'https://store.steampowered.com/app/730/';

const CreatedTabs = ( page ) => page.evaluate( () => window.__createdTabs );
const StoreButton = ( page ) => page.locator( '.hover-buttons a', { hasText: 'Store' } );

/** Opens the page and keeps a note of anything the page itself tries to open */
const Open = async( page, options = {} ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamDbPage(), ...options } );
	await page.evaluate( () =>
	{
		window.__opened = [];
		window.open = ( url ) => window.__opened.push( url );
	} );
};

const OpenedByPage = ( page ) => page.evaluate( () => window.__opened );


test( 'Q opens the game next to this tab, in the background', async( { page } ) =>
{
	await Open( page );

	// Blue once background.js said the tab opened. The pretend clock stands still, so the flash stays on while checked.
	await page.clock.pauseAt( await page.evaluate( () => Date.now() + 200 ) );
	await page.keyboard.press( 'KeyQ' );

	await expect.poll( () => CreatedTabs( page ) ).toEqual( [ { url: GAME, active: false, index: 4, openerTabId: 7 } ] );
	await expect( StoreButton( page ) ).toHaveCSS( 'outline-color', FLASH.done );
	expect( await OpenedByPage( page ) ).toEqual( [] );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store done' ] );
} );

// The tab Q was pressed in just closed, or it's in a pop-up window: the store page still opens, in that same window
test( 'when the browser won\'t put the tab next to this one, it opens in the same window, and Q still flashes blue', async( { page } ) =>
{
	await Open( page );
	await page.evaluate( () => window.__refuseTabs = 'next-to' );
	await page.clock.pauseAt( await page.evaluate( () => Date.now() + 200 ) );
	await page.keyboard.press( 'KeyQ' );

	await expect.poll( () => CreatedTabs( page ) ).toEqual( [ { url: GAME, active: false, windowId: 2 } ] );
	await expect( StoreButton( page ) ).toHaveCSS( 'outline-color', FLASH.done );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store done' ] );
} );

test( 'when the browser won\'t open the tab at all, nothing opens and Q flashes amber', async( { page } ) =>
{
	await Open( page );
	await page.evaluate( () => window.__refuseTabs = 'all' );
	await page.clock.pauseAt( await page.evaluate( () => Date.now() + 200 ) );
	await page.keyboard.press( 'KeyQ' );

	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store extension-said-no' ] );
	await expect( StoreButton( page ) ).toHaveCSS( 'outline-color', FLASH.nothingDone );
	expect( await CreatedTabs( page ) ).toEqual( [] );
	expect( await OpenedByPage( page ) ).toEqual( [] );
} );

test( 'with "background tab" off, it switches to the new tab', async( { page } ) =>
{
	await Open( page, { storage: { sync: { settings: SettingsWith( { storeInBackground: false } ) } } } );
	await page.keyboard.press( 'KeyQ' );

	await expect.poll( () => CreatedTabs( page ) ).toEqual( [ expect.objectContaining( { url: GAME, active: true } ) ] );
} );

test( 'a link that isn\'t a Steam store page opens nothing at all, and flashes amber', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamDbPage().replace( GAME, 'https://example.com/app/730/' ) } );
	await page.evaluate( () =>
	{
		window.__opened = [];
		window.open = ( url ) => window.__opened.push( url );
	} );
	await page.keyboard.press( 'KeyQ' );

	await expect( StoreButton( page ) ).toHaveCSS( 'outline-color', FLASH.nothingDone );
	expect( await CreatedTabs( page ) ).toEqual( [] );
	expect( await OpenedByPage( page ) ).toEqual( [] );
	expect( await page.evaluate( () => window.__sentMessages ) ).toEqual( [] );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store not-a-store-link' ] );
} );

test( 'background.js refuses other sites too, whoever asks', async( { page } ) =>
{
	await Open( page );

	const answers = await page.evaluate( async() => [
		await browser.runtime.sendMessage( { type: 'open-store', url: 'https://example.com/', background: true } ),
		await browser.runtime.sendMessage( { type: 'open-store', url: 'http://store.steampowered.com/app/1/', background: true } ),
		await browser.runtime.sendMessage( { type: 'open-store', url: 'not a link', background: true } ),
	] );

	expect( answers ).toEqual( [ { success: false }, { success: false }, { success: false } ] );
	expect( await CreatedTabs( page ) ).toEqual( [] );
} );

test( 'in a tab left open while the extension updated, the page opens directly, in front', async( { page } ) =>
{
	await Open( page, { storage: { contextInvalidated: true } } );
	await page.keyboard.press( 'KeyQ' );

	expect( await OpenedByPage( page ) ).toEqual( [ GAME ] );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store opened-directly' ] );
} );

test( 'when background.js\'s answer gets lost, nothing else opens: the tab may already be there', async( { page } ) =>
{
	await Open( page, { storage: { replyLost: true } } );
	await page.keyboard.press( 'KeyQ' );

	await expect( StoreButton( page ) ).toHaveCSS( 'outline-color', FLASH.nothingDone );
	expect( await OpenedByPage( page ) ).toEqual( [] );

	// background.js did get the message and opened the tab; only its answer was lost
	expect( await CreatedTabs( page ) ).toHaveLength( 1 );

	// Sent, then no answer: one press, one record
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store no-answer' ] );
} );

// The browser doesn't add the extension to tabs that were already open, so the first Q there does nothing
test( 'installing opens the settings page with a welcome, and an update opens nothing', async( { page } ) =>
{
	await Open( page );

	await page.evaluate( () => window.__installedListeners.forEach( ( listener ) => listener( { reason: 'update', previousVersion: '1.0.0' } ) ) );
	expect( await CreatedTabs( page ) ).toEqual( [] );

	await page.evaluate( () => window.__installedListeners.forEach( ( listener ) => listener( { reason: 'install' } ) ) );
	await expect.poll( () => CreatedTabs( page ) ).toEqual( [ { url: 'https://extension.test/options.html?welcome' } ] );
} );

// Chrome only adds content scripts to pages loaded after installing, so the first Q in the tab you came from did nothing
test( 'installing in Chrome adds the scripts to steamdb.info and Steam store tabs that were already open, and an update doesn\'t', async( { page } ) =>
{
	await Open( page );
	await page.evaluate( () =>
	{
		window.__openTabs = [
			{ id: 1, url: 'https://steamdb.info/charts/' },
			{ id: 2, url: 'https://store.steampowered.com/app/730/' },
			{ id: 3, url: 'https://example.com/' },
			{ id: 4, url: 'https://store.steampowered.com/login/?redir=cart' },
		];
	} );

	await page.evaluate( () => window.__installedListeners.forEach( ( listener ) => listener( { reason: 'update', previousVersion: '1.0.0' } ) ) );
	expect( await page.evaluate( () => window.__injected ) ).toEqual( [] );

	await page.evaluate( () => window.__installedListeners.forEach( ( listener ) => listener( { reason: 'install' } ) ) );
	const files = [ 'shared.js', 'rulebook.js', 'store.js', 'hover-target.js', 'page-bridge.js', 'key-press.js', 'content.js' ];

	await expect.poll( () => page.evaluate( () => window.__injected ) ).toEqual( [
		{ target: { tabId: 1 }, files, world: 'ISOLATED' },
		{ target: { tabId: 2 }, files, world: 'ISOLATED' },
		// The sign-in page gets the listening scripts, but not the one that runs in Steam's own page
		{ target: { tabId: 4 }, files, world: 'ISOLATED' },
		{ target: { tabId: 2 }, files: [ 'steam-page-click.js' ], world: 'MAIN' },
	] );
} );

test( 'in Firefox, which adds them to open tabs by itself, installing adds nothing', async( { page } ) =>
{
	await Open( page, { storage: { firefox: true } } );
	await page.evaluate( () =>
	{
		window.__openTabs = [ { id: 1, url: 'https://steamdb.info/charts/' } ];
		window.__installedListeners.forEach( ( listener ) => listener( { reason: 'install' } ) );
	} );

	await expect.poll( () => CreatedTabs( page ) ).toHaveLength( 1 );
	expect( await page.evaluate( () => window.__injected ) ).toEqual( [] );
} );

// Added twice by mistake, the scripts would make every key press count twice
test( 'the content scripts run once, even when added to a page a second time', async( { page } ) =>
{
	await Open( page );
	await page.addScriptTag( { path: require( 'node:path' ).join( require( './helpers' ).BUILT, 'content.js' ) } );
	await page.keyboard.press( 'KeyQ' );

	await expect.poll( () => CreatedTabs( page ) ).toHaveLength( 1 );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store done' ] );
} );
