// @ts-check
'use strict';

// diagnostics.js: the bug report details the About tab copies. The text itself from given facts, and the facts
// gathered from the pretend extension storage, including when reading it fails.

const { test, expect } = require( '@playwright/test' );
const { NodePage, Key, SettingsWith } = require( './helpers' );
const { InstallFakeExtensionApi } = require( './fake-extension-api' );

/** The scripts the bug report details need, in Node, behind the pretend extension storage, with a page-like evaluate */
let page;
const Open = async( storage = {} ) =>
{
	page = NodePage( [ 'shared.js', 'rulebook.js', 'store.js', 'diagnostics.js' ], { before: [ [ InstallFakeExtensionApi, storage ] ] } );
};

const WINDOWS_CHROME = { mac: false, windows: true, linux: false, firefox: false };

test( 'the details say the version, browser, OS, every shortcut with its verdict, the settings and the last presses', async() =>
{
	await Open();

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
		'Settings:',
		'  storeInBackground: on',
		'  steamStorePages: off',
		'  customCooldown: off',
		'  steamCooldownMs: 500 (not used, customCooldown is off)',
		'Last shortcut presses (times in UTC, to the minute):',
		'  2026-12-01 10:20 steam wishlist: page-unavailable (Steam\'s page couldn\'t do it: the button or menu option wasn\'t there)',
	].join( '\n' ) );
} );

// Release 1.11.20: where on the page it happened, why Steam's page couldn't do it, and the page's language
test( 'a press says its layout, why and language in brackets after its sentence, only the ones it has', async() =>
{
	await Open();

	const text = await page.evaluate( ( platform ) => BugReportDetails( {
		version: '1.11.20', browser: 'Chrome 140', platform, syncOn: true, settings: JSON.parse( JSON.stringify( DEFAULT_SETTINGS ) ),
		recent: [
			{ id: 'a', time: '2026-12-01T10:20:30.000Z', site: 'steam', action: 'wishlist', result: 'page-unavailable', layout: 'capsule', why: 'no-option', lang: 'pl' },
			{ id: 'b', time: '2026-12-01T10:21:30.000Z', site: 'steam', action: 'wishlist', result: 'steam-failed', layout: 'list-row', lang: 'en' },
			{ id: 'c', time: '2026-12-01T10:22:30.000Z', site: 'steam', action: 'follow', result: 'no-game-buttons', layout: 'game-page' },
			{ id: 'd', time: '2026-12-01T10:23:30.000Z', site: 'steam', action: 'store', result: 'no-target', lang: 'de' },
			{ id: 'e', time: '2026-12-01T10:24:30.000Z', site: 'steamdb', action: 'store', result: 'done' },
		],
	} ), WINDOWS_CHROME );

	const lines = text.split( '\n' ).slice( -5 );
	expect( lines[ 0 ] ).toBe( '  2026-12-01 10:20 steam wishlist: page-unavailable (Steam\'s page couldn\'t do it: the button or menu option wasn\'t there) [capsule, no-option, pl]' );
	expect( lines[ 1 ] ).toBe( '  2026-12-01 10:21 steam wishlist: steam-failed (Steam didn\'t save it: the request to Steam failed (you may be offline, or Steam is refusing requests for a while)) [list-row, en]' );
	expect( lines[ 2 ] ).toBe( '  2026-12-01 10:22 steam follow: no-game-buttons (on a game page, but its Wishlist, Follow and Ignore buttons weren\'t found (you may be signed out of Steam, or Steam changed the page)) [game-page]' );
	expect( lines[ 3 ] ).toBe( '  2026-12-01 10:23 steam store: no-target (nothing under the mouse) [de]' );
	expect( lines[ 4 ] ).toBe( '  2026-12-01 10:24 steamdb store: done (it worked)' );
} );

