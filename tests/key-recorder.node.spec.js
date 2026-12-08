// @ts-check
'use strict';

// RecordKey (the key recorder, in key-recorder.js), fed lists of events in Node. No settings page, no real keys, no timing:
// each test says what happens and checks where the recorder ends up and what it asked to save.

const { test, expect } = require( '@playwright/test' );
const { NodePage } = require( './helpers' );

/** The scripts, fresh for each test, run in Node with a page-like evaluate (helpers.js) */
let page;
test.beforeEach( () =>
{
	page = NodePage( [ 'shared.js', 'rulebook.js', 'key-recorder.js' ] );
} );

// Short ways to write events
const Click = ( id ) => ( { type: 'click', id, byKeyboard: false } );
const KeyboardClick = ( id ) => ( { type: 'click', id, byKeyboard: true } );
const Blur = ( id ) => ( { type: 'blur', id } );
const Down = ( code, key = code.replace( /^Key/, '' ).toLowerCase(), modifiers = {} ) =>
	( { type: 'keydown', code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...modifiers } );
const Up = ( code, key = code.replace( /^Key/, '' ).toLowerCase(), modifiers = {} ) => ( { ...Down( code, key, modifiers ), type: 'keyup' } );
const SPACE = [ 'Space', ' ' ];

/** Runs the events through the recorder, from the start, with the default settings */
const Feed = ( page, events ) => page.evaluate( ( events ) =>
{
	let state = RECORDER_START;
	const effects = [];
	const handled = [];

	for( const event of events )
	{
		const result = RecordKey( state, event, DEFAULT_SETTINGS );
		state = result.state;
		handled.push( result.handled );

		if( result.effect )
		{
			effects.push( result.effect );
		}
	}

	return { state, effects, handled };
}, events );

// A key the recorder saves but the settings then throw away would quietly turn back into the default
test( 'every key the recorder saves is kept as it is when the settings are read back', async() =>
{
	const keys = [ [ 'KeyG' ], SPACE, [ 'Numpad7', '7' ], [ 'Quote', 'Dead' ], [ 'Slash', 'Unidentified' ], [ 'F7', 'F7' ], [ 'ArrowLeft', 'ArrowLeft' ],
		[ 'MediaTrackPrevious', 'MediaTrackPrevious' ], [ 'Escape', 'Escape', { shiftKey: true } ], [ 'KeyQ', 'q', { ctrlKey: true, altKey: true, shiftKey: true } ] ];
	const saved = [];

	for( const [ code, key, modifiers ] of keys )
	{
		saved.push( ...( await Feed( page, [ Click( 'follow' ), Down( code, key, modifiers ) ] ) ).effects.map( ( effect ) => effect.shortcut ) );
	}

	expect( saved ).toHaveLength( keys.length );
	const read = await page.evaluate( ( saved ) => saved.map( ( shortcut ) => NormalizeSettings( { shortcuts: { follow: shortcut } } ).shortcuts.follow ), saved );
	expect( read ).toEqual( saved );
} );

