// @ts-check
'use strict';

// SettingsStore from store.js, run in Node with the pretend extension storage (fake-extension-api.js).
// No settings page and no clicking: each test calls the store and looks at what ended up in storage.

const { test, expect } = require( '@playwright/test' );
const { NodePage, Key, SettingsWith, OpenBackground, Install } = require( './helpers' );
const { InstallFakeExtensionApi } = require( './fake-extension-api' );

/** The store's scripts in Node, with the pretend extension storage. @param {{sync?: object, local?: object}} storage */
const OpenStore = ( storage ) => NodePage( [ 'shared.js', 'store.js' ], { before: [ [ InstallFakeExtensionApi, storage ] ] } );

const Stored = ( page ) => page.evaluate( () => window.__storage );
const Writes = ( page ) => page.evaluate( () => window.__writes );

const MINE = SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } );
const SYNCED = SettingsWith( { shortcuts: { wishlist: Key( 'X' ) } } );

test.describe( 'the sync switch', () =>
{
	test( 'when the synced settings can\'t be read, turning sync off here starts from the defaults and leaves the synced ones alone', async() =>
	{
		const page = await OpenStore( { sync: { settings: SYNCED } } );

		expect( await page.evaluate( () => SettingsStore.useDefaultsHere() ) ).toBe( 'defaults' );
		expect( await Stored( page ) ).toEqual( { local: { syncSettings: false, settings: SettingsWith( {} ) }, sync: { settings: SYNCED } } );
	} );

	// Kept from when sync was off before: those are this browser's own, and closer to what you want than the defaults
	test( 'turning sync off here starts from this browser\'s own earlier settings when it has them', async() =>
	{
		const page = await OpenStore( { local: { settings: MINE }, sync: { settings: SYNCED } } );

		expect( await page.evaluate( () => SettingsStore.useDefaultsHere() ) ).toBe( 'own' );
		expect( await Stored( page ) ).toEqual( { local: { syncSettings: false, settings: MINE }, sync: { settings: SYNCED } } );
	} );

	test( 'turning sync off here starts from the defaults when this browser\'s own earlier settings can\'t be read either', async() =>
	{
		const page = await OpenStore( { local: { settings: MINE }, sync: { settings: SYNCED } } );

		await page.evaluate( () => window.__failKeys = [ 'settings' ] );
		expect( await page.evaluate( () => SettingsStore.useDefaultsHere() ) ).toBe( 'defaults' );
		expect( await Stored( page ) ).toEqual( { local: { syncSettings: false, settings: SettingsWith( {} ) }, sync: { settings: SYNCED } } );
	} );

	test( 'with sync already off, using the defaults refuses: those are this browser\'s own settings', async() =>
	{
		const page = await OpenStore( { local: { syncSettings: false, settings: MINE } } );

		const error = await page.evaluate( () => SettingsStore.useDefaultsHere().then( () => '', ( e ) => e.message ) );
		expect( error ).toMatch( /^Sync is already off/ );
		expect( ( await Stored( page ) ).local ).toEqual( { syncSettings: false, settings: MINE } );
	} );

	test( 'off: this browser keeps the settings it had, now stored locally', async() =>
	{
		const page = await OpenStore( { sync: { settings: SYNCED } } );

		expect( await page.evaluate( () => SettingsStore.setSync( false ) ) ).toBe( 'kept' );
		expect( ( await Stored( page ) ).local ).toEqual( { syncSettings: false, settings: SYNCED } );
	} );

	test( 'on, with nothing synced yet: this browser\'s settings are uploaded', async() =>
	{
		const page = await OpenStore( { local: { syncSettings: false, settings: MINE } } );

		expect( await page.evaluate( () => SettingsStore.setSync( true ) ) ).toBe( 'uploaded' );
		expect( await Stored( page ) ).toMatchObject( { sync: { settings: MINE }, local: { syncSettings: true } } );
	} );

	test( 'on, with the same settings synced: it just turns on', async() =>
	{
		const page = await OpenStore( { local: { syncSettings: false, settings: MINE }, sync: { settings: MINE } } );

		expect( await page.evaluate( () => SettingsStore.setSync( true ) ) ).toBe( 'same' );
		expect( ( await Stored( page ) ).local.syncSettings ).toBe( true );
	} );

	test( 'on, with different settings synced: nothing changes until you choose', async() =>
	{
		const page = await OpenStore( { local: { syncSettings: false, settings: MINE }, sync: { settings: SYNCED } } );

		expect( await page.evaluate( () => SettingsStore.setSync( true ) ) ).toBe( 'conflict' );
		expect( await Stored( page ) ).toEqual( { local: { syncSettings: false, settings: MINE }, sync: { settings: SYNCED } } );

		// Keep this browser's: uploaded over the synced ones
		expect( await page.evaluate( () => SettingsStore.setSync( true, 'this' ) ) ).toBe( 'uploaded' );
		expect( await Stored( page ) ).toMatchObject( { sync: { settings: MINE }, local: { syncSettings: true } } );
	} );

	test( 'on, choosing the synced settings: this browser switches to them', async() =>
	{
		const page = await OpenStore( { local: { syncSettings: false, settings: MINE }, sync: { settings: SYNCED } } );

		expect( await page.evaluate( () => SettingsStore.setSync( true, 'synced' ) ) ).toBe( 'adopted' );
		expect( await Stored( page ) ).toMatchObject( { sync: { settings: SYNCED }, local: { syncSettings: true } } );
		expect( await page.evaluate( async() => ( await SettingsStore.read() ).settings ) ).toEqual( SYNCED );
	} );

	// The upload reached the other browsers already, so the caller has to say so instead of "couldn't turn sync on"
	test( 'on, when the upload worked but the switch here couldn\'t be stored: the error says the settings were uploaded', async() =>
	{
		const page = await OpenStore( { local: { syncSettings: false, settings: MINE } } );

		const error = await page.evaluate( () =>
		{
			window.__failWrites = 'local';
			return SettingsStore.setSync( true ).then( () => null, ( e ) => ( { message: e.message, uploaded: e.uploaded } ) );
		} );

		expect( error ).toEqual( { message: 'Storage write failed', uploaded: true } );
		expect( await Stored( page ) ).toEqual( { local: { syncSettings: false, settings: MINE }, sync: { settings: MINE } } );
	} );

	test( 'on, when the upload itself failed: the error doesn\'t say uploaded', async() =>
	{
		const page = await OpenStore( { local: { syncSettings: false, settings: MINE } } );

		const error = await page.evaluate( () =>
		{
			window.__failWrites = 'sync';
			return SettingsStore.setSync( true ).then( () => null, ( e ) => ( { message: e.message, uploaded: !!e.uploaded } ) );
		} );

		expect( error ).toEqual( { message: 'Storage write failed', uploaded: false } );
	} );

	test( 'a different switch counts when comparing, because the comparison is built from SETTINGS', async() =>
	{
		const other = SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) }, steamStorePages: false } );
		const page = await OpenStore( { local: { syncSettings: false, settings: MINE }, sync: { settings: other } } );

		expect( await page.evaluate( () => SettingsStore.setSync( true ) ) ).toBe( 'conflict' );
	} );
} );

