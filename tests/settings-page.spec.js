// @ts-check
'use strict';

// SettingsPage from settings-page.js, fed lists of events on a blank page. No settings page, no real timers:
// each test says what happened and checks the state and the effects options.js would carry out.

const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { BUILT } = require( './helpers' );

test.beforeEach( async( { page } ) =>
{
	await page.route( 'https://extension.test/', ( route ) => route.fulfill( { contentType: 'text/html', body: '<!doctype html><title>test</title>' } ) );
	await page.goto( 'https://extension.test/' );
	await page.addScriptTag( { path: path.join( BUILT, 'shared.js' ) } );
	await page.addScriptTag( { path: path.join( BUILT, 'settings-page.js' ) } );
} );

/** Runs the events from the start (sync off, as reported by the store) and collects every effect */
const Feed = ( page, events ) => page.evaluate( ( events ) =>
{
	let { state } = SettingsPage( SETTINGS_PAGE_START, { type: 'stored', syncOn: false } );
	const effects = [];

	for( const event of events )
	{
		const result = SettingsPage( state, event );
		state = result.state;
		effects.push( ...result.effects );
	}

	return { state, effects };
}, events );

const On = { type: 'sync-switch', on: true };
const Off = { type: 'sync-switch', on: false };
const Done = ( result, extra = {} ) => ( { type: 'sync-done', on: true, result, ...extra } );

test.describe( 'the sync switch', () =>
{
	test( 'turning it on asks the store, and says so when it worked', async( { page } ) =>
	{
		const { state, effects } = await Feed( page, [ On, Done( 'uploaded' ) ] );

		expect( effects ).toEqual( [ { setSync: { on: true } }, { status: 'Sync turned on' } ] );
		expect( state ).toMatchObject( { switchOn: true, syncBusy: false, asking: false } );
	} );

	test( 'different settings on both sides: it asks, with the switch on, and focus on the first answer', async( { page } ) =>
	{
		const { state, effects } = await Feed( page, [ On, Done( 'conflict' ) ] );

		expect( effects.at( -1 ) ).toEqual( { focus: 'sync-keep-this' } );
		expect( state ).toMatchObject( { switchOn: true, asking: true, syncBusy: false } );

		// The store reporting "sync is still off" meanwhile doesn't flip the switch back while asking
		expect( ( await Feed( page, [ On, Done( 'conflict' ), { type: 'stored', syncOn: false } ] ) ).state.switchOn ).toBe( true );
	} );

	test( 'answering the question turns sync on that way, and puts focus back on the switch', async( { page } ) =>
	{
		const { state, effects } = await Feed( page, [ On, Done( 'conflict' ), { type: 'sync-answer', keep: 'synced' }, Done( 'adopted', { keep: 'synced' } ) ] );

		expect( effects.slice( 2 ) ).toEqual( [
			{ setSync: { on: true, keep: 'synced' } },
			{ status: 'Sync turned on, using the synced settings' },
			{ focus: 'sync-settings' },
		] );
		expect( state ).toMatchObject( { switchOn: true, asking: false } );
	} );

	test( 'switching it off again while asking just stops asking, nothing is changed', async( { page } ) =>
	{
		const { state, effects } = await Feed( page, [ On, Done( 'conflict' ), Off ] );

		expect( effects.filter( ( effect ) => 'setSync' in effect ) ).toHaveLength( 1 );
		expect( state ).toMatchObject( { switchOn: false, asking: false } );
	} );

	test( 'flicking it while a change is running is ignored, so only one runs at a time', async( { page } ) =>
	{
		const { state, effects } = await Feed( page, [ On, Off ] );

		expect( effects ).toEqual( [ { setSync: { on: true } } ] );
		expect( state ).toMatchObject( { switchOn: true, syncBusy: true } );
	} );

	test( 'when it fails, the switch goes back and the reason is shown', async( { page } ) =>
	{
		const { state, effects } = await Feed( page, [ On, { type: 'sync-failed', on: true, message: 'Storage read failed' } ] );

		expect( effects.at( -1 ) ).toEqual( { status: 'Could not change sync: Storage read failed', error: true } );
		expect( state ).toMatchObject( { switchOn: false, syncBusy: false } );
	} );
} );

