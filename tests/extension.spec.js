// @ts-check
'use strict';

// Loads the real, packaged extension into Chromium and uses it on fake steamdb.info and Steam store pages.
// This covers what the other tests fake: the manifest, the background script, opening the store tab,
// and content scripts running in their own context, separate from the page's scripts.
// Playwright can only load extensions into Chromium, so playwright.config.js runs this file in its own project,
// chromium-extension, and the Firefox project leaves it out.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { test, expect, chromium } = require( '@playwright/test' );
const { BUILT, SettingsWith, PAST_COOLDOWN_MS } = require( './helpers' );
const { SteamDbPage } = require( './pages/steamdb' );
const { SteamStorePage } = require( './pages/steam-game' );
const { SteamListPage } = require( './pages/steam-list' );
const { SteamFrontPage } = require( './pages/steam-front' );
const { SteamSalePage } = require( './pages/steam-sale' );

// The real extension runs on the browser's own clock, which the pretend clock of the other tests can't reach. So a
// cooldown isn't waited out: a key is pressed until it works (PressUntil).

// Some things only some Chromiums can say (that the background script was stopped, what install warnings a manifest
// would show). On your own computer the test says it was skipped; on the CI runner a skip would hide that nothing was
// checked, so there it fails.
const CannotCheck = ( why ) =>
{
	if( process.env.CI )
	{
		throw new Error( `${why}. A skip would hide that this wasn't checked.` );
	}

	test.skip( true, why );
};

/** A fresh copy of the built extension (dist/extension, the same files as the ZIP), so each test starts clean */
const CopyExtension = ( testInfo ) =>
{
	const dir = testInfo.outputPath( 'extension' );
	fs.cpSync( BUILT, dir, { recursive: true } );
	return dir;
};

/** @type {import('@playwright/test').BrowserContext} */
let context;
let extension = '';

