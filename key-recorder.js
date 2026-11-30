'use strict';

// The key recorder for the settings page: what happens while a shortcut row waits for a new key.
// Loaded only by options.html, after shared.js (it uses ShortcutFromEvent and JudgeShortcut) and before options.js.
//
// It's one plain function, so tests can feed it events and check what comes out, without a page or timing:
// RecordKey( state, event, settings ) returns the new state, at most one effect, and whether options.js
// should stop the event from doing anything else.

/**
 * @typedef {{ctrl: boolean, alt: boolean, shift: boolean, meta: boolean}} Modifiers
 * @typedef {object} RecorderState
 * @property {string|null} waiting the action whose row is waiting for a key
 * @property {Modifiers|null} preview modifiers held so far while waiting, shown as "Ctrl + …"
 * @property {Record<string, string>} refused why the last key for a row was refused, until the row is clicked again
 * @property {{code: string, released: boolean}|null} held the key whose press just ended recording (see below)
 *
 * @typedef {{type: 'click', id: string, byKeyboard: boolean} | {type: 'blur', id: string} |
 *   {type: 'keydown'|'keyup', key: string, code: string, ctrlKey: boolean, altKey: boolean, shiftKey: boolean, metaKey: boolean}} RecorderEvent
 *   A real KeyboardEvent works as a keydown or keyup event
 *
 * @typedef {{save: string, shortcut: Shortcut} | {turnOff: string} | null} RecorderEffect
 */

/** @type {RecorderState} */
var RECORDER_START = { waiting: null, preview: null, refused: {}, held: null };

/**
 * The held key: when a key press ends recording, that key is still down. A real keyboard then repeats it, and on a
 * focused button Space "clicks" when released and Enter clicks on each repeat. Without care, that click would start
 * recording again. So the key is remembered as held: its repeats are swallowed, and the keyboard click it causes is
 * ignored, even after release, since Space's click comes right after its keyup. It's forgotten on the next press of
 * any key, on a mouse click and when the button loses focus, so it can't get stuck.
 *
 * @param {RecorderState} state @param {RecorderEvent} event @param {Settings} settings
 * @returns {{state: RecorderState, effect: RecorderEffect, handled: boolean}}
 */
var RecordKey = ( state, event, settings ) =>
{
	const Result = ( next, effect = null, handled = true ) => ( { state: { ...state, ...next }, effect, handled } );

	// Stops waiting. The key that did it is now held.
	const End = ( next = {} ) => ( { waiting: null, preview: null, held: { code: event.code, released: false }, ...next } );

	if( event.type === 'click' )
	{
		if( event.byKeyboard && state.held )
		{
			return Result( { held: state.held.released ? null : state.held } );
		}

		// Clicking the row that's waiting stops it, clicking another row starts that one
		return Result( {
			waiting: state.waiting === event.id ? null : event.id,
			preview: null,
			held: null,
			refused: { ...state.refused, [ event.id ]: '' },
		} );
	}

	// Clicking or tabbing away cancels recording
	if( event.type === 'blur' )
	{
		return Result( state.waiting === event.id ? { waiting: null, preview: null, held: null } : { held: null }, null, false );
	}

	if( event.type === 'keyup' )
	{
		if( state.held && event.code === state.held.code )
		{
			return Result( { held: { ...state.held, released: true } }, null, false );
		}

		// Releasing a modifier without pressing a key: back to "Press a key…"
		if( state.waiting && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey )
		{
			return Result( { preview: null }, null, false );
		}

		return Result( {}, null, false );
	}

	// keydown. Repeats of the held key are swallowed; any new press means it's been let go.
	if( state.held && !state.held.released && event.code === state.held.code )
	{
		return Result( {} );
	}

	state = { ...state, held: null };

	const id = state.waiting;

	if( !id )
	{
		return Result( {}, null, false );
	}

	const noModifiers = !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;

	if( event.key === 'Escape' && noModifiers )
	{
		return Result( End() );
	}

	if( ( event.key === 'Backspace' || event.key === 'Delete' ) && noModifiers )
	{
		return Result( End(), { turnOff: id } );
	}

	const shortcut = ShortcutFromEvent( /** @type {KeyboardEvent} */ ( event ) );

	// Only modifiers so far: show them while waiting for the actual key
	if( !shortcut )
	{
		return Result( { preview: { ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey } } );
	}

	// A new key can't take one another action already has, wherever that action is in the list
	const action = SHORTCUT_ACTIONS.find( ( other ) => other.id === id );
	const others = SHORTCUT_ACTIONS
		.filter( ( other ) => other.id !== id )
		.map( ( other ) => ( { name: other.name, shortcut: settings.shortcuts[ other.id ] } ) );
	const judged = JudgeShortcut( shortcut, { action: action.name, others } );

	if( judged.verdict === 'refused' )
	{
		return Result( End( { refused: { ...state.refused, [ id ]: judged.message } } ) );
	}

	// Warnings save anyway, the settings page shows them on the row
	return Result( End(), { save: id, shortcut } );
};