// A new install reads an empty sync area until the browser's sync brings the settings from your other computers.
// background.js notes the time it was installed (syncWaitSince), and until synced settings are seen, changes stay in
// this browser, so the defaults can't be uploaded over your own.
test.describe( 'a new install waiting for its synced settings', () =>
{
	const HOUR = 60 * 60 * 1000;
	const Waiting = ( local = {}, sync = {}, since = Date.now() ) => OpenStore( { local: { syncWaitSince: since, ...local }, sync } );
	const Read = ( page ) => page.evaluate( () => SettingsStore.read() );
	const SetFollow = ( page, letter ) => page.evaluate( ( key ) => SettingsStore.update( ( s ) => { s.shortcuts.follow = key; } ), Key( letter ) );

	test( 'installing notes when, before the welcome opens; an update doesn\'t', async() =>
	{
		const page = OpenBackground();

		await Install( page, 'update' );
		expect( ( await Stored( page ) ).local ).toEqual( {} );

		const before = Date.now();
		await Install( page, 'install' );
		expect( await page.evaluate( () => window.__createdTabs.length ) ).toBe( 1 );

		const { syncWaitSince } = ( await Stored( page ) ).local;
		expect( syncWaitSince ).toBeGreaterThanOrEqual( before );
		expect( syncWaitSince ).toBeLessThanOrEqual( Date.now() );
	} );

	test( 'with nothing synced yet, a change stays in this browser and sync is left alone', async() =>
	{
		const page = await Waiting();

		expect( await Read( page ) ).toEqual( { settings: SettingsWith(), syncOn: true, syncWait: 'waiting' } );
		await SetFollow( page, 'G' );

		const stored = await Stored( page );
		expect( stored.sync ).toEqual( {} );
		expect( stored.local.settings ).toEqual( SettingsWith( { shortcuts: { follow: Key( 'G' ) } } ) );
		expect( await Read( page ) ).toEqual( { settings: SettingsWith( { shortcuts: { follow: Key( 'G' ) } } ), syncOn: true, syncWait: 'waiting' } );
	} );

	test( 'synced settings that arrive while nothing was changed here are simply used, and the next change goes to sync', async() =>
	{
		const page = await Waiting();

		await page.evaluate( ( synced ) => browser.storage.sync.set( { settings: synced } ), SYNCED );
		expect( await Read( page ) ).toEqual( { settings: SYNCED, syncOn: true, syncWait: '' } );

		await SetFollow( page, 'G' );
		const stored = await Stored( page );
		expect( stored.sync.settings ).toEqual( SettingsWith( { shortcuts: { wishlist: Key( 'X' ), follow: Key( 'G' ) } } ) );
		expect( stored.local.syncSettings ).toBe( true );
		expect( stored.local.settings ).toBeUndefined();
	} );

	test( 'synced settings found right at install, before anything was changed, are used', async() =>
	{
		const page = await Waiting( {}, { settings: SYNCED } );

		expect( await Read( page ) ).toEqual( { settings: SYNCED, syncOn: true, syncWait: '' } );
	} );

	test( 'synced settings that arrive the same as this browser\'s are used, with no question', async() =>
	{
		const page = await Waiting( { settings: MINE } );

		await page.evaluate( ( synced ) => browser.storage.sync.set( { settings: synced } ), MINE );
		expect( await Read( page ) ).toEqual( { settings: MINE, syncOn: true, syncWait: '' } );
	} );

	test( 'synced settings that arrive different from what was changed here: this browser keeps its own until you choose', async() =>
	{
		const page = await Waiting( { settings: MINE } );

		await page.evaluate( ( synced ) => browser.storage.sync.set( { settings: synced } ), SYNCED );
		expect( await Read( page ) ).toEqual( { settings: MINE, syncOn: true, syncWait: 'conflict' } );

		// A change meanwhile still stays here, and neither side is overwritten
		await SetFollow( page, 'G' );
		const stored = await Stored( page );
		expect( stored.sync.settings ).toEqual( SYNCED );
		expect( stored.local.settings ).toEqual( SettingsWith( { shortcuts: { wishlist: Key( 'Z' ), follow: Key( 'G' ) } } ) );
	} );

	test( 'answering the question with the synced settings ends the wait on them', async() =>
	{
		const page = await Waiting( { settings: MINE }, { settings: SYNCED } );

		expect( await page.evaluate( () => SettingsStore.setSync( true, 'synced' ) ) ).toBe( 'adopted' );
		expect( await Read( page ) ).toEqual( { settings: SYNCED, syncOn: true, syncWait: '' } );
	} );

	test( 'answering the question with this browser\'s settings uploads them and ends the wait', async() =>
	{
		const page = await Waiting( { settings: MINE }, { settings: SYNCED } );

		expect( await page.evaluate( () => SettingsStore.setSync( true, 'this' ) ) ).toBe( 'uploaded' );
		expect( ( await Stored( page ) ).sync.settings ).toEqual( MINE );
		expect( await Read( page ) ).toEqual( { settings: MINE, syncOn: true, syncWait: '' } );
	} );

	test( 'after 24 hours with nothing synced, the next change uploads this browser\'s settings and ends the wait', async() =>
	{
		const page = await Waiting( { settings: MINE }, {}, Date.now() - 25 * HOUR );

		// Nothing is uploaded by just reading
		expect( await Read( page ) ).toEqual( { settings: MINE, syncOn: true, syncWait: 'waiting' } );
		expect( ( await Stored( page ) ).sync ).toEqual( {} );

		await SetFollow( page, 'G' );
		const stored = await Stored( page );
		expect( stored.sync.settings ).toEqual( SettingsWith( { shortcuts: { wishlist: Key( 'Z' ), follow: Key( 'G' ) } } ) );
		expect( stored.local.syncSettings ).toBe( true );
		expect( await Read( page ) ).toEqual( { settings: stored.sync.settings, syncOn: true, syncWait: '' } );
	} );

	test( 'a little under 24 hours, a change still stays here', async() =>
	{
		const page = await Waiting( { settings: MINE }, {}, Date.now() - 23 * HOUR );

		await SetFollow( page, 'G' );
		expect( ( await Stored( page ) ).sync ).toEqual( {} );
	} );

	test( 'turning sync off while waiting keeps this browser\'s settings and ends the wait', async() =>
	{
		const page = await Waiting( { settings: MINE }, { settings: SYNCED } );

		expect( await page.evaluate( () => SettingsStore.setSync( false ) ) ).toBe( 'kept' );
		expect( await Read( page ) ).toEqual( { settings: MINE, syncOn: false, syncWait: '' } );
	} );

	test( 'watch says the install is waiting, and hands over the synced settings once they arrive', async() =>
	{
		const page = await Waiting();

		await page.evaluate( () =>
		{
			window.seen = [];
			SettingsStore.watch( ( settings, syncOn, readError, syncWait ) => window.seen.push( { wishlist: settings.shortcuts.wishlist.label, syncOn, syncWait } ) );
		} );
		await expect.poll( () => page.evaluate( () => window.seen ) ).toEqual( [ { wishlist: 'W', syncOn: true, syncWait: 'waiting' } ] );

		await page.evaluate( ( synced ) => browser.storage.sync.set( { settings: synced } ), SYNCED );
		await expect.poll( () => page.evaluate( () => window.seen.at( -1 ) ) ).toEqual( { wishlist: 'X', syncOn: true, syncWait: '' } );
	} );

	// Someone who had the extension before this version, with the switch never touched: nothing changes for them
	test( 'without the install note, settings go to sync as before', async() =>
	{
		const page = await OpenStore( {} );

		await SetFollow( page, 'G' );
		expect( ( await Stored( page ) ).sync.settings ).toEqual( SettingsWith( { shortcuts: { follow: Key( 'G' ) } } ) );
		expect( await Read( page ) ).toMatchObject( { syncOn: true, syncWait: '' } );
	} );
} );

