// @ts-check
'use strict';

// Opening a store page with Q, all the way through the real background.js (loaded into the test page by
// OpenWithContentScript, with a pretend tabs.create). Uses SteamDB's popup, but it's the same on the Steam store.

const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript, SteamDbPage, SettingsWith } = require( './helpers' );

const URL = 'https://steamdb.info/charts/';
const GAME = 'https://store.steampowered.com/app/730/';
const AMBER = 'rgb(224, 161, 0)';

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

/** What was recorded for the About tab's bug report details: action and result of each press */
const Results = ( page ) => page.evaluate( () => ( window.__storage.local.recentKeys ?? [] ).map( ( record ) => `${record.action} ${record.result}` ) );

test( 'Q opens the game next to this tab, in the background', async( { page } ) =>
{
	await Open( page );
	await page.keyboard.press( 'KeyQ' );

	await expect.poll( () => CreatedTabs( page ) ).toEqual( [ { url: GAME, active: false, index: 4, openerTabId: 7 } ] );
	expect( await OpenedByPage( page ) ).toEqual( [] );
	await expect.poll( () => Results( page ) ).toEqual( [ 'store done' ] );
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

	await expect( StoreButton( page ) ).toHaveCSS( 'outline-color', AMBER );
	expect( await CreatedTabs( page ) ).toEqual( [] );
	expect( await OpenedByPage( page ) ).toEqual( [] );
	expect( await page.evaluate( () => window.__sentMessages ) ).toEqual( [] );
	await expect.poll( () => Results( page ) ).toEqual( [ 'store not-a-store-link' ] );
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
	await expect.poll( () => Results( page ) ).toEqual( [ 'store opened-directly' ] );
} );

test( 'when background.js\'s answer gets lost, nothing else opens: the tab may already be there', async( { page } ) =>
{
	await Open( page, { storage: { replyLost: true } } );
	await page.keyboard.press( 'KeyQ' );

	await expect( StoreButton( page ) ).toHaveCSS( 'outline-color', AMBER );
	expect( await OpenedByPage( page ) ).toEqual( [] );

	// background.js did get the message and opened the tab; only its answer was lost
	expect( await CreatedTabs( page ) ).toHaveLength( 1 );

	// Sent, then no answer
	await expect.poll( () => Results( page ) ).toEqual( [ 'store done', 'store no-answer' ] );
} );
