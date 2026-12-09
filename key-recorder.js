'use strict';

// Needs: MODIFIER_KEYS from shared.js; JudgeNewKey from rulebook.js
//
// The key recorder: what happens while a shortcut row on the settings page waits for a new key. Reading the key off
// the keyboard, refusing it, cancelling, and ignoring a key that's still held down, all as a plain function, so tests
// can feed it events without a page or timing. Loaded only by options.html, after rulebook.js and before
// settings-page.js, which passes the page's key events to it.
//
// Only RecordKey and RECORDER_START are shared. Everything else stays inside.

/**
 * @typedef {{ctrl: boolean, alt: boolean, shift: boolean, meta: boolean}} Modifiers
 * @typedef {object} RecorderState
 * @property {string|null} waiting the action whose row is waiting for a key
 * @property {Modifiers|null} preview modifiers held so far while waiting, shown as "Ctrl + …"
 * @property {Record<string, string>} refused why the last key for a row was refused, until the row is clicked again
 * @property {{code: string, released: boolean}|null} held the key whose press just ended recording (see below)
 *
 * @typedef {{type: 'click', id: string, byKeyboard: boolean} | {type: 'blur', id: string} |
 *   {type: 'keydown'|'keyup', key: string, code: string, ctrlKey: boolean, altKey: boolean, shiftKey: boolean, metaKey: boolean, repeat?: boolean}} RecorderEvent
 *   A real KeyboardEvent works as a keydown or keyup event. repeat: the key is held and this is the keyboard repeating it.
 *
 * @typedef {{save: string, shortcut: Shortcut} | {turnOff: string} | null} RecorderEffect
 * @typedef {{verdict: 'ok'|'warned'|'refused', reason: string, message: string}} RecorderVerdict what the rulebook said about a key just pressed
 */

var { RecordKey, RECORDER_START } = ( () =>
{
	/**
	 * Human readable name for the key itself, independent of keyboard layout where possible.
	 * @param {KeyboardEvent} e
	 */
	const KeyLabel = ( e ) =>
	{
		if( /^Key[A-Z]$/.test( e.code ) )
		{
			return e.code.slice( 3 );
		}

		if( /^Digit\d$/.test( e.code ) )
		{
			return e.code.slice( 5 );
		}

		if( /^Numpad\d$/.test( e.code ) )
		{
			return `Num ${e.code.slice( 6 )}`;
		}

		if( e.key === ' ' )
		{
			return 'Space';
		}

		// Dead keys (^ and ´ on a German keyboard, ' and ` on US International) don't type anything by themselves,
		// so the browser calls them "Dead". Name them after the key at that spot on a US keyboard instead.
		if( ( e.key === 'Dead' || e.key === 'Unidentified' ) && Object.hasOwn( PUNCTUATION_KEYS, e.code ) )
		{
			return PUNCTUATION_KEYS[ e.code ];
		}

		return e.key.length === 1 ? e.key.toUpperCase() : e.key;
	};

	/** What the punctuation keys type on a US keyboard, by their position */
	const PUNCTUATION_KEYS = {
		Backquote: '`',
		Minus: '-',
		Equal: '=',
		BracketLeft: '[',
		BracketRight: ']',
		Backslash: '\\',
		IntlBackslash: '\\',
		Semicolon: ';',
		Quote: '\'',
		Comma: ',',
		Period: '.',
		Slash: '/',
	};

	/**
	 * @param {KeyboardEvent} e
	 * @returns {Shortcut|null} null when only modifiers are held
	 */
	const ShortcutFromEvent = ( e ) =>
	{
		// Keys that only change other keys (MODIFIER_KEYS, shared.js). Holding just these isn't a shortcut yet.
		if( Object.hasOwn( MODIFIER_KEYS, e.key ) )
		{
			return null;
		}

		return {
			code: e.code,
			label: KeyLabel( e ),
			ctrl: e.ctrlKey,
			alt: e.altKey,
			shift: e.shiftKey,
			meta: e.metaKey,
		};
	};

	/** @type {RecorderState} */
	const RECORDER_START = { waiting: null, preview: null, refused: {}, held: null };

	/**
	 * The held key: when a key press ends recording, that key is still down. A real keyboard then repeats it, and on a
	 * focused button Space "clicks" when released and Enter clicks on each repeat. Without care, that click would start
	 * recording again. So the key is remembered as held: its repeats are swallowed, and the keyboard click it causes is
	 * ignored, even after release, since Space's click comes right after its keyup. It's forgotten on the next press of
	 * any key, on a mouse click and when the button loses focus, so it can't get stuck.
	 *
	 * Along with the new state and at most one effect, it gives the rulebook's verdict on a key just pressed, so the
	 * page around it can say it out loud without judging the key a second time.
	 *
	 * @param {RecorderState} state @param {RecorderEvent} event @param {Settings} settings
	 * @returns {{state: RecorderState, effect: RecorderEffect, handled: boolean, judged: RecorderVerdict|null}}
	 */
	const RecordKey = ( state, event, settings ) =>
	{
		const Result = ( next, effect = null, handled = true, judged = null ) => ( { state: { ...state, ...next }, effect, handled, judged } );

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

		// Clicking away cancels recording (Tab is handled with the other keys below)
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

			// Releasing a modifier without pressing a key: the preview shows the ones still held, or back to "Press a key…"
			if( state.waiting )
			{
				const [ ctrl, alt, shift, meta ] = [ event.ctrlKey, event.altKey, event.shiftKey, event.metaKey ].map( Boolean );
				return Result( { preview: ctrl || alt || shift || meta ? { ctrl, alt, shift, meta } : null }, null, false );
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

		// A repeat of a key that was already down when recording started: holding Enter on a key clicks it, and recording
		// starts, then Enter repeats. Nobody means to record that. Swallowed, so it doesn't click the key again either.
		if( event.repeat )
		{
			return Result( {} );
		}

		// Chrome sends a keydown with no key name for a pick from its autofill list. Not a key press: leave it be.
		if( typeof event.key !== 'string' )
		{
			return Result( {}, null, false );
		}

		// Escape, Backspace and Delete alone (RECORDER_KEYS, shared.js) are never saved, they work the recorder instead
		const noModifiers = !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;

		if( event.key === 'Escape' && noModifiers )
		{
			return Result( End() );
		}

		// Tab and Shift + Tab leave the row, as they do everywhere: recording stops and the key isn't kept, so focus
		// moves on. They can't be shortcuts anyway (the rulebook still says so for one that comes in through sync).
		if( event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey )
		{
			return Result( { waiting: null, preview: null, held: null }, null, false );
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
		const judged = JudgeNewKey( id, shortcut, settings.shortcuts );

		if( judged.verdict === 'refused' )
		{
			return Result( End( { refused: { ...state.refused, [ id ]: judged.message } } ), null, true, judged );
		}

		// Warnings save anyway, the settings page shows them on the row
		return Result( End(), { save: id, shortcut }, true, judged );
	};

	return { RecordKey, RECORDER_START };
} )();