test.describe( 'changing settings', () =>
{
	test( 'a change is made to what\'s stored now, not to an older copy', async() =>
	{
		const page = await OpenStore( { sync: { settings: SettingsWith() } } );

		// Another window or computer changes Follow, then this one turns the Steam store off
		await page.evaluate( ( follow ) => browser.storage.sync.set( { settings: follow } ), SettingsWith( { shortcuts: { follow: Key( 'G' ) } } ) );
		await page.evaluate( () => SettingsStore.update( ( s ) =>
		{
			s.steamStorePages = false;
		} ) );

		// Both changes are there
		expect( ( await Stored( page ) ).sync.settings ).toEqual( SettingsWith( { shortcuts: { follow: Key( 'G' ) }, steamStorePages: false } ) );
	} );

	test( 'nothing is written when nothing changed', async() =>
	{
		const page = await OpenStore( { sync: { settings: SettingsWith( { shortcuts: { ignore: null } } ) } } );

		// Turning off a shortcut that's already off
		const written = await page.evaluate( () => SettingsStore.update( ( s ) =>
		{
			s.shortcuts.ignore = null;
		} ) );

		expect( written ).toBe( false );
		expect( await Writes( page ) ).toBe( 0 );
	} );

	test( 'a new label for the same key still counts as a change', async() =>
	{
		const quote = ( label ) => ( { code: 'Quote', label, ctrl: false, alt: false, shift: false, meta: false } );
		const page = await OpenStore( { sync: { settings: SettingsWith( { shortcuts: { follow: quote( '\'' ) } } ) } } );

		await page.evaluate( ( shortcut ) => SettingsStore.update( ( s ) =>
		{
			s.shortcuts.follow = shortcut;
		} ), quote( 'Ä' ) );

		expect( ( await Stored( page ) ).sync.settings.shortcuts.follow.label ).toBe( 'Ä' );
	} );

	test( 'Reset can hand back whole new settings', async() =>
	{
		const page = await OpenStore( { sync: { settings: MINE } } );

		await page.evaluate( () => SettingsStore.update( () => CloneDefaults() ) );

		expect( ( await Stored( page ) ).sync.settings ).toEqual( SettingsWith() );
	} );

	test( 'when the settings can\'t be read, nothing is written and the caller hears about it', async() =>
	{
		const page = await OpenStore( { sync: { settings: MINE } } );

		const result = await page.evaluate( async() =>
		{
			window.__failReads = true;

			try
			{
				await SettingsStore.update( ( s ) =>
				{
					s.storeInBackground = false;
				} );
				return 'written';
			}
			catch( error )
			{
				return error.message;
			}
		} );

		expect( result ).toBe( 'Storage read failed' );
		expect( await Writes( page ) ).toBe( 0 );
		expect( ( await Stored( page ) ).sync.settings ).toEqual( MINE );
	} );
} );