test( 'browsers that call themselves Chrome are told apart', async() =>
{
	await Open();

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

test( 'the facts come straight from storage', async() =>
{
	const recent = [ { id: 'a', time: '2026-12-01T10:20:30.000Z', site: 'steamdb', action: 'wishlist', result: 'no-target' } ];
	await Open( { local: { syncSettings: false, settings: SettingsWith( { shortcuts: { follow: null } } ), recentKeys: recent } } );

	const text = await page.evaluate( () => BugReportText() );

	expect( text ).toMatch( /^Popup Hotkeys for SteamDB test\nBrowser: .+\nSync: off\nShortcuts:\n/ );
	expect( text ).toContain( '\n  Follow: off\n' );
	expect( text ).toMatch( /\n {2}2026-12-01 10:20 steamdb wishlist: no-target \(nothing under the mouse\)$/ );
} );

test( 'a damaged key log is left out instead of breaking the report', async() =>
{
	const good = { id: 'a', time: '2026-12-01T10:20:30.000Z', site: 'steamdb', action: 'wishlist', result: 'no-target' };
	await Open( { local: { syncSettings: false, recentKeys: [ { id: 'b', site: 'steam', action: 'follow', result: 'ok' }, null, 'x', good ] } } );

	const text = await page.evaluate( () => BugReportText() );

	expect( text ).toMatch( /\n {2}2026-12-01 10:20 steamdb wishlist: no-target.*$/ );
	expect( text ).not.toContain( 'steam follow' );

	await Open( { local: { syncSettings: false, recentKeys: 'broken' } } );

	expect( await page.evaluate( () => BugReportText() ) ).toContain( '(none yet)' );
} );

// The report is pasted into a public issue, so what's stored can't add lines of its own or borrow another result's words
test( 'a stored record with a line break or a long field is left out, and an odd result gets no sentence', async() =>
{
	const good = { id: 'a', time: '2026-12-01T10:20:30.000Z', site: 'steamdb', action: 'wishlist', result: 'toString' };
	await Open( { local: { syncSettings: false, recentKeys: [
		{ ...good, action: 'follow\nSettings: all fine' },
		{ ...good, site: 'x'.repeat( 33 ) },
		good,
	] } } );

	const text = await page.evaluate( () => BugReportText() );

	expect( text ).not.toContain( 'all fine' );
	expect( text ).not.toContain( 'xxxx' );
	expect( text ).toMatch( /\n {2}2026-12-01 10:20 steamdb wishlist: toString$/ );
} );

// The case a bug report matters most: the settings can't be read. Today's page would show the defaults instead.
test( 'when storage can\'t be read, the details say so instead of showing the defaults', async() =>
{
	await Open( { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );

	const text = await page.evaluate( () =>
	{
		window.__failReads = true;
		return BugReportText();
	} );

	expect( text ).toContain( 'Settings: couldn\'t be read: Storage read failed' );
	expect( text ).toContain( 'Last shortcut presses (times in UTC, to the minute):\n  couldn\'t be read: Storage read failed' );
	expect( text ).not.toContain( 'Sync:' );
	expect( text ).not.toContain( 'Wishlist: W' );
} );

// The sentences the bug report gives, written here as the reader should meet them, so a changed word is a change on purpose
test( 'the new and reworded results say what really happened', async() =>
{
	await Open();

	const sentences = await page.evaluate( () => KEY_RESULTS );

	expect( sentences[ 'steam-busy' ] ).toBe( 'Steam hadn\'t answered the one before yet, so this one was ignored' );
	expect( sentences[ 'dropped' ] ).toBe( 'the key was held back while SteamDB redrew its popup, then the settings changed or couldn\'t be read, so nothing was done' );
	expect( sentences[ 'no-listener' ] ).toBe( 'the extension has no way to press that shortcut here (a gap in the extension, please report it)' );
	expect( sentences[ 'opened-directly' ] ).toBe( 'opened by the page itself, because this tab had lost touch with the extension (it was left open while the extension updated, and not reloaded)' );
	expect( sentences[ 'not-a-store-link' ] ).toBe( 'the link isn\'t a game, package or bundle page on the Steam store' );
	expect( sentences[ 'cooldown' ] ).toBe( 'too soon after the one before (the cooldown, which you can change in the settings)' );
} );
