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

test.describe( 'settings that couldn\'t be read', () =>
{
	const Unreadable = { type: 'stored', syncOn: true, readError: 'Storage read failed' };
	const Key = ( code ) => ( { type: 'keydown', code, key: code.slice( -1 ).toLowerCase(), repeat: false, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false } );

	test( 'nothing can be changed: no recording, no turning off, no sync, no Reset', async( { page } ) =>
	{
		const { state, effects } = await Feed( page, [ Unreadable, { type: 'click', id: 'wishlist' }, { type: 'clear', id: 'wishlist' }, On, { type: 'reset-click' } ] );

		expect( state.unreadable ).toBe( 'Storage read failed' );
		expect( state.recorder.waiting ).toBeFalsy();
		expect( state.resetArmed ).toBe( false );
		expect( effects ).toEqual( [] );
	} );

	test( 'the switches and the slider are locked too, but the bug report details can still be copied and cleared', async( { page } ) =>
	{
		const { effects } = await Feed( page, [ Unreadable, { type: 'set', id: 'storeInBackground', value: false }, { type: 'set', id: 'steamCooldownMs', value: 800 }, { type: 'details-copy' }, { type: 'details-clear' } ] );

		expect( effects ).toEqual( [ { copyDetails: true }, { clearDetails: true } ] );
	} );

	test( 'a failed read also stops a recording that was going on', async( { page } ) =>
	{
		const { state } = await Feed( page, [ { type: 'click', id: 'wishlist' }, Unreadable, Key( 'KeyG' ) ] );

		expect( state.recorder.waiting ).toBeFalsy();
	} );

	test( 'the next read that works lets everything go again', async( { page } ) =>
	{
		const { state, effects } = await Feed( page, [ Unreadable, { type: 'stored', syncOn: false, readError: '' }, { type: 'clear', id: 'wishlist' } ] );

		expect( state.unreadable ).toBe( '' );
		expect( effects ).toContainEqual( { turnOff: 'wishlist' } );
	} );
} );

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

		expect( effects.at( -1 ) ).toEqual( { status: "Couldn't change sync: Storage read failed", error: true } );
		expect( state ).toMatchObject( { switchOn: false, syncBusy: false } );
	} );
} );

test.describe( 'Reset', () =>
{
	test( 'the first click only asks, the second resets', async( { page } ) =>
	{
		const once = await Feed( page, [ { type: 'reset-click' } ] );
		// The first click also says what it's waiting for, so a screen reader user knows
		expect( once.effects ).toEqual( [ { armReset: 4000 }, { status: 'Click Reset again within 4 seconds to put back the default shortcuts and settings' } ] );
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
			{ status: "Couldn't save: Storage read failed", error: true },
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

		expect( effects ).toEqual( [ { status: 'Press the new shortcut for Wishlist, or Esc to cancel' }, { status: 'Q is already used by Store. Pick another key.', spokenOnly: true } ] );
		expect( view.wishlist.error ).toBe( 'Q is already used by Store. Pick another key.' );
	} );

	test( 'starting to record says what to do, and the message goes when recording stops', async( { page } ) =>
	{
		const { effects } = await FeedAll( page, [ { type: 'click', id: 'ignore', byKeyboard: false }, Key( 'Escape', 'Escape' ) ] );

		expect( effects ).toEqual( [ { status: 'Press the new shortcut for Ignore, or Esc to cancel' }, { status: '' } ] );
	} );

	test( 'a switch or the cooldown slider is saved through the page too', async( { page } ) =>
	{
		const { effects } = await FeedAll( page, [ { type: 'set', id: 'storeInBackground', value: false }, { type: 'set', id: 'steamCooldownMs', value: 800 } ] );

		expect( effects ).toEqual( [ { set: { id: 'storeInBackground', value: false } }, { set: { id: 'steamCooldownMs', value: 800 } } ] );
	} );

	test( 'a key saved with a warning says the warning along with "Saved"', async( { page } ) =>
	{
		const { effects } = await FeedAll( page, [
			{ type: 'click', id: 'follow', byKeyboard: false },
			Key( 'KeyF', 'f', { ctrlKey: true } ),
			{ type: 'saved', written: true },
		] );

		expect( effects.slice( 0, 3 ) ).toMatchObject( [ { status: 'Press the new shortcut for Follow, or Esc to cancel' }, { status: '' }, { save: 'follow', shortcut: { code: 'KeyF', ctrl: true } } ] );
		expect( effects[ 3 ] ).toEqual( { status: 'Saved. Ctrl + F is also the browser\'s shortcut to find in the page. On SteamDB popups and the Steam store, it will do Follow instead.' } );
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
		expect( view.follow ).toMatchObject( { text: 'Ctrl + …', label: 'Follow: press the new shortcut, or Esc to cancel', recording: true, canClear: false } );
	} );
} );