test( 'watch hands over the settings and whether sync is on, now and after changes', async() =>
{
	const page = await OpenStore( { local: { syncSettings: false, settings: MINE } } );

	await page.evaluate( () =>
	{
		window.seen = [];
		SettingsStore.watch( ( settings, syncOn ) => window.seen.push( { wishlist: settings.shortcuts.wishlist.label, syncOn } ) );
	} );
	await expect.poll( () => page.evaluate( () => window.seen ) ).toEqual( [ { wishlist: 'Z', syncOn: false } ] );

	await page.evaluate( () => SettingsStore.setSync( true ) );
	await expect.poll( () => page.evaluate( () => window.seen.at( -1 ) ) ).toEqual( { wishlist: 'Z', syncOn: true } );
} );

// Turning sync off in another tab writes only syncSettings, but which settings count changes with it
test( 'watch hands over the other storage\'s settings when only the sync switch changed', async() =>
{
	const page = await OpenStore( { local: { settings: MINE }, sync: { settings: SYNCED } } );

	await page.evaluate( () =>
	{
		window.seen = [];
		SettingsStore.watch( ( settings, syncOn ) => window.seen.push( { wishlist: settings.shortcuts.wishlist.label, syncOn } ) );
	} );
	await expect.poll( () => page.evaluate( () => window.seen ) ).toEqual( [ { wishlist: 'X', syncOn: true } ] );

	await page.evaluate( () => browser.storage.local.set( { syncSettings: false } ) );
	await expect.poll( () => page.evaluate( () => window.seen.at( -1 ) ) ).toEqual( { wishlist: 'Z', syncOn: false } );
} );

