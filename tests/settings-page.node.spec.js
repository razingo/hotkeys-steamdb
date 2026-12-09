// @ts-check
'use strict';

// SettingsPage from settings-page.js, fed lists of events in Node. No settings page, no real timers:
// each test says what happened and checks the state and the effects options.js would carry out.

const { test, expect } = require( '@playwright/test' );
const { NodePage, Read } = require( './helpers' );

/** The scripts, fresh for each test, run in Node with a page-like evaluate (helpers.js) */
let page;
test.beforeEach( () =>
{
	page = NodePage( [ 'shared.js', 'rulebook.js', 'key-recorder.js', 'settings-page.js' ] );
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

	test( 'nothing can be changed: no recording, no turning off, no sync, no Reset', async() =>
	{
		const { state, effects } = await Feed( page, [ Unreadable, { type: 'click', id: 'wishlist' }, { type: 'clear', id: 'wishlist' }, On, { type: 'reset-click' } ] );

		expect( state.unreadable ).toBe( 'Storage read failed' );
		expect( state.recorder.waiting ).toBeFalsy();
		expect( state.resetArmed ).toBe( false );
		expect( effects ).toEqual( [] );
	} );

	test( 'the switches and the slider are locked too, but the bug report details can still be copied and cleared', async() =>
	{
		const { effects } = await Feed( page, [ Unreadable, { type: 'set', id: 'storeInBackground', value: false }, { type: 'set', id: 'steamCooldownMs', value: 800 }, { type: 'details-copy' }, { type: 'details-clear' } ] );

		expect( effects ).toEqual( [ { copyDetails: true }, { clearDetails: true } ] );
	} );

	test( 'a failed read also stops a recording that was going on', async() =>
	{
		const { state } = await Feed( page, [ { type: 'click', id: 'wishlist' }, Unreadable, Key( 'KeyG' ) ] );

		expect( state.recorder.waiting ).toBeFalsy();
	} );

	test( 'a slider that was moved but not saved yet is dropped, and letting go of it saves nothing', async() =>
	{
		const { state, effects } = await Feed( page, [ { type: 'slider-input', id: 'steamCooldownMs', value: 800 }, Unreadable, { type: 'slider-release', id: 'steamCooldownMs' }, { type: 'slider-timeout', id: 'steamCooldownMs' } ] );

		expect( state.sliders ).toEqual( {} );
		expect( effects.filter( ( effect ) => 'change' in effect ) ).toEqual( [] );
		expect( effects ).toContainEqual( { clearSlider: 'steamCooldownMs' } );
	} );

	// The list of events that locking blocks is kept by hand, so a new kind of event could be forgotten. This feeds every
	// kind the page has to a locked page and checks none of them asks for anything to be changed or timed.
	test( 'every kind of event the page gets is either blocked while locked or changes nothing', async() =>
	{
		const source = Read( 'settings-page.js' );
		const listed = source.slice( source.indexOf( '@typedef {RecorderEvent |' ), source.indexOf( '} SettingsPageEvent' ) );
		const types = [ 'click', 'blur', 'keydown', 'keyup', ...[ ...listed.matchAll( /type: '([a-z-]+)'/g ) ].map( ( match ) => match[ 1 ] ) ];
		const key = { key: 'g', code: 'KeyG', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
		const samples = {
			click: { id: 'wishlist', byKeyboard: false }, blur: { id: 'wishlist' }, keydown: key, keyup: key, clear: { id: 'wishlist' },
			stored: { syncOn: true, readError: 'Storage read failed' }, 'sync-switch': { on: true }, 'sync-answer': { keep: 'this' },
			'sync-done': { on: true, result: 'uploaded' }, 'sync-failed': { on: true, message: 'No' }, 'reset-click': {}, 'reset-timeout': {},
			'reset-blur': {}, saved: { written: true }, 'save-failed': { message: 'No' }, set: { id: 'steamCooldownMs', value: 800 },
			'status-timeout': {}, pointer: {}, 'slider-input': { id: 'steamCooldownMs', value: 800 }, 'slider-release': { id: 'steamCooldownMs' },
			'slider-timeout': { id: 'steamCooldownMs' }, 'details-copy': {}, 'details-copied': {}, 'details-copy-blocked': {},
			'details-failed': { message: 'No' }, 'details-clear': {}, 'details-cleared': {}, 'details-clear-failed': { message: 'No' },
			'use-defaults': {}, 'defaults-done': {}, 'defaults-failed': { message: 'No' },
		};

		expect( types.filter( ( type ) => !( type in samples ) ), 'a new kind of event needs a sample here' ).toEqual( [] );

		const asked = await page.evaluate( ( [ types, samples ] ) =>
		{
			const settings = NormalizeSettings( {} );
			const { state: locked } = SettingsPage( SETTINGS_PAGE_START, { type: 'stored', syncOn: false, readError: 'Storage read failed' } );

			return types.flatMap( ( type ) => SettingsPage( { ...locked, sliders: { steamCooldownMs: 800 } }, { type, ...samples[ type ] }, settings ).effects
				.filter( ( effect ) => 'change' in effect || 'setSync' in effect || 'armSlider' in effect || 'armReset' in effect )
				.map( ( effect ) => `${type}: ${Object.keys( effect )[ 0 ]}` ) );
		}, [ types, samples ] );

		expect( asked ).toEqual( [] );
	} );

	test( 'the one thing a click can still do is use the defaults in this browser, once at a time', async() =>
	{
		const { state, effects } = await Feed( page, [ Unreadable, { type: 'use-defaults' }, { type: 'use-defaults' } ] );

		expect( effects ).toEqual( [ { useDefaults: true } ] );
		expect( state.syncBusy ).toBe( true );
	} );

	test( 'turning sync off here says which settings this browser uses now and where your synced ones are, or why it couldn\'t', async() =>
	{
		const defaults = await Feed( page, [ Unreadable, { type: 'use-defaults' }, { type: 'defaults-done', start: 'defaults' } ] );
		expect( defaults.state ).toMatchObject( { syncBusy: false, switchOn: false } );
		expect( defaults.effects ).toContainEqual( { status: 'Sync turned off. This browser uses the default settings now, and your synced ones are still there for when you turn sync back on.' } );

		const own = await Feed( page, [ Unreadable, { type: 'use-defaults' }, { type: 'defaults-done', start: 'own' } ] );
		expect( own.effects ).toContainEqual( { status: 'Sync turned off. This browser uses its own earlier settings now, and your synced ones are still there for when you turn sync back on.' } );

		const failed = await Feed( page, [ Unreadable, { type: 'use-defaults' }, { type: 'defaults-failed', message: 'No' } ] );
		expect( failed.state.syncBusy ).toBe( false );
		expect( failed.effects ).toContainEqual( { status: 'Couldn\'t turn sync off in this browser: No', error: true } );
	} );

	// The button hides once the settings read again, so focus would fall to the top of the page; and while it ran it
	// was disabled, which also drops focus. The tab you were on is where you were.
	test( 'after turning sync off here, focus goes to the selected tab, or back to the button when it failed', async() =>
	{
		const done = await Feed( page, [ Unreadable, { type: 'use-defaults' }, { type: 'defaults-done', start: 'own' } ] );
		expect( done.effects ).toContainEqual( { focusSelectedTab: true } );

		const failed = await Feed( page, [ Unreadable, { type: 'use-defaults' }, { type: 'defaults-failed', message: 'No' } ] );
		expect( failed.effects ).toContainEqual( { focus: 'use-defaults' } );
	} );

	// Turning sync off can only fail when it's off already
	test( 'with sync known to be off, there\'s no button to turn it off and the message just says to reopen', async() =>
	{
		const [ off, on, unknown ] = await page.evaluate( () => [ false, true, null ].map( ( syncOn ) =>
			PageView( SettingsPage( SETTINGS_PAGE_START, { type: 'stored', syncOn, readError: 'No' } ).state ) ) );

		expect( off.useDefaults.hidden ).toBe( true );
		expect( off.unreadable ).toBe( 'Couldn\'t read your settings, so nothing here can be changed right now. Your settings weren\'t lost. Reopen this page to try again.' );

		for( const view of [ on, unknown ] )
		{
			expect( view.useDefaults.hidden ).toBe( false );
			expect( view.unreadable ).toBe( 'Couldn\'t read your settings, so nothing here can be changed right now. Your settings weren\'t lost. Reopen this page to try again, or if it keeps happening, turn sync off in this browser for now.' );
		}

		// And the button can't be used while it's hidden
		expect( ( await Feed( page, [ { type: 'stored', syncOn: false, readError: 'No' }, { type: 'use-defaults' } ] ) ).effects ).toEqual( [] );
	} );

	test( 'with the settings readable, the defaults button does nothing', async() =>
	{
		expect( ( await Feed( page, [ { type: 'use-defaults' } ] ) ).effects ).toEqual( [] );
	} );

	test( 'the next read that works lets everything go again', async() =>
	{
		const { state, effects } = await Feed( page, [ Unreadable, { type: 'stored', syncOn: false, readError: '' }, { type: 'clear', id: 'wishlist' } ] );

		expect( state.unreadable ).toBe( '' );
		expect( effects ).toContainEqual( { change: { shortcut: { id: 'wishlist', value: null } } } );
	} );
} );

test.describe( 'the sync switch', () =>
{
	test( 'turning it on asks the store, and says so when it worked', async() =>
	{
		const { state, effects } = await Feed( page, [ On, Done( 'uploaded' ) ] );

		expect( effects ).toEqual( [ { setSync: { on: true } }, { status: 'Sync turned on' }, { armStatus: 3000 } ] );
		expect( state ).toMatchObject( { switchOn: true, syncBusy: false, asking: false } );
	} );

	// Turning sync on writes to the synced storage first, so the page reads again while the flag still says off
	test( 'a re-read that still says sync is off, while the change is running, doesn\'t flip the switch back', async() =>
	{
		const during = await Feed( page, [ On, { type: 'stored', syncOn: false } ] );

		expect( during.state ).toMatchObject( { switchOn: true, syncBusy: true } );

		// The end of the change decides, and after it a read is believed again
		const after = await Feed( page, [ On, { type: 'stored', syncOn: false }, Done( 'uploaded' ) ] );
		expect( after.state ).toMatchObject( { switchOn: true, syncBusy: false } );
		expect( ( await Feed( page, [ On, Done( 'uploaded' ), { type: 'stored', syncOn: false } ] ) ).state.switchOn ).toBe( false );

		// A change that fails puts the switch back
		expect( ( await Feed( page, [ On, { type: 'stored', syncOn: false }, { type: 'sync-failed', on: true, message: 'x' } ] ) ).state.switchOn ).toBe( false );
	} );

	test( 'different settings on both sides: it asks, with the switch on, and focus on the first answer', async() =>
	{
		const { state, effects } = await Feed( page, [ On, Done( 'conflict' ) ] );

		expect( effects.at( -1 ) ).toEqual( { focus: 'sync-keep-this' } );
		expect( state ).toMatchObject( { switchOn: true, asking: true, syncBusy: false } );

		// The store reporting "sync is still off" meanwhile doesn't flip the switch back while asking
		expect( ( await Feed( page, [ On, Done( 'conflict' ), { type: 'stored', syncOn: false } ] ) ).state.switchOn ).toBe( true );
	} );

	test( 'answering the question turns sync on that way, and puts focus back on the switch', async() =>
	{
		const { state, effects } = await Feed( page, [ On, Done( 'conflict' ), { type: 'sync-answer', keep: 'synced' }, Done( 'adopted', { keep: 'synced' } ) ] );

		expect( effects.slice( 2 ) ).toEqual( [
			{ setSync: { on: true, keep: 'synced' } },
			{ status: 'Sync turned on, using the synced settings' },
			{ focus: 'sync-settings' },
			{ armStatus: 3000 },
		] );
		expect( state ).toMatchObject( { switchOn: true, asking: false } );
	} );

	test( 'switching it off again while asking just stops asking, nothing is changed', async() =>
	{
		const { state, effects } = await Feed( page, [ On, Done( 'conflict' ), Off ] );

		expect( effects.filter( ( effect ) => 'setSync' in effect ) ).toHaveLength( 1 );
		expect( state ).toMatchObject( { switchOn: false, asking: false } );
	} );

	test( 'flicking it while a change is running is ignored, so only one runs at a time', async() =>
	{
		const { state, effects } = await Feed( page, [ On, Off ] );

		expect( effects ).toEqual( [ { setSync: { on: true } } ] );
		expect( state ).toMatchObject( { switchOn: true, syncBusy: true } );
	} );

	test( 'when it fails, the switch goes back and the reason is shown', async() =>
	{
		const { state, effects } = await Feed( page, [ On, { type: 'sync-failed', on: true, message: 'Storage read failed' } ] );

		expect( effects.at( -1 ) ).toEqual( { status: "Couldn't turn sync on: Storage read failed", error: true } );
		expect( state ).toMatchObject( { switchOn: false, syncBusy: false } );
	} );

	test( 'a second click on an answer while the first is being carried out does nothing', async() =>
	{
		const { effects, state } = await Feed( page, [ On, Done( 'conflict' ), { type: 'sync-answer', keep: 'this' }, { type: 'sync-answer', keep: 'synced' } ] );

		expect( effects.filter( ( effect ) => 'setSync' in effect ).map( ( effect ) => effect.setSync.keep ).filter( Boolean ) ).toEqual( [ 'this' ] );
		expect( state.syncBusy ).toBe( true );
	} );

	test( 'the answers are locked while the change runs, and the switch gets the focus back if it fails', async() =>
	{
		const asked = await Feed( page, [ On, Done( 'conflict' ) ] );
		expect( ( await page.evaluate( ( state ) => PageView( state ), asked.state ) ).sync ).toMatchObject( { questionHidden: false, answersDisabled: false } );

		const running = await Feed( page, [ On, Done( 'conflict' ), { type: 'sync-answer', keep: 'this' } ] );
		expect( ( await page.evaluate( ( state ) => PageView( state ), running.state ) ).sync ).toMatchObject( { questionHidden: false, answersDisabled: true } );

		const failed = await Feed( page, [ On, Done( 'conflict' ), { type: 'sync-answer', keep: 'this' }, { type: 'sync-failed', on: true, message: 'Storage read failed' } ] );
		expect( failed.effects ).toContainEqual( { focus: 'sync-settings' } );
		expect( failed.effects.at( -1 ) ).toMatchObject( { error: true } );
	} );
	// The upload reached the other browsers already, so "couldn't turn sync on" alone would hide that
	test( 'when the upload worked but sync couldn\'t be turned on here, the message says so', async() =>
	{
		const { state, effects } = await Feed( page, [ On, { type: 'sync-failed', on: true, uploaded: true, message: 'Storage write failed' } ] );

		expect( state.switchOn ).toBe( false );
		expect( effects.at( -1 ) ).toEqual( { status: 'Your settings were uploaded to sync, but sync couldn\'t be turned on in this browser: Storage write failed. Try the switch again.', error: true } );
	} );

	test( 'the message says which way sync was being turned', async() =>
	{
		const { effects } = await Feed( page, [ { type: 'sync-failed', on: false, message: 'Storage read failed' } ] );

		expect( effects.at( -1 ) ).toEqual( { status: "Couldn't turn sync off: Storage read failed", error: true } );
	} );
} );

test.describe( 'a new install waiting for its synced settings', () =>
{
	const Waiting = { type: 'stored', syncOn: true, readError: '', syncWait: 'waiting' };
	const Conflict = { type: 'stored', syncOn: true, readError: '', syncWait: 'conflict' };

	test( 'while waiting, the switch is on with a note under it, which goes once the synced settings are there', async() =>
	{
		const waiting = await page.evaluate( ( event ) => PageView( SettingsPage( SETTINGS_PAGE_START, event ).state ), Waiting );
		expect( waiting.sync ).toMatchObject( { checked: true, waiting: true } );

		const { state } = await Feed( page, [ Waiting, { type: 'stored', syncOn: true, readError: '', syncWait: '' } ] );
		expect( await page.evaluate( ( state ) => PageView( state ).sync.waiting, state ) ).toBe( false );
	} );

	test( 'synced settings that arrived different are asked about with the usual question, with the switch on', async() =>
	{
		const { state, effects } = await Feed( page, [ Conflict ] );

		expect( state ).toMatchObject( { asking: true, switchOn: true } );
		// Focus isn't moved: this can come while you're doing something else on the page
		expect( effects ).toEqual( [] );
	} );

	test( 'answering it turns sync on that way, like any other time it asks', async() =>
	{
		const { effects } = await Feed( page, [ Conflict, { type: 'sync-answer', keep: 'synced' } ] );

		expect( effects ).toEqual( [ { setSync: { on: true, keep: 'synced' } } ] );
	} );

	// Nothing was changed by the page itself here: the store is waiting on the answer, so switching off has to tell it
	test( 'switching off instead of answering turns sync off, keeping this browser\'s settings', async() =>
	{
		const { state, effects } = await Feed( page, [ Conflict, Off ] );

		expect( state ).toMatchObject( { asking: false, switchOn: false, syncBusy: true } );
		expect( effects ).toEqual( [ { setSync: { on: false } } ] );
	} );
} );

test.describe( 'Reset', () =>
{
	// Enter held on Reset: every repeat is a click, but nothing is let go in between
	test( 'a key still held from the first click can\'t be the second; a fresh press or a mouse click can', async() =>
	{
		const Keyboard = { type: 'reset-click', byKeyboard: true };
		const Mouse = { type: 'reset-click', byKeyboard: false };
		const Up = { type: 'keyup', code: 'Enter', key: 'Enter', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
		const Resets = ( { effects } ) => effects.filter( ( effect ) => 'change' in effect ).length;

		const held = await Feed( page, [ Keyboard, Keyboard, Keyboard ] );
		expect( Resets( held ) ).toBe( 0 );
		expect( held.state.resetArmed ).toBe( true );

		expect( Resets( await Feed( page, [ Keyboard, Keyboard, Up, Keyboard ] ) ) ).toBe( 1 );
		expect( Resets( await Feed( page, [ Keyboard, Mouse ] ) ) ).toBe( 1 );
		expect( Resets( await Feed( page, [ Mouse, Mouse ] ) ) ).toBe( 1 );
	} );

	test( 'the first click only asks, the second resets', async() =>
	{
		const once = await Feed( page, [ { type: 'reset-click' } ] );
		// The first click also says what it's waiting for, so a screen reader user knows
		expect( once.effects ).toEqual( [ { armReset: 4000 }, { status: 'Click again within 4 seconds to put back the default shortcuts and settings', fadeMs: 4000 }, { armStatus: 4000 } ] );

			// The message says 4 seconds and the button waits 4, so the message mustn't go sooner than the button
			expect( once.effects.find( ( effect ) => 'armStatus' in effect ).armStatus ).toBe( once.effects.find( ( effect ) => 'armReset' in effect ).armReset );
		expect( once.state.resetArmed ).toBe( true );

		const twice = await Feed( page, [ { type: 'reset-click' }, { type: 'reset-click' } ] );
		expect( twice.effects.at( -1 ) ).toEqual( { change: { reset: true } } );
		expect( twice.state.resetArmed ).toBe( false );
	} );

	test( 'waiting too long or clicking elsewhere starts over', async() =>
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
	test( '"Saved" only when something was saved', async() =>
	{
		expect( ( await Feed( page, [ { type: 'saved', written: true } ] ) ).effects ).toEqual( [ { status: 'Saved' }, { armStatus: 3000 } ] );
		expect( ( await Feed( page, [ { type: 'saved', written: false } ] ) ).effects ).toEqual( [] );
	} );

	test( 'a failed save puts the stored settings back on screen and says why', async() =>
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

	test( 'a refused key is said out loud through the status line, and shown on its row', async() =>
	{
		const { effects, view } = await FeedAll( page, [ { type: 'click', id: 'wishlist', byKeyboard: false }, Key( 'KeyQ' ) ] );

		expect( effects.filter( ( effect ) => 'status' in effect ) ).toEqual( [ { status: 'Press the new shortcut for Wishlist, or Esc or Tab to cancel', stays: true }, { status: 'Q is already used by Store. Pick another key.', spokenOnly: true } ] );
		expect( view.wishlist.error ).toBe( 'Q is already used by Store. Pick another key.' );
	} );

	// It doesn't fade while the row is still waiting
	test( 'starting to record says what to do, and the message stays until recording stops', async() =>
	{
		const { effects } = await FeedAll( page, [ { type: 'click', id: 'ignore', byKeyboard: false }, Key( 'Escape', 'Escape' ) ] );

		expect( effects ).toEqual( [ { status: 'Press the new shortcut for Ignore, or Esc or Tab to cancel', stays: true }, { status: '' } ] );
	} );

	test( 'a failed read that stops recording takes its message away', async() =>
	{
		const { effects } = await FeedAll( page, [ { type: 'click', id: 'ignore', byKeyboard: false }, { type: 'stored', syncOn: true, readError: 'No' } ] );

		expect( effects.at( -1 ) ).toEqual( { status: '' } );
	} );

	test( 'a switch or the cooldown slider is saved through the page too', async() =>
	{
		const { effects } = await FeedAll( page, [ { type: 'set', id: 'storeInBackground', value: false }, { type: 'set', id: 'steamCooldownMs', value: 800 } ] );

		expect( effects ).toEqual( [ { change: { set: { id: 'storeInBackground', value: false } } }, { change: { set: { id: 'steamCooldownMs', value: 800 } } } ] );
	} );

	test( 'a key saved with a warning says the warning along with "Saved"', async() =>
	{
		const { effects } = await FeedAll( page, [
			{ type: 'click', id: 'follow', byKeyboard: false },
			Key( 'KeyF', 'f', { ctrlKey: true } ),
			{ type: 'saved', written: true },
		] );

		const said = effects.filter( ( effect ) => !( 'armStatus' in effect ) );
		expect( said.slice( 0, 3 ) ).toMatchObject( [ { status: 'Press the new shortcut for Follow, or Esc or Tab to cancel' }, { status: '' }, { change: { shortcut: { id: 'follow', value: { code: 'KeyF', ctrl: true } } } } ] );

		// The row shows the warning, so it's only added for screen readers, after "Saved"
		expect( said[ 3 ] ).toEqual( { status: 'Saved', spokenExtra: 'Ctrl + F is also the browser\'s shortcut to find in the page. On SteamDB popups and the Steam store, it does Follow instead.' } );
	} );

	test( 'the × button turns the shortcut off and clears old refusals', async() =>
	{
		const { state, effects } = await FeedAll( page, [
			{ type: 'click', id: 'wishlist', byKeyboard: false }, Key( 'KeyQ' ), { type: 'keyup', code: 'KeyQ', key: 'q', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
			{ type: 'clear', id: 'wishlist' },
		] );

		// The × hides once the shortcut is off, so focus moves to the row's key
		expect( effects.slice( -2 ) ).toEqual( [ { change: { shortcut: { id: 'wishlist', value: null } } }, { focus: 'key-wishlist' } ] );
		expect( state.recorder.refused ).toEqual( {} );
	} );

	test( 'Reset stops recording and clears every refusal', async() =>
	{
		const { state } = await FeedAll( page, [
			{ type: 'click', id: 'wishlist', byKeyboard: false }, Key( 'KeyQ' ),
			{ type: 'click', id: 'follow', byKeyboard: false },
			{ type: 'reset-click' }, { type: 'reset-click' },
		] );

		expect( state.recorder ).toEqual( await page.evaluate( () => RECORDER_START ) );
	} );

	test( 'each row says what it is and what clicking does, and what it shows while waiting for a key', async() =>
	{
		const { view } = await FeedAll( page, [
			{ type: 'click', id: 'follow', byKeyboard: false },
			Key( 'ControlLeft', 'Control', { ctrlKey: true } ),
		] );

		expect( view.store ).toEqual( { text: 'Q', label: 'Store shortcut: Q. Click to change', recording: false, off: false, canClear: true, error: '', warning: '' } );
		expect( view.follow ).toMatchObject( { text: 'Ctrl + …', label: 'Press the new shortcut for Follow, or Esc or Tab to cancel', recording: true, canClear: false } );
	} );

	// Clicking does nothing while the settings couldn't be read, so the label doesn't offer it
	test( 'while locked, a row says what it is but not "Click to change"', async() =>
	{
		const { view } = await FeedAll( page, [ { type: 'clear', id: 'ignore' }, { type: 'stored', syncOn: true, readError: 'No' } ] );

		expect( view.store.label ).toBe( 'Store shortcut: Q' );
		expect( await page.evaluate( () =>
		{
			const locked = SettingsPage( SETTINGS_PAGE_START, { type: 'stored', syncOn: true, readError: 'No' } ).state;
			return RowView( locked, { ...DEFAULT_SETTINGS, shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ignore: null } } ).ignore.label;
		} ) ).toBe( 'Ignore shortcut is off' );
	} );
} );

test( 'the About tab\'s buttons say what happened, and a blocked copy is an error that stays', async() =>
{
	expect( ( await Feed( page, [ { type: 'details-copy' } ] ) ).effects ).toEqual( [ { copyDetails: true } ] );
	expect( ( await Feed( page, [ { type: 'details-clear' } ] ) ).effects ).toEqual( [ { clearDetails: true } ] );
	expect( ( await Feed( page, [ { type: 'details-clear-failed', message: 'Storage write failed' } ] ) ).effects ).toEqual( [ { status: 'Couldn\'t clear the shortcut presses: Storage write failed', error: true } ] );
	expect( ( await Feed( page, [ { type: 'details-failed', message: 'Storage read failed' } ] ) ).effects ).toEqual( [ { status: 'Couldn\'t get the details: Storage read failed', error: true } ] );
	expect( ( await Feed( page, [ { type: 'details-copied' } ] ) ).effects ).toEqual( [ { status: 'Copied, now paste it into your bug report' }, { armStatus: 3000 } ] );
	expect( ( await Feed( page, [ { type: 'details-copy-blocked' } ] ) ).effects[ 0 ] ).toMatchObject( { error: true } );
	expect( ( await Feed( page, [ { type: 'details-cleared' } ] ) ).effects ).toEqual( [ { status: 'Cleared the shortcut presses' }, { armStatus: 3000 } ] );
} );

test.describe( 'the switches and the sliders', () =>
{
	test( 'the slider shows only while its switch is on, with its number in words and how far along it is', async() =>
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
			sliders: { steamCooldownMs: { hidden: true, disabled: false, value: 500, text: '0.5 seconds', fill: expect.closeTo( 14.29, 1 ) } },
		} );
		expect( views[ 1 ].sliders.steamCooldownMs ).toEqual( { hidden: false, disabled: false, value: 1500, text: '1.5 seconds', fill: expect.closeTo( 71.43, 1 ) } );
	} );

	test( 'everything is locked while the settings couldn\'t be read', async() =>
	{
		const view = await page.evaluate( () =>
		{
			const { state } = SettingsPage( SETTINGS_PAGE_START, { type: 'stored', syncOn: false, readError: 'Storage read failed' } );
			return SettingsView( state, NormalizeSettings( { customCooldown: true } ) );
		} );

		expect( Object.values( view.switches ).every( ( { disabled } ) => disabled ) ).toBe( true );
		expect( view.sliders.steamCooldownMs.disabled ).toBe( true );
	} );

	const Slide = ( id, value ) => ( { type: 'slider-input', id, value } );

	test( 'a slider moved and then let go saves once, straight away', async() =>
	{
		const { state, effects } = await Feed( page, [ Slide( 'steamCooldownMs', 800 ), Slide( 'steamCooldownMs', 900 ), { type: 'slider-release', id: 'steamCooldownMs' } ] );

		expect( effects ).toEqual( [
			{ armSlider: { id: 'steamCooldownMs', ms: 400 } },
			{ armSlider: { id: 'steamCooldownMs', ms: 400 } },
			{ clearSlider: 'steamCooldownMs' },
			{ change: { set: { id: 'steamCooldownMs', value: 900 } } },
		] );
		expect( state.sliders ).toEqual( {} );
	} );

	test( 'arrow keys: the save waits for the timer, and the timer after it does nothing', async() =>
	{
		const { effects } = await Feed( page, [ Slide( 'steamCooldownMs', 550 ), Slide( 'steamCooldownMs', 600 ), { type: 'slider-timeout', id: 'steamCooldownMs' }, { type: 'slider-timeout', id: 'steamCooldownMs' } ] );

		expect( effects.filter( ( effect ) => 'change' in effect ) ).toEqual( [ { change: { set: { id: 'steamCooldownMs', value: 600 } } } ] );
	} );

	test( 'moving away from a slider that was never moved saves nothing', async() =>
	{
		const { state, effects } = await Feed( page, [ { type: 'slider-release', id: 'steamCooldownMs' } ] );

		expect( effects ).toEqual( [] );
		expect( state.sliders ).toEqual( {} );
	} );

	test( 'while it\'s moved, the view shows where it is, not what\'s stored', async() =>
	{
		const view = await page.evaluate( () =>
		{
			const { state } = SettingsPage( SETTINGS_PAGE_START, { type: 'slider-input', id: 'steamCooldownMs', value: 1200 } );
			return SettingsView( state, NormalizeSettings( { customCooldown: true, steamCooldownMs: 500 } ) ).sliders.steamCooldownMs;
		} );

		expect( view ).toMatchObject( { value: 1200, text: '1.2 seconds' } );
	} );

	test( 'times are written one way everywhere: 0.5 seconds, 1 second, and 1-second before a noun', async() =>
	{
		expect( await page.evaluate( () => [ SecondsText( 500 ), SecondsText( 1000 ), SecondsText( 250 ), SecondsText( 1000, true ), SecondsText( 500, true ) ] ) )
			.toEqual( [ '0.5 seconds', '1 second', '0.25 seconds', '1-second', '0.5-second' ] );
	} );
} );

test.describe( 'the page around the shortcuts', () =>
{
	test( 'sync, Reset and the unreadable message show what the state says, locked while unreadable', async() =>
	{
		const [ fresh, armed, unreadable ] = await page.evaluate( () => [
			PageView( SETTINGS_PAGE_START ),
			PageView( SettingsPage( SETTINGS_PAGE_START, { type: 'reset-click' } ).state ),
			PageView( SettingsPage( SETTINGS_PAGE_START, { type: 'stored', syncOn: true, readError: 'No' } ).state ),
		] );

		expect( fresh ).toEqual( { locked: false, unreadable: '', useDefaults: { disabled: false, hidden: false }, sync: { checked: false, disabled: false, questionHidden: true, answersDisabled: false, waiting: false }, reset: { text: 'Reset to defaults', armed: false, disabled: false } } );
		expect( armed.reset ).toEqual( { text: 'Click again to reset', armed: true, disabled: false } );
		expect( unreadable ).toMatchObject( { locked: true, unreadable: expect.stringMatching( /^Couldn't read your settings/ ), sync: { disabled: true }, reset: { disabled: true } } );
	} );

	test( 'changes are plain data, and ApplyChange makes them: a shortcut, a setting, or everything back to the defaults', async() =>
	{
		const result = await page.evaluate( () =>
		{
			const settings = NormalizeSettings( {} );
			const key = { code: 'KeyG', label: 'G', ctrl: false, alt: false, shift: false, meta: false };
			ApplyChange( settings, { shortcut: { id: 'follow', value: key } } );
			ApplyChange( settings, { shortcut: { id: 'ignore', value: null } } );
			ApplyChange( settings, { set: { id: 'steamCooldownMs', value: 800 } } );
			const changed = JSON.parse( JSON.stringify( settings ) );

			return { changed, reset: ApplyChange( settings, { reset: true } ) };
		} );

		expect( result.changed.shortcuts.follow.code ).toBe( 'KeyG' );
		expect( result.changed.shortcuts.ignore ).toBeNull();
		expect( result.changed.steamCooldownMs ).toBe( 800 );
		expect( result.reset ).toMatchObject( { steamCooldownMs: 500, shortcuts: { ignore: { code: 'KeyR' } } } );
	} );

	// What the status line does on its own, decided here instead of by timers in options.js
	test( 'a message fades when its time is up, an error stays until the next click or key', async() =>
	{
		const { saved, failedEffects, faded, error, stays, cleared } = await page.evaluate( () =>
		{
			const Step = ( state, event ) => SettingsPage( state, event, NormalizeSettings( {} ) );
			const saved = Step( SETTINGS_PAGE_START, { type: 'saved', written: true } );
			const failed = Step( SETTINGS_PAGE_START, { type: 'save-failed', message: 'Storage is full' } );

			return {
				saved: saved.effects, failedEffects: failed.effects,
				faded: Step( saved.state, { type: 'status-timeout' } ).effects,
				error: failed.state.statusError,
				stays: Step( failed.state, { type: 'status-timeout' } ).effects,
				cleared: Step( failed.state, { type: 'pointer' } ),
			};
		} );

		// A message asks for a timer, an error doesn't
		expect( saved ).toEqual( [ { status: 'Saved' }, { armStatus: 3000 } ] );
		expect( failedEffects.some( ( effect ) => 'armStatus' in effect ) ).toBe( false );
		expect( faded ).toEqual( [ { status: '' } ] );
		expect( error ).toBe( true );
		expect( stays ).toEqual( [] );
		expect( cleared.effects ).toEqual( [ { status: '' } ] );
		expect( cleared.state.statusError ).toBe( false );
	} );

	test( 'a click or key with nothing standing changes nothing', async() =>
	{
		expect( ( await Feed( page, [ { type: 'pointer' } ] ) ).effects ).toEqual( [] );
	} );

	test( 'a refused key\'s red message goes once you start on another row, or save something', async() =>
	{
		const [ shown, afterNewRow, afterSave ] = await page.evaluate( () =>
		{
			const key = ( code, shortcuts ) => ( { type: 'keydown', code, key: code.slice( -1 ).toLowerCase(), repeat: false, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false } );
			const settings = NormalizeSettings( {} );
			let { state } = SettingsPage( SETTINGS_PAGE_START, { type: 'stored', syncOn: false }, settings );
			const Send = ( event ) => { state = SettingsPage( state, event, settings ).state; };

			Send( { type: 'click', id: 'wishlist', byKeyboard: false } );
			Send( key( 'KeyQ' ) );
			const shown = RowView( state, settings ).wishlist.error;

			Send( { type: 'click', id: 'follow', byKeyboard: false } );
			const afterNewRow = RowView( state, settings ).wishlist.error;

			Send( { type: 'click', id: 'wishlist', byKeyboard: false } );
			Send( key( 'KeyQ' ) );
			Send( { type: 'saved', written: true } );
			return [ shown, afterNewRow, RowView( state, settings ).wishlist.error ];
		} );

		expect( shown ).toMatch( /already used by Store/ );
		expect( afterNewRow ).toBe( '' );
		expect( afterSave ).toBe( '' );
	} );
} );
