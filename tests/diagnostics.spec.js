// @ts-check
'use strict';

// diagnostics.js: the bug report details the About tab copies. The text itself from given facts, and the facts
// gathered from the pretend extension storage, including when reading it fails.

const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { BUILT, InstallFakeExtensionApi, Key, SettingsWith } = require( './helpers' );

/** A blank page with the pretend extension storage, shared.js and diagnostics.js */
const Open = async( page, storage = {} ) =>
{
	await page.addInitScript( InstallFakeExtensionApi, storage );
	await page.route( 'https://extension.test/', ( route ) => route.fulfill( { contentType: 'text/html', body: '<!doctype html><title>test</title>' } ) );
	await page.goto( 'https://extension.test/' );
	await page.addScriptTag( { path: path.join( BUILT, 'shared.js' ) } );
	await page.addScriptTag( { path: path.join( BUILT, 'diagnostics.js' ) } );
};

const WINDOWS_CHROME = { mac: false, windows: true, linux: false, firefox: false };

test( 'the details say the version, browser, OS, every shortcut with its verdict, the options and the last presses', async( { page } ) =>
{
	await Open( page );

	const text = await page.evaluate( ( platform ) =>
	{
		const settings = JSON.parse( JSON.stringify( DEFAULT_SETTINGS ) );
		settings.shortcuts.follow = { code: 'KeyT', label: 'T', ctrl: true, alt: false, shift: false, meta: false };
		settings.shortcuts.ignoreElsewhere = null;
		settings.steamStorePages = false;

		return BugReportDetails( {
			version: '1.8.1',
			browser: 'Edge 140',
			platform,
			syncOn: true,
			settings,
			recent: [ { id: 'a', time: '2026-12-01T10:20:30.000Z', site: 'steam', action: 'wishlist', result: 'page-unavailable' } ],
		} );
	}, WINDOWS_CHROME );

	expect( text ).toBe( [
		'Popup Hotkeys for SteamDB 1.8.1',
		'Browser: Edge 140 on Windows',
		'Sync: on',
		'Shortcuts:',
		'  Store: Q',
		'  Wishlist: W',
		'  Follow: Ctrl + T (refused: reserved)',
		'  Ignore: R',
		'  Ignore: played elsewhere: off',
		'Options:',
		'  storeInBackground: on',
		'  steamStorePages: off',
		'  customCooldown: off',
		'  steamCooldownMs: 500 (not used, customCooldown is off)',
		'Last key presses (times in UTC):',
		'  2026-12-01 10:20:30 steam wishlist: page-unavailable (Steam\'s page could not do it: the button or menu option was not there)',
	].join( '\n' ) );
} );

test( 'browsers that call themselves Chrome are told apart', async( { page } ) =>
{
	await Open( page );

	const names = await page.evaluate( () => [
		BrowserName( 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' ),
		BrowserName( 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0' ),
		BrowserName( 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36 OPR/124.0.0.0' ),
		BrowserName( 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Vivaldi/7.6.3797.52' ),
		BrowserName( 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', true ),
		BrowserName( 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:140.0) Gecko/20100101 Firefox/140.0' ),
		BrowserName( 'Something else' ),
	] );

	expect( names ).toEqual( [ 'Chrome 140', 'Edge 140', 'Opera 124', 'Vivaldi 7', 'Brave 140', 'Firefox 140', 'unknown browser' ] );
} );

test( 'the facts come straight from storage', async( { page } ) =>
{
	const recent = [ { id: 'a', time: '2026-12-01T10:20:30.000Z', site: 'steamdb', action: 'wishlist', result: 'no-target' } ];
	await Open( page, { local: { syncSettings: false, settings: SettingsWith( { shortcuts: { follow: null } } ), recentKeys: recent } } );

	const text = await page.evaluate( () => BugReportText() );

	expect( text ).toMatch( /^Popup Hotkeys for SteamDB test\nBrowser: .+\nSync: off\nShortcuts:\n/ );
	expect( text ).toContain( '\n  Follow: off\n' );
	expect( text ).toMatch( /\n {2}2026-12-01 10:20:30 steamdb wishlist: no-target \(nothing under the mouse\)$/ );
} );

// The case a bug report matters most: the settings can't be read. Today's page would show the defaults instead.
test( 'when storage can\'t be read, the details say so instead of showing the defaults', async( { page } ) =>
{
	await Open( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );

	const text = await page.evaluate( () =>
	{
		window.__failReads = true;
		return BugReportText();
	} );

	expect( text ).toContain( 'Settings: couldn\'t be read: Storage read failed' );
	expect( text ).toContain( 'Last key presses (times in UTC):\n  couldn\'t be read: Storage read failed' );
	expect( text ).not.toContain( 'Sync:' );
	expect( text ).not.toContain( 'Wishlist: W' );
} );