test( 'when the read fails, watch hands over the defaults and says why, so they aren\'t taken for yours', async() =>
{
	const page = await OpenStore( { sync: { settings: MINE } } );

	await page.evaluate( () =>
	{
		window.__failReads = true;
		window.seen = [];
		SettingsStore.watch( ( settings, syncOn, readError ) => window.seen.push( { wishlist: settings.shortcuts.wishlist.label, readError } ) );
	} );
	await expect.poll( () => page.evaluate( () => window.seen ) ).toEqual( [ { wishlist: 'W', readError: 'Storage read failed' } ] );

	// Once a read works again, the next change hands over yours, with no error. A real change: like the browser,
	// writing the same value again announces nothing.
	await page.evaluate( ( changed ) =>
	{
		window.__failReads = false;
		browser.storage.sync.set( { settings: changed } );
	}, SettingsWith( { shortcuts: { wishlist: Key( 'Y' ) } } ) );
	await expect.poll( () => page.evaluate( () => window.seen.at( -1 ) ) ).toEqual( { wishlist: 'Y', readError: '' } );
} );

// "Turn sync off in this browser" can only fail when sync is already off, so the page needs to know whether it is
test( 'when only the settings can\'t be read, watch still says whether sync is on', async() =>
{
	const page = await OpenStore( { local: { syncSettings: false, settings: MINE } } );

	await page.evaluate( () =>
	{
		window.__failKeys = [ 'settings' ];
		window.seen = [];
		SettingsStore.watch( ( settings, syncOn, readError ) => window.seen.push( { syncOn, readError } ) );
	} );
	await expect.poll( () => page.evaluate( () => window.seen ) ).toEqual( [ { syncOn: false, readError: 'Storage read failed' } ] );
} );