test.describe( 'Reset', () =>
{
	test( 'the first click only asks, the second resets', async( { page } ) =>
	{
		const once = await Feed( page, [ { type: 'reset-click' } ] );
		// The first click also says what it's waiting for, so a screen reader user knows
		expect( once.effects ).toEqual( [ { armReset: 4000 }, { status: 'Click Reset again within 4 seconds to reset everything' } ] );
		expect( once.state.resetArmed ).toBe( true );

		const twice = await Feed( page, [ { type: 'reset-click' }, { type: 'reset-click' } ] );
		expect( twice.effects.at( -1 ) ).toEqual( { reset: true } );
		expect( twice.state.resetArmed ).toBe( false );
	} );

	test( 'waiting too long or clicking elsewhere starts over', async( { page } ) =>
	{
		for( const end of [ 'reset-timeout', 'reset-blur' ] )
		{
			const { state, effects } = await Feed( page, [ { type: 'reset-click' }, { type: end }, { type: 'reset-click' } ] );

			expect( effects.filter( ( effect ) => 'reset' in effect ), end ).toEqual( [] );
			expect( state.resetArmed, end ).toBe( true );
		}
	} );
} );

test.describe( 'saving', () =>
{
	test( '"Saved" only when something was saved', async( { page } ) =>
	{
		expect( ( await Feed( page, [ { type: 'saved', written: true } ] ) ).effects ).toEqual( [ { status: 'Saved' } ] );
		expect( ( await Feed( page, [ { type: 'saved', written: false } ] ) ).effects ).toEqual( [] );
	} );

	test( 'a failed save puts the stored settings back on screen and says why', async( { page } ) =>
	{
		expect( ( await Feed( page, [ { type: 'save-failed', message: 'Storage read failed' } ] ) ).effects ).toEqual( [
			{ putBack: true },
			{ status: 'Could not save: Storage read failed', error: true },
		] );
	} );
} );