test( 'the About tab\'s buttons say what happened, and a blocked copy is an error that stays', async( { page } ) =>
{
	expect( ( await Feed( page, [ { type: 'details-copy' } ] ) ).effects ).toEqual( [ { copyDetails: true } ] );
	expect( ( await Feed( page, [ { type: 'details-clear' } ] ) ).effects ).toEqual( [ { clearDetails: true } ] );
	expect( ( await Feed( page, [ { type: 'details-clear-failed', message: 'Storage write failed' } ] ) ).effects ).toEqual( [ { status: 'Couldn\'t clear the key presses: Storage write failed', error: true } ] );
	expect( ( await Feed( page, [ { type: 'details-failed', message: 'Storage read failed' } ] ) ).effects ).toEqual( [ { status: 'Couldn\'t gather the details: Storage read failed', error: true } ] );
	expect( ( await Feed( page, [ { type: 'details-copied' } ] ) ).effects ).toEqual( [ { status: 'Copied. Paste it into your bug report.' } ] );
	expect( ( await Feed( page, [ { type: 'details-copy-blocked' } ] ) ).effects[ 0 ] ).toMatchObject( { error: true } );
	expect( ( await Feed( page, [ { type: 'details-cleared' } ] ) ).effects ).toEqual( [ { status: 'Cleared the key presses' } ] );
} );

test.describe( 'the switches and the cooldown slider', () =>
{
	test( 'the slider shows only while "Change the cooldown" is on, with its number in words', async( { page } ) =>
	{
		const views = await page.evaluate( () => [
			SettingsView( SETTINGS_PAGE_START, NormalizeSettings( {} ) ),
			SettingsView( SETTINGS_PAGE_START, NormalizeSettings( { customCooldown: true, steamCooldownMs: 1500 } ) ),
		] );

		expect( views[ 0 ] ).toEqual( {
			switches: {
				storeInBackground: { checked: true, disabled: false },
				steamStorePages: { checked: true, disabled: false },
				customCooldown: { checked: false, disabled: false },
			},
			cooldown: { hidden: true, disabled: false, value: 500, text: '0.5 seconds' },
		} );
		expect( views[ 1 ].cooldown ).toEqual( { hidden: false, disabled: false, value: 1500, text: '1.5 seconds' } );
	} );

	test( 'everything is locked while the settings couldn\'t be read', async( { page } ) =>
	{
		const view = await page.evaluate( () =>
		{
			const { state } = SettingsPage( SETTINGS_PAGE_START, { type: 'stored', syncOn: false, readError: 'Storage read failed' } );
			return SettingsView( state, NormalizeSettings( { customCooldown: true } ) );
		} );

		expect( Object.values( view.switches ).every( ( { disabled } ) => disabled ) ).toBe( true );
		expect( view.cooldown.disabled ).toBe( true );
	} );

	test( 'times are written one way everywhere: 0.5 seconds, 1 second, and 1-second before a noun', async( { page } ) =>
	{
		expect( await page.evaluate( () => [ SecondsText( 500 ), SecondsText( 1000 ), SecondsText( 250 ), SecondsText( 1000, true ), SecondsText( 500, true ) ] ) )
			.toEqual( [ '0.5 seconds', '1 second', '0.25 seconds', '1-second', '0.5-second' ] );
	} );
} );