test( 'when even the sync switch can\'t be read, watch says it doesn\'t know whether sync is on', async() =>
{
	const page = await OpenStore( { local: { syncSettings: false, settings: MINE } } );

	await page.evaluate( () =>
	{
		window.__failReads = 'local';
		window.seen = [];
		SettingsStore.watch( ( settings, syncOn, readError ) => window.seen.push( { syncOn, readError } ) );
	} );
	await expect.poll( () => page.evaluate( () => window.seen ) ).toEqual( [ { syncOn: null, readError: 'Storage read failed' } ] );
} );

test( 'watch ends on the newest settings when reads finish out of order', async() =>
{
	const page = await OpenStore( { sync: { settings: SettingsWith() } } );

	await page.evaluate( () =>
	{
		window.seen = [];
		SettingsStore.watch( ( settings ) => window.seen.push( settings.shortcuts.wishlist.label ) );
	} );
	await expect.poll( () => page.evaluate( () => window.seen ) ).toEqual( [ 'W' ] );

	// The first read is counted a moment after it's handed over. Counting it below would let the check finish before A
	// has had its chance to show up.
	await expect.poll( () => page.evaluate( () => window.__settingsReads ) ).toBe( 1 );

	// Two quick changes. Each refresh reads twice (is sync on? then the settings). The first refresh's settings read
	// sees A but answers late; the second change comes while it waits, and its refresh sees B and answers first.
	// A must not win.
	await page.evaluate( async( [ a, b ] ) =>
	{
		window.__readsBefore = window.__settingsReads;
		window.__readDelays = [ 0, 150 ];
		await browser.storage.sync.set( { settings: a } );

		// Until the first refresh has read A and is waiting on its slow answer
		while( window.__readDelays.length )
		{
			await new Promise( ( resolve ) => setTimeout( resolve ) );
		}

		await browser.storage.sync.set( { settings: b } );
	}, [ SettingsWith( { shortcuts: { wishlist: Key( 'A' ) } } ), SettingsWith( { shortcuts: { wishlist: Key( 'B' ) } } ) ] );

	// Both refreshes have answered, the slow one last. Only then is it too late for A to show up.
	await expect.poll( () => page.evaluate( () => window.__settingsReads - window.__readsBefore ) ).toBe( 2 );
	expect( await page.evaluate( () => window.seen ) ).toEqual( [ 'W', 'B' ] );
} );

// Two switches flipped one after the other: both changes read before either wrote, and the second undid the first
test( 'two changes close together both land, one after the other', async() =>
{
	const page = await OpenStore( { sync: { settings: SettingsWith() } } );

	await page.evaluate( () =>
	{
		// Each change reads twice: is sync on? then the settings. If both changes read at once, the first one's settings
		// read is the third read, and answers late, so the second change would write first and then be written over.
		window.__readDelays = [ 0, 0, 150, 0 ];
		window.done = Promise.all( [
			SettingsStore.update( ( s ) => { s.storeInBackground = false; } ),
			SettingsStore.update( ( s ) => { s.steamStorePages = false; } ),
		] );
	} );

	await page.evaluate( () => window.done );
	expect( ( await Stored( page ) ).sync.settings ).toMatchObject( { storeInBackground: false, steamStorePages: false } );
} );

test( 'a change that fails doesn\'t stop the next one', async() =>
{
	const page = await OpenStore( { sync: { settings: SettingsWith() } } );

	const results = await page.evaluate( async() =>
	{
		window.__failReads = true;
		const first = SettingsStore.update( ( s ) => { s.storeInBackground = false; } ).then( () => 'ok', () => 'failed' );
		await first;
		window.__failReads = false;
		return [ await first, await SettingsStore.update( ( s ) => { s.steamStorePages = false; } ) ];
	} );

	expect( results ).toEqual( [ 'failed', true ] );
} );