test.beforeEach( async( {}, testInfo ) =>
{
	extension = CopyExtension( testInfo );
	context = await chromium.launchPersistentContext( '', {
		channel: 'chromium',
		// The last one lets UpdateExtension load a new version over this one, as the browser does for an update
		args: [ `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--enable-unsafe-extension-debugging' ],
	} );
	updated = null;
} );

test.afterEach( async() =>
{
	await context?.close();
	fs.rmSync( extension, { recursive: true, force: true } );
} );

/** @type {import('@playwright/test').Worker|null} the new version's background script, after UpdateExtension */
let updated = null;

/** The extension's background script */
const Worker = async() => updated ?? context.serviceWorkers()[ 0 ] ?? await context.waitForEvent( 'serviceworker' );

/**
 * Updates the extension in place to a newer version, with the same id, the way the browser does when the store has
 * a new one: the copy's version goes up and Chrome loads it again. Waits for the new version's background script.
 */
const UpdateExtension = async() =>
{
	const file = path.join( extension, 'manifest.json' );
	const manifest = JSON.parse( fs.readFileSync( file, 'utf8' ) );
	const version = `${manifest.version}.1`;
	fs.writeFileSync( file, JSON.stringify( { ...manifest, version }, null, '	' ) );

	const cdp = await context.browser().newBrowserCDPSession();
	await cdp.send( 'Extensions.loadUnpacked', { path: extension } );

	const Running = async( worker ) => await worker.evaluate( () => chrome.runtime.getManifest().version ).catch( () => '' ) === version;

	await expect.poll( async() =>
	{
		for( const worker of context.serviceWorkers() )
		{
			if( await Running( worker ) )
			{
				updated = worker;
			}
		}

		return !!updated;
	} ).toBe( true );
};

/**
 * What the bug report details recorded, "<action> <result>" for each press, read from the real browser's storage
 * through the background script. In the other tests storage is a stand-in; this is the real one. Give an action to
 * get only that one's records.
 * @param {string} [action]
 */
const ResultsOf = async( action ) => ( await ( await Worker() ).evaluate( async() => ( await chrome.storage.local.get( 'recentKeys' ) ).recentKeys ?? [] ) )
	.filter( ( record ) => !action || record.action === action )
	.map( ( record ) => `${record.action} ${record.result}` );

const Results = () => ResultsOf();

/**
 * Content scripts start at document_idle: press the key until the extension handles it (the page sees it until then),
 * which is when Read goes above what it was. Read is the name of a counter the mock page keeps in window.clicks (a number
 * or a list, counted by its length), or a function run in the page. hover is a selector to point the mouse at first.
 * @param {import('@playwright/test').Page} page @param {string} key @param {string|(() => number)} Read
 * @param {{hover?: string, interval?: number}} [options]
 */
const PressUntil = async( page, key, Read, { hover, interval } = {} ) =>
{
	if( hover )
	{
		await page.hover( hover );
	}

	await expect.poll( async() =>
	{
		await page.keyboard.press( key );
		return page.evaluate( typeof Read === 'string'
			? ( name ) => { const value = window.clicks[ name ]; return typeof value === 'number' ? value : value.length; }
			: Read, typeof Read === 'string' ? Read : undefined );
	}, { timeout: 10_000, ...( interval && { intervals: [ interval ] } ) } ).toBeGreaterThan( 0 );
};

test( 'on steamdb.info, the packaged extension presses buttons and opens the store page in a new tab', async() =>
{
	await context.route( 'https://steamdb.info/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamDbPage() } ) );
	await context.route( 'https://store.steampowered.com/**', ( route ) => route.fulfill( { contentType: 'text/html', body: '<title>Steam</title>' } ) );

	// The background script started without errors
	const worker = await Worker();
	expect( worker.url() ).toMatch( /^chrome-extension:\/\/[a-p]{32}\/background\.js$/ );

	const page = await context.newPage();
	await page.goto( 'https://steamdb.info/charts/' );
	await PressUntil( page, 'KeyW', 'wishlist' );

	const storeTab = context.waitForEvent( 'page' );
	await page.keyboard.press( 'KeyQ' );

	expect( ( await storeTab ).url() ).toBe( 'https://store.steampowered.com/app/730/' );
	await expect.poll( Results ).toEqual( expect.arrayContaining( [ 'wishlist done', 'store done' ] ) );
} );

// Steam's Wishlist button is a javascript: link. Clicking it from a content script does nothing,
// so steam-page-click.js does the click from the page's own context.
test( 'on a Steam store page, the packaged extension presses Wishlist (a javascript: link) and Follow', async() =>
{
	await context.route( 'https://store.steampowered.com/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamStorePage() } ) );

	const page = await context.newPage();
	await page.goto( 'https://store.steampowered.com/app/730/CounterStrike_2/' );
	await PressUntil( page, 'KeyW', 'wishlist' );
	await PressUntil( page, 'KeyE', 'follow' );

	expect( await page.evaluate( () => window.clicks ) ).toMatchObject( { wishlist: 1, follow: 1 } );

	// steam-page-click.js answered across the two worlds, and that went into the record
	await expect.poll( Results ).toEqual( expect.arrayContaining( [ 'wishlist done', 'follow done' ] ) );
} );

test( 'in a Steam store list, the packaged extension picks "Add to your wishlist" from a hovered game\'s menu', async() =>
{
	await context.route( 'https://store.steampowered.com/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamListPage() } ) );

	const page = await context.newPage();
	await page.goto( 'https://store.steampowered.com/' );
	await PressUntil( page, 'KeyW', 'wishlist', { hover: '[data-ds-appid="111"]', interval: 100 } );

	expect( ( await page.evaluate( () => window.clicks.wishlist ) )[ 0 ] ).toBe( '111' );
	await expect.poll( Results ).toEqual( expect.arrayContaining( [ 'wishlist done' ] ) );
} );

test( 'on Steam\'s front page, the packaged extension uses a capsule\'s "..." menu', async() =>
{
	await context.route( 'https://store.steampowered.com/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamFrontPage() } ) );

	const page = await context.newPage();
	await page.goto( 'https://store.steampowered.com/' );
	await PressUntil( page, 'KeyW', 'capsuleWishlist', { hover: 'a[href*="/app/555/"]', interval: 150 } );

	expect( ( await page.evaluate( () => window.clicks.capsuleWishlist ) )[ 0 ] ).toBe( '555' );

	// The menu answers later: the record goes from waiting to done
	await expect.poll( Results ).toEqual( expect.arrayContaining( [ 'wishlist done' ] ) );
} );

test( 'on a Steam sale page, the packaged extension presses a tile\'s wishlist button', async() =>
{
	await context.route( 'https://store.steampowered.com/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamSalePage() } ) );

	const page = await context.newPage();
	await page.goto( 'https://store.steampowered.com/specials' );
	await PressUntil( page, 'KeyW', 'wishlist', { hover: '.tile[data-app="1111"] img', interval: 150 } );

	expect( ( await page.evaluate( () => window.clicks.wishlist ) )[ 0 ] ).toBe( '1111' );
	await expect.poll( Results ).toEqual( expect.arrayContaining( [ 'wishlist done' ] ) );
} );

// On a fresh install, background.js adds the content scripts to steamdb.info and Steam store tabs that were already
// open (Chrome doesn't). That needs Chrome to let it find those tabs and add scripts to them, which only a real
// Chrome can say: the other tests fake the browser's API, and the fake never refuses.
test( 'the install step adds the content scripts to open tabs, and every key still runs once', async() =>
{
	await context.route( 'https://steamdb.info/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamDbPage() } ) );
	await context.route( 'https://store.steampowered.com/app/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamStorePage() } ) );
	await context.route( 'https://store.steampowered.com/', ( route ) => route.fulfill( { contentType: 'text/html', body: '<title>Steam</title>' } ) );

	const worker = await Worker();
	const steamdb = await context.newPage();
	await steamdb.goto( 'https://steamdb.info/charts/' );
	const steam = await context.newPage();
	await steam.goto( 'https://store.steampowered.com/app/730/CounterStrike_2/' );

	// Both pages already have the scripts from the manifest. Wait until they're running, as in a tab open before install.
	await PressUntil( steamdb, 'KeyW', 'wishlist' );
	await PressUntil( steam, 'KeyW', 'wishlist' );

	// The real install step, AddToOpenTabs in background.js, adds them all a second time. Chrome has to let it find
	// the tabs and add the scripts (1.11.0 found no tabs until it had host permissions).
	await worker.evaluate( () => AddToOpenTabs() );
	const added = await worker.evaluate( async() => ( await chrome.tabs.query( { url: [ 'https://steamdb.info/*', 'https://store.steampowered.com/*' ] } ) ).length );
	expect( added ).toBe( 2 );

	// One press is one click once the cooldown is over: a second copy that ran too would click twice, and the count
	// would jump past the one it should be, however long it keeps pressing
	const before = await steamdb.evaluate( () => window.clicks.wishlist );
	await expect.poll( async() =>
	{
		await steamdb.keyboard.press( 'KeyW' );
		return steamdb.evaluate( () => window.clicks.wishlist );
	} ).toBe( before + 1 );

	// steam-page-click.js too: one press, one click
	const beforeSteam = await steam.evaluate( () => window.clicks.wishlist + window.clicks.unwishlist );
	await expect.poll( async() =>
	{
		await steam.keyboard.press( 'KeyW' );
		return steam.evaluate( () => window.clicks.wishlist + window.clicks.unwishlist );
	} ).toBe( beforeSteam + 1 );

	// And Q opens one tab, not two. Store has its own cooldown group, and nothing pressed Q before.
	const pages = context.pages().length;
	await steamdb.keyboard.press( 'KeyQ' );
	await expect.poll( () => context.pages().length ).toBe( pages + 1 );

	// Each copy records its press as it hears the key, and settles it once background.js has opened the tab. So once Q's
	// record says done, a second copy would have its own record by now, and its tab.
	await expect.poll( () => ResultsOf( 'store' ) ).toEqual( [ 'store done' ] );
	expect( context.pages().length ).toBe( pages + 1 );
} );

// After an update, the tabs that were already open have the old copy, cut off from the extension: Q opened in front,
// settings changes didn't reach it, nothing was kept for the bug report. background.js adds the new copy, which takes
// over, and the old one stands aside, so every key still runs once.
test( 'after an update, open tabs run the new version once, and follow settings changes', async() =>
{
	await context.route( 'https://steamdb.info/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamDbPage() } ) );
	await context.route( 'https://store.steampowered.com/app/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamStorePage() } ) );
	await context.route( 'https://store.steampowered.com/', ( route ) => route.fulfill( { contentType: 'text/html', body: '<title>Steam</title>' } ) );

	const steamdb = await context.newPage();
	await steamdb.goto( 'https://steamdb.info/charts/' );
	const steam = await context.newPage();
	await steam.goto( 'https://store.steampowered.com/app/730/CounterStrike_2/' );
	await PressUntil( steamdb, 'KeyW', 'wishlist' );
	await PressUntil( steam, 'KeyW', 'wishlist' );

	await UpdateExtension();

	// Wait for background.js to add the new copy to both tabs: the new version's scripts are there to see in the
	// extension's own world for the page, which the old copy's world isn't
	const worker = await Worker();
	await expect.poll( () => worker.evaluate( async() =>
	{
		const tabs = await chrome.tabs.query( { url: [ 'https://steamdb.info/*', 'https://store.steampowered.com/*' ] } );
		const found = await Promise.all( tabs.map( ( tab ) => chrome.scripting.executeScript( { target: { tabId: tab.id }, func: () => typeof SettingsStore } ) ) );
		return found.map( ( [ { result } ] ) => result );
	} ) ).toEqual( [ 'object', 'object' ] );

	// One press is one click, on both sites: the old copy and the new one both clicking would count two. The new copy
	// reads its settings first, so it's pressed until it works, and then three more times, past the cooldown each time.
	const PressesCount = async( page, Clicks ) =>
	{
		const start = await Clicks();
		await expect.poll( async() =>
		{
			await page.keyboard.press( 'KeyW' );
			return Clicks();
		} ).toBeGreaterThan( start );

		const before = await Clicks();

		for( let i = 0; i < 3; i++ )
		{
			await page.waitForTimeout( PAST_COOLDOWN_MS );
			await page.keyboard.press( 'KeyW' );
		}

		await page.waitForTimeout( 500 );
		expect( await Clicks() - before ).toBe( 3 );
	};

	await PressesCount( steamdb, () => steamdb.evaluate( () => window.clicks.wishlist ) );
	await PressesCount( steam, () => steam.evaluate( () => window.clicks.wishlist + window.clicks.unwishlist ) );

	// Q goes through the new version's background script: one tab, recorded as done. The old copy would open it itself.
	const pages = context.pages().length;
	await steamdb.keyboard.press( 'KeyQ' );
	await expect.poll( () => context.pages().length ).toBe( pages + 1 );
	await expect.poll( () => ResultsOf( 'store' ) ).toEqual( [ 'store done' ] );
	await steamdb.waitForTimeout( 500 );
	expect( context.pages().length ).toBe( pages + 1 );

	// A settings change reaches the old tab: with Wishlist turned off, W goes to the page
	await worker.evaluate( ( settings ) => chrome.storage.sync.set( { settings } ), SettingsWith( { shortcuts: { wishlist: null } } ) );
	const clicked = await steamdb.evaluate( () => window.clicks.wishlist );
	await expect.poll( async() =>
	{
		await steamdb.keyboard.press( 'KeyW' );
		return steamdb.evaluate( () => window.keysSeenByPage.includes( 'KeyW' ) );
	} ).toBe( true );
	expect( await steamdb.evaluate( () => window.clicks.wishlist ) ).toBe( clicked );
} );

// Chrome stops an extension's background script after about 30 seconds of quiet. The next Q has to wake it, and
// content.js waits PageBridge.ANSWER_MS for the answer before flashing amber. This measures the wake.
test( 'Q opens the store page when the background script has been stopped', async() =>
{
	await context.route( 'https://steamdb.info/**', ( route ) => route.fulfill( { contentType: 'text/html', body: SteamDbPage() } ) );
	await context.route( 'https://store.steampowered.com/**', ( route ) => route.fulfill( { contentType: 'text/html', body: '<title>Steam</title>' } ) );

	const page = await context.newPage();
	await page.goto( 'https://steamdb.info/charts/' );
	await PressUntil( page, 'KeyW', 'wishlist' );

	// Stop it the way the browser does when it's been quiet, and watch Chrome say it's stopped
	const cdp = await context.newCDPSession( page );
	let status = '';
	cdp.on( 'ServiceWorker.workerVersionUpdated', ( { versions } ) =>
	{
		const background = versions.find( ( version ) => version.scriptURL.endsWith( '/background.js' ) );
		status = background?.runningStatus ?? status;
	} );
	await cdp.send( 'ServiceWorker.enable' );
	await cdp.send( 'ServiceWorker.stopAllWorkers' );

	// Waits for Chrome to report on it, instead of a fixed time. Some Chromiums never do.
	const reported = await expect.poll( () => status, { timeout: 2000 } ).not.toBe( '' ).then( () => true, () => false );
	if( !reported )
	{
		CannotCheck( 'Chrome did not report on the background script here, so it can not be shown stopped' );
	}

	await expect.poll( () => status, { timeout: 5000 } ).toBe( 'stopped' );

	const storeTab = context.waitForEvent( 'page' );
	const start = Date.now();
	await page.keyboard.press( 'KeyQ' );
	expect( ( await storeTab ).url() ).toBe( 'https://store.steampowered.com/app/730/' );
	const wake = Date.now() - start;
	console.log( `Q after the background script was stopped: the tab opened after ${wake} ms` );

	await expect.poll( Results ).toEqual( expect.arrayContaining( [ 'store done' ] ) );
} );

// Asking for the two sites as host permissions must not show people anything new when they install or update
test( 'host permissions for the content scripts\' two sites add no install warning', async() =>
{
	const worker = await Worker();

	const warnings = await worker.evaluate( async() =>
	{
		if( !chrome.management?.getPermissionWarningsByManifest )
		{
			return null;
		}

		const manifest = chrome.runtime.getManifest();
		const sites = [ ...new Set( manifest.content_scripts.flatMap( ( entry ) => entry.matches ) ) ];
		const Warnings = ( m ) => chrome.management.getPermissionWarningsByManifest( JSON.stringify( m ) );

		return {
			without: await Warnings( { ...manifest, host_permissions: undefined } ),
			with: await Warnings( { ...manifest, host_permissions: sites } ),
		};
	} );

	if( warnings === null )
	{
		CannotCheck( 'This Chromium doesn\'t let the extension ask for its install warnings' );
	}

	console.log( 'Install warnings:', JSON.stringify( warnings ) );
	expect( warnings.with ).toEqual( warnings.without );
} );