test.describe( 'with the key recorder', () =>
{
	/** Runs page and recorder events from the start with the default settings, and collects every effect */
	const FeedAll = ( page, events ) => page.evaluate( ( events ) =>
	{
		let state = SETTINGS_PAGE_START;
		const effects = [];

		for( const event of events )
		{
			const result = SettingsPage( state, event, DEFAULT_SETTINGS );
			state = result.state;
			effects.push( ...result.effects );
		}

		return { state, effects, view: RowView( state, DEFAULT_SETTINGS, { mac: false, windows: true, linux: false, firefox: false } ) };
	}, events );

	const Key = ( code, key = code.replace( /^Key/, '' ).toLowerCase(), modifiers = {} ) =>
		( { type: 'keydown', code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...modifiers } );

	test( 'a refused key is said out loud through the status line, and shown on its row', async( { page } ) =>
	{
		const { effects, view } = await FeedAll( page, [ { type: 'click', id: 'wishlist', byKeyboard: false }, Key( 'KeyQ' ) ] );

		expect( effects ).toEqual( [ { status: 'Q is already used by Store. Pick another key.' } ] );
		expect( view.wishlist.error ).toBe( 'Q is already used by Store. Pick another key.' );
	} );

	test( 'a key saved with a warning says the warning along with "Saved"', async( { page } ) =>
	{
		const { effects } = await FeedAll( page, [
			{ type: 'click', id: 'follow', byKeyboard: false },
			Key( 'KeyF', 'f', { ctrlKey: true } ),
			{ type: 'saved', written: true },
		] );

		expect( effects[ 0 ] ).toMatchObject( { save: 'follow', shortcut: { code: 'KeyF', ctrl: true } } );
		expect( effects[ 1 ] ).toEqual( { status: 'Saved. Ctrl + F is also the browser\'s shortcut to find in the page. On SteamDB popups and the Steam store, it will do Follow instead.' } );
	} );

	test( 'the × button turns the shortcut off and clears an old refusal on its row', async( { page } ) =>
	{
		const { state, effects } = await FeedAll( page, [
			{ type: 'click', id: 'wishlist', byKeyboard: false }, Key( 'KeyQ' ), { type: 'keyup', code: 'KeyQ', key: 'q', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
			{ type: 'clear', id: 'wishlist' },
		] );

		// The × hides once the shortcut is off, so focus moves to the row's key
		expect( effects.slice( -2 ) ).toEqual( [ { turnOff: 'wishlist' }, { focus: 'key-wishlist' } ] );
		expect( state.recorder.refused.wishlist ).toBe( '' );
	} );

	test( 'Reset stops recording and clears every refusal', async( { page } ) =>
	{
		const { state } = await FeedAll( page, [
			{ type: 'click', id: 'wishlist', byKeyboard: false }, Key( 'KeyQ' ),
			{ type: 'click', id: 'follow', byKeyboard: false },
			{ type: 'reset-click' }, { type: 'reset-click' },
		] );

		expect( state.recorder ).toEqual( await page.evaluate( () => RECORDER_START ) );
	} );

	test( 'each row says what it is and what clicking does, and what it shows while waiting for a key', async( { page } ) =>
	{
		const { view } = await FeedAll( page, [
			{ type: 'click', id: 'follow', byKeyboard: false },
			Key( 'ControlLeft', 'Control', { ctrlKey: true } ),
		] );

		expect( view.store ).toEqual( { text: 'Q', label: 'Store shortcut: Q. Click to change', recording: false, off: false, canClear: true, error: '', warning: '' } );
		expect( view.follow ).toMatchObject( { text: 'Ctrl + …', label: 'Follow: press the new shortcut, or Escape to cancel', recording: true, canClear: false } );
	} );
} );

test( 'the bug report details say the version, browser, OS, every shortcut with its verdict, the options and the last presses', async( { page } ) =>
{
	const text = await page.evaluate( () =>
	{
		const settings = JSON.parse( JSON.stringify( DEFAULT_SETTINGS ) );
		settings.shortcuts.follow = { code: 'KeyT', label: 'T', ctrl: true, alt: false, shift: false, meta: false };
		settings.shortcuts.ignoreElsewhere = null;
		settings.steamStorePages = false;

		return BugReportDetails( {
			version: '1.8.0',
			userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
			platform: { mac: false, windows: true, linux: false, firefox: false },
			syncOn: true,
			settings,
			recent: [ { time: '2026-12-01T10:20:30.000Z', site: 'steam', action: 'wishlist', result: 'page-unavailable' } ],
		} );
	} );

	expect( text ).toBe( [
		'Popup Hotkeys for SteamDB 1.8.0',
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
		'Last key presses:',
		'  2026-12-01 10:20:30 steam wishlist: page-unavailable',
	].join( '\n' ) );
} );

test( 'the details say so when there are no key presses yet, and know Firefox on a Mac', async( { page } ) =>
{
	const text = await page.evaluate( () => BugReportDetails( {
		version: '1.8.0',
		userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:140.0) Gecko/20100101 Firefox/140.0',
		platform: { mac: true, windows: false, linux: false, firefox: true },
		syncOn: false,
		settings: DEFAULT_SETTINGS,
		recent: [],
	} ) );

	expect( text ).toContain( 'Browser: Firefox 140 on Mac\nSync: off' );
	expect( text ).toMatch( /Last key presses:\n {2}\(none yet\)$/ );
} );

test( 'the About tab\'s buttons say what happened, and a blocked copy is an error that stays', async( { page } ) =>
{
	expect( ( await Feed( page, [ { type: 'details-copied' } ] ) ).effects ).toEqual( [ { status: 'Copied. Paste it into your bug report.' } ] );
	expect( ( await Feed( page, [ { type: 'details-copy-blocked' } ] ) ).effects[ 0 ] ).toMatchObject( { error: true } );
	expect( ( await Feed( page, [ { type: 'details-cleared' } ] ) ).effects ).toEqual( [ { status: 'Cleared the key presses' } ] );
} );