// The one check on a link before the Store shortcut opens it, in key-press.js and again in background.js
test( 'only plain https links to a game, package or bundle on the Steam store may be opened', async() =>
{
	const page = await OpenStore( {} );
	const links = [
		'https://store.steampowered.com/app/730/', 'https://store.steampowered.com/app/730/?l=polish', 'HTTPS://STORE.STEAMPOWERED.COM/app/730/',
		'https://store.steampowered.com/sub/54029/', 'https://store.steampowered.com/bundle/232/Valve_Complete_Pack/', 'https://store.steampowered.com/app/730',
		'https://store.steampowered.com/', 'https://store.steampowered.com/account/', 'https://store.steampowered.com/login/?redir=app/730',
		'https://store.steampowered.com/search/?term=app', 'https://store.steampowered.com/apps/730/', 'https://store.steampowered.com/app/',
		'https://store.steampowered.com/app/abc/', 'https://store.steampowered.com/cart/app/730/',
		'https://store.steampowered.com.evil.com/app/730/', 'https://store.steampowered.com@evil.com/app/730/', 'https://evil.com\\@store.steampowered.com/',
		'https://user:pw@store.steampowered.com/app/730/', 'https://user@store.steampowered.com/', 'https://store.steampowered.com:8443/app/730/',
		'http://store.steampowered.com/app/730/', 'javascript:alert(1)', 'data:text/html,hi', 'https://store.steampowered.com./app/730/',
		'https://store.steampоwered.com/app/730/', 'store.steampowered.com/app/730/', '', null, undefined, {},
	];

	const allowed = await page.evaluate( ( links ) => links.map( ( link ) => IsSteamStoreLink( link ) ), links );

	expect( allowed ).toEqual( [ true, true, true, true, true, true, ...Array( links.length - 6 ).fill( false ) ] );
} );