test( 'a key whose name is too long to keep is refused, not saved and lost later', async() =>
{
	const { effects, state } = await Feed( page, [ Click( 'follow' ), Down( 'LaunchApp1', 'A'.repeat( 40 ) ) ] );

	expect( effects ).toEqual( [] );
	expect( state.refused.follow ).toMatch( /^This key can't be used/ );
} );

test( 'clicking a row starts waiting, a key saves it and stops waiting', async() =>
{
	const { state, effects } = await Feed( page, [ Click( 'follow' ), Down( 'KeyG' ) ] );

	expect( effects ).toEqual( [ { save: 'follow', shortcut: { code: 'KeyG', label: 'G', ctrl: false, alt: false, shift: false, meta: false } } ] );
	expect( state.waiting ).toBeNull();
} );

// Chrome sends a keydown with no key name when you pick something from a browser autofill list, so it must not throw
test( 'a key event with no key name is ignored while a row is waiting, and the row keeps waiting', async() =>
{
	const { state, effects, handled } = await Feed( page, [ Click( 'follow' ), { type: 'keydown', code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false } ] );

	expect( effects ).toEqual( [] );
	expect( state.waiting ).toBe( 'follow' );
	expect( handled[ 1 ] ).toBe( false );
} );

test( 'clicking the waiting row again stops it, clicking another row moves to that one', async() =>
{
	expect( ( await Feed( page, [ Click( 'follow' ), Click( 'follow' ) ] ) ).state.waiting ).toBeNull();
	expect( ( await Feed( page, [ Click( 'follow' ), Click( 'ignore' ) ] ) ).state.waiting ).toBe( 'ignore' );
} );

test( 'Escape cancels, Backspace and Delete turn the shortcut off', async() =>
{
	const escape = await Feed( page, [ Click( 'follow' ), Down( 'Escape', 'Escape' ) ] );
	expect( escape.effects ).toEqual( [] );
	expect( escape.state.waiting ).toBeNull();

	for( const key of [ 'Backspace', 'Delete' ] )
	{
		expect( ( await Feed( page, [ Click( 'follow' ), Down( key, key ) ] ) ).effects ).toEqual( [ { turnOff: 'follow' } ] );
	}
} );

test( 'modifiers on their own show a preview, and letting go of them goes back to the prompt', async() =>
{
	const pressed = await Feed( page, [ Click( 'follow' ), Down( 'ControlLeft', 'Control', { ctrlKey: true } ) ] );
	expect( pressed.state ).toMatchObject( { waiting: 'follow', preview: { ctrl: true, alt: false, shift: false, meta: false } } );
	expect( pressed.effects ).toEqual( [] );

	const released = await Feed( page, [ Click( 'follow' ), Down( 'ControlLeft', 'Control', { ctrlKey: true } ), Up( 'ControlLeft', 'Control' ) ] );
	expect( released.state ).toMatchObject( { waiting: 'follow', preview: null } );
} );

test( 'letting go of one modifier while holding another shows the one still held', async() =>
{
	const both = [ Click( 'follow' ), Down( 'ControlLeft', 'Control', { ctrlKey: true } ), Down( 'ShiftLeft', 'Shift', { ctrlKey: true, shiftKey: true } ) ];
	expect( ( await Feed( page, both ) ).state.preview ).toEqual( { ctrl: true, alt: false, shift: true, meta: false } );

	const partly = await Feed( page, [ ...both, Up( 'ShiftLeft', 'Shift', { ctrlKey: true } ) ] );
	expect( partly.state ).toMatchObject( { waiting: 'follow', preview: { ctrl: true, alt: false, shift: false, meta: false } } );
	expect( partly.effects ).toEqual( [] );
} );
test( 'a refused key says why on its row, until the row is clicked again', async() =>
{
	// Q belongs to Store
	const refused = await Feed( page, [ Click( 'wishlist' ), Down( 'KeyQ' ) ] );
	expect( refused.effects ).toEqual( [] );
	expect( refused.state.refused.wishlist ).toBe( 'Q is already used by Store. Pick another key.' );

	expect( ( await Feed( page, [ Click( 'wishlist' ), Down( 'KeyQ' ), Up( 'KeyQ' ), Click( 'wishlist' ) ] ) ).state.refused.wishlist ).toBe( '' );
} );

test( 'clicking or tabbing away cancels', async() =>
{
	expect( ( await Feed( page, [ Click( 'follow' ), Blur( 'follow' ) ] ) ).state.waiting ).toBeNull();

	// Losing focus somewhere else doesn't matter
	expect( ( await Feed( page, [ Click( 'follow' ), Blur( 'ignore' ) ] ) ).state.waiting ).toBe( 'follow' );
} );

test( 'every key is swallowed while waiting, none when not', async() =>
{
	expect( ( await Feed( page, [ Down( 'KeyG' ) ] ) ).handled ).toEqual( [ false ] );
	expect( ( await Feed( page, [ Click( 'follow' ), Down( 'ControlLeft', 'Control', { ctrlKey: true } ) ] ) ).handled ).toEqual( [ true, true ] );
} );

test.describe( 'the held key', () =>
{
	test( 'holding Space: its repeats and the click it makes on release are ignored', async() =>
	{
		const { state, effects, handled } = await Feed( page, [
			Click( 'follow' ),
			Down( ...SPACE ),
			Down( ...SPACE ), Down( ...SPACE ), // repeats
			Up( ...SPACE ),
			KeyboardClick( 'follow' ), // a focused button is clicked when Space is released
		] );

		expect( effects ).toEqual( [ { save: 'follow', shortcut: expect.objectContaining( { code: 'Space' } ) } ] );
		expect( state ).toMatchObject( { waiting: null, held: null } );

		// The repeats are swallowed so the page doesn't scroll or press anything
		expect( handled.slice( 2, 4 ) ).toEqual( [ true, true ] );
	} );

	test( 'holding Enter: the clicks it makes on each repeat are ignored', async() =>
	{
		const { state, effects } = await Feed( page, [
			Click( 'follow' ),
			Down( 'Enter', 'Enter' ),
			Down( 'Enter', 'Enter' ), KeyboardClick( 'follow' ),
			Down( 'Enter', 'Enter' ), KeyboardClick( 'follow' ),
			Up( 'Enter', 'Enter' ),
		] );

		expect( effects ).toHaveLength( 1 );
		expect( state.waiting ).toBeNull();
	} );

	// Tab to a key and hold Enter: the first press clicks the key and recording starts, then Enter repeats into it
	test( 'a key that was already held when recording started isn\'t recorded, and its repeats click nothing', async() =>
	{
		const Repeat = ( code, key ) => ( { ...Down( code, key ), repeat: true } );
		const { state, effects, handled } = await Feed( page, [
			Down( 'Enter', 'Enter' ), KeyboardClick( 'follow' ),
			Repeat( 'Enter', 'Enter' ), Repeat( 'Enter', 'Enter' ),
			Up( 'Enter', 'Enter' ),
		] );

		expect( effects ).toEqual( [] );
		expect( state.waiting ).toBe( 'follow' );
		// Swallowed, so a repeat doesn't click the focused key again and stop recording
		expect( handled.slice( 2, 4 ) ).toEqual( [ true, true ] );

		// A fresh press after that is recorded as usual
		expect( ( await Feed( page, [ KeyboardClick( 'follow' ), Repeat( 'Enter', 'Enter' ), Down( 'KeyG' ) ] ) ).effects ).toEqual( [ { save: 'follow', shortcut: expect.objectContaining( { code: 'KeyG' } ) } ] );
	} );

	test( 'pressing it again afterwards starts recording again, as you\'d expect', async() =>
	{
		const { state } = await Feed( page, [
			Click( 'follow' ), Down( 'Enter', 'Enter' ), Up( 'Enter', 'Enter' ),
			Down( 'Enter', 'Enter' ), KeyboardClick( 'follow' ),
		] );

		expect( state.waiting ).toBe( 'follow' );
	} );

	test( 'it\'s forgotten on a mouse click or when the button loses focus, so it can\'t get stuck', async() =>
	{
		// The key's release never arrived, say because you switched windows while holding it
		expect( ( await Feed( page, [ Click( 'follow' ), Down( 'KeyG' ), Blur( 'follow' ) ] ) ).state.held ).toBeNull();
		expect( ( await Feed( page, [ Click( 'follow' ), Down( 'KeyG' ), Click( 'ignore' ) ] ) ).state ).toMatchObject( { held: null, waiting: 'ignore' } );

		// After a blur, Space on the button works normally again
		expect( ( await Feed( page, [ Click( 'follow' ), Down( ...SPACE ), Blur( 'follow' ), KeyboardClick( 'follow' ) ] ) ).state.waiting ).toBe( 'follow' );
	} );
} );

// The page around the recorder says refusals and warnings out loud, from the recorder's own verdict
test( 'a key just pressed comes with the rulebook\'s verdict, and other events with none', async() =>
{
	const Judged = ( events ) => page.evaluate( ( events ) =>
	{
		let state = RECORDER_START;
		return events.map( ( event ) =>
		{
			const result = RecordKey( state, event, DEFAULT_SETTINGS );
			state = result.state;
			return result.judged;
		} );
	}, events );

	expect( await Judged( [ Click( 'wishlist' ), Down( 'KeyQ' ) ] ) ).toEqual( [ null, { verdict: 'refused', reason: 'duplicate', message: 'Q is already used by Store. Pick another key.' } ] );
	expect( ( await Judged( [ Click( 'follow' ), Down( 'KeyF', 'f', { ctrlKey: true } ) ] ) )[ 1 ] ).toMatchObject( { verdict: 'warned' } );
	expect( ( await Judged( [ Click( 'wishlist' ), Down( 'KeyG' ) ] ) )[ 1 ] ).toMatchObject( { verdict: 'ok' } );
} );

test( 'Tab and Shift + Tab stop waiting without a refusal, and aren\'t kept, so focus moves on', async() =>
{
	for( const modifiers of [ {}, { shiftKey: true } ] )
	{
		const { state, effects, handled } = await Feed( page, [ Click( 'follow' ), Down( 'Tab', 'Tab', modifiers ) ] );

		expect( state.waiting ).toBeNull();
		expect( state.refused.follow ).toBe( '' );
		expect( effects ).toEqual( [] );
		expect( handled.at( -1 ) ).toBe( false );
	}
} );

// The ^ key on a German keyboard reports its key as "Dead": it's named after the key itself instead
test( 'a dead key is named after its key, not "Dead"', async() =>
{
	const { effects } = await Feed( page, [ Click( 'follow' ), Down( 'Backquote', 'Dead' ) ] );

	expect( effects ).toMatchObject( [ { save: 'follow', shortcut: { code: 'Backquote', label: '`' } } ] );
} );
// Only plain Tab and Shift + Tab move focus. With Ctrl, Alt or the Windows key (Cmd) it's a key like any other.
test( 'Tab with Ctrl, Alt or Meta is judged like any key, not taken as leaving the row', async() =>
{
	for( const modifier of [ 'ctrlKey', 'altKey', 'metaKey' ] )
	{
		const judged = await page.evaluate( ( modifier ) =>
		{
			const waiting = RecordKey( RECORDER_START, { type: 'click', id: 'follow', byKeyboard: false }, DEFAULT_SETTINGS ).state;
			return RecordKey( waiting, { type: 'keydown', code: 'Tab', key: 'Tab', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, [ modifier ]: true }, DEFAULT_SETTINGS );
		}, modifier );

		expect( judged.judged, modifier ).not.toBeNull();
		expect( judged.handled, modifier ).toBe( true );
	}
} );

test( 'Shift + Escape is saved as a shortcut, not taken as cancelling', async() =>
{
	const { effects } = await Feed( page, [ Click( 'follow' ), Down( 'Escape', 'Escape', { shiftKey: true } ) ] );

	expect( effects ).toEqual( [ { save: 'follow', shortcut: { code: 'Escape', label: 'Escape', ctrl: false, alt: false, shift: true, meta: false } } ] );
} );

test( 'holding CapsLock or Fn on its own only shows the preview, nothing is saved', async() =>
{
	for( const key of [ 'CapsLock', 'Fn' ] )
	{
		const { state, effects } = await Feed( page, [ Click( 'follow' ), Down( key, key ) ] );

		expect( effects, key ).toEqual( [] );
		expect( state, key ).toMatchObject( { waiting: 'follow', preview: { ctrl: false, alt: false, shift: false, meta: false } } );
	}
} );

// Some layouts report the key under / as "Dead" or "Unidentified"
test( 'a dead or unidentified key on the / key is named /', async() =>
{
	for( const key of [ 'Dead', 'Unidentified' ] )
	{
		const { effects } = await Feed( page, [ Click( 'follow' ), Down( 'Slash', key ) ] );

		expect( effects, key ).toMatchObject( [ { save: 'follow', shortcut: { code: 'Slash', label: '/' } } ] );
	}
} );