test.describe( 'what was stored, made into settings', () =>
{
	test( 'a stored cooldown that is not a number, is out of range or off a step is made into one the slider can show', async() =>
	{
		const page = await OpenStore( {} );

		const stored = await page.evaluate( () => [ 750, 10, 99999, 777, '300', NaN, undefined ]
			.map( ( steamCooldownMs ) => NormalizeSettings( { steamCooldownMs } ).steamCooldownMs ) );

		expect( stored ).toEqual( [ 750, 250, 2000, 800, 500, 500, 500 ] );
	} );

	test( 'a switch that is not true or false keeps its default', async() =>
	{
		const page = await OpenStore( {} );

		expect( await page.evaluate( () => NormalizeSettings( { storeInBackground: 'no', steamStorePages: false } ) ) ).toMatchObject( { storeInBackground: true, steamStorePages: false } );
	} );

	// Settings that come through sync can be anything, so a shortcut is rebuilt from the six fields it has and a
	// made-up one that's far too long keeps its default
	test( 'a synced shortcut keeps only its own six fields, and one with a huge key name or label keeps its default', async() =>
	{
		const page = await OpenStore( {} );
		const shortcuts = ( id, shortcut ) => page.evaluate( ( [ id, shortcut ] ) => NormalizeSettings( { shortcuts: { [ id ]: shortcut } } ).shortcuts[ id ], [ id, shortcut ] );
		const wishlist = { code: 'KeyZ', label: 'Z', ctrl: false, alt: false, shift: false, meta: false };

		expect( await shortcuts( 'wishlist', { ...wishlist, extra: 'x'.repeat( 1000 ), __proto__: { bad: true } } ) ).toEqual( wishlist );
		expect( await shortcuts( 'wishlist', { ...wishlist, label: 'x'.repeat( 1_000_000 ) } ) ).toMatchObject( { code: 'KeyW' } );
		expect( await shortcuts( 'wishlist', { ...wishlist, code: 'K'.repeat( 33 ) } ) ).toMatchObject( { code: 'KeyW' } );
		expect( await shortcuts( 'wishlist', null ) ).toBe( null );
	} );

	// The label goes into the bug report people paste into issues, so a line break in it could fake a line there
	test( 'a synced shortcut with a line break or control character in its key name or label keeps its default', async() =>
	{
		const page = await OpenStore( {} );
		const shortcuts = ( id, shortcut ) => page.evaluate( ( [ id, shortcut ] ) => NormalizeSettings( { shortcuts: { [ id ]: shortcut } } ).shortcuts[ id ], [ id, shortcut ] );
		const wishlist = { code: 'KeyZ', label: 'Z', ctrl: false, alt: false, shift: false, meta: false };

		for( const bad of [ 'Z\nBug report line', 'Z\r', 'Z\u2028x', 'Z\u0000', 'Z\u007f' ] )
		{
			expect( await shortcuts( 'wishlist', { ...wishlist, label: bad } ), JSON.stringify( bad ) ).toMatchObject( { code: 'KeyW' } );
			expect( await shortcuts( 'wishlist', { ...wishlist, code: bad } ), JSON.stringify( bad ) ).toMatchObject( { code: 'KeyW' } );
		}

		// Real labels, with spaces, symbols and accents, are fine
		expect( await shortcuts( 'wishlist', { ...wishlist, label: 'Ctrl + Ä' } ) ).toMatchObject( { label: 'Ctrl + Ä' } );
	} );

	// The label is drawn on the key, so it has to show something, and not hide characters that make it look like another key
	test( 'a synced shortcut whose label is blank or has invisible characters keeps its default', async() =>
	{
		const page = await OpenStore( {} );
		const shortcuts = ( id, shortcut ) => page.evaluate( ( [ id, shortcut ] ) => NormalizeSettings( { shortcuts: { [ id ]: shortcut } } ).shortcuts[ id ], [ id, shortcut ] );
		const wishlist = { code: 'KeyZ', label: 'Z', ctrl: false, alt: false, shift: false, meta: false };

		for( const bad of [ '', '   ', 'Z\u200B', '\u202EZ', '\u2066Z\u2069', '\uFEFF' ] )
		{
			expect( await shortcuts( 'wishlist', { ...wishlist, label: bad } ), JSON.stringify( bad ) ).toMatchObject( { code: 'KeyW' } );
		}
	} );

	// None of these can come from the recorder: modifiers alone wait for another key, and Escape, Backspace and Delete
	// alone cancel or turn the shortcut off
	test( 'a synced shortcut on a modifier key, or on a bare Escape, Backspace or Delete, keeps its default', async() =>
	{
		const page = await OpenStore( {} );
		const shortcuts = ( id, shortcut ) => page.evaluate( ( [ id, shortcut ] ) => NormalizeSettings( { shortcuts: { [ id ]: shortcut } } ).shortcuts[ id ], [ id, shortcut ] );
		const plain = { ctrl: false, alt: false, shift: false, meta: false };

		for( const code of [ 'ShiftLeft', 'ControlRight', 'AltRight', 'MetaLeft', 'OSLeft', 'CapsLock', 'Fn', 'Escape', 'Backspace', 'Delete' ] )
		{
			expect( await shortcuts( 'wishlist', { ...plain, code, label: code } ), code ).toMatchObject( { code: 'KeyW' } );
			expect( await shortcuts( 'wishlist', { ...plain, ctrl: true, code: 'ShiftLeft', label: 'Shift' } ), 'with a modifier too' ).toMatchObject( { code: 'KeyW' } );
		}

		// With a modifier, Escape and the others are ordinary keys the recorder does save
		expect( await shortcuts( 'wishlist', { ...plain, shift: true, code: 'Escape', label: 'Escape' } ) ).toMatchObject( { code: 'Escape', shift: true } );
	} );

	// Only the stored object's own shortcuts count, not ones it gets from somewhere up its prototype chain
	test( 'a shortcut the stored shortcuts only inherit keeps its default', async() =>
	{
		const page = await OpenStore( {} );

		const wishlist = await page.evaluate( () =>
		{
			const inherited = Object.create( { wishlist: { code: 'KeyZ', label: 'Z', ctrl: false, alt: false, shift: false, meta: false } } );
			return NormalizeSettings( { shortcuts: inherited } ).shortcuts.wishlist;
		} );

		expect( wishlist ).toMatchObject( { code: 'KeyW', label: 'W' } );
	} );

	// Otherwise turning sync on could ask "which settings?" over a slider neither side uses
	test( 'sync ignores a different cooldown while "Change the cooldown" is off on both sides, and not otherwise', async() =>
	{
		const page = await OpenStore( {} );

		const same = await page.evaluate( () => [
			SameSettings( { customCooldown: false, steamCooldownMs: 800 }, { customCooldown: false, steamCooldownMs: 1500 } ),
			SameSettings( { customCooldown: true, steamCooldownMs: 800 }, { customCooldown: false, steamCooldownMs: 1500 } ),
			SameSettings( { customCooldown: true, steamCooldownMs: 800 }, { customCooldown: true, steamCooldownMs: 1500 } ),
			SameSettings( { customCooldown: true, steamCooldownMs: 800 }, { customCooldown: true, steamCooldownMs: 800 } ),
		] );

		expect( same ).toEqual( [ true, false, false, true ] );
	} );
} );
