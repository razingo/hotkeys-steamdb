'use strict';

// Needs: SHORTCUT_ACTIONS, SETTINGS, PLATFORM, ModifierNames,
// FormatShortcut, JudgeSettings and JudgeNewKey from shared.js
//
// Everything the settings page decides, as plain functions, so tests can feed them events and check what comes
// out without a page or timing. Loaded only by options.html, after shared.js and before options.js.
//
// - ShortcutFromEvent: a key press as a shortcut, named the way the rows show it
// - RecordKey: what happens while a shortcut row waits for a new key (the key recorder)
// - SettingsPage: every event on the page, the recorder's included, with the sync switch, Reset and the status line
// - RowView: what each shortcut row shows and what a screen reader hears for it
// - SettingsView: what the switches and the cooldown slider show
// - SecondsText: a length of time the way the page and the README write it
//
// options.js only turns page events into these, carries out the effects, and puts the views on the page.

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
 * @typedef {{verdict: 'ok'|'warned'|'refused', reason: string, message: string}} RecorderVerdict what the rulebook said about a key just pressed
 */

// Keys that only change other keys. Holding just these isn't a shortcut yet.
var MODIFIER_KEYS = new Set( [ 'Control', 'Alt', 'AltGraph', 'Shift', 'Meta', 'OS', 'CapsLock', 'Fn' ] );

/**
 * Human readable name for the key itself, independent of keyboard layout where possible.
 * @param {KeyboardEvent} e
 */
var KeyLabel = ( e ) =>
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
var PUNCTUATION_KEYS = {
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
var ShortcutFromEvent = ( e ) =>
{
	if( MODIFIER_KEYS.has( e.key ) )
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
var RECORDER_START = { waiting: null, preview: null, refused: {}, held: null };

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
var RecordKey = ( state, event, settings ) =>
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

// The page around the recorder: the sync switch and its "which settings to keep?" question, Reset's two clicks,
// and what the status line says. SettingsPage takes every event on the settings page, the recorder's included.

/**
 * @typedef {object} SettingsPageState
 * @property {boolean} switchOn what the sync switch shows
 * @property {boolean} syncBusy a sync change is running; flicking the switch meanwhile is ignored
 * @property {boolean} asking the "which settings to keep?" question is showing
 * @property {boolean} resetArmed Reset was clicked once; a second click within a few seconds resets
 * @property {RecorderState} recorder what the key recorder is doing
 * @property {string} note a warning about the key just recorded, said along with "Saved" once it's saved
 * @property {string} unreadable why the settings couldn't be read, or '' when they could. Until a read works,
 *   what's on screen are the defaults, not yours, so nothing can be changed.
 *
 * @typedef {RecorderEvent | {type: 'clear', id: string} | {type: 'stored', syncOn: boolean, readError?: string} |
 *   {type: 'sync-switch', on: boolean} | {type: 'sync-answer', keep: 'this'|'synced'} |
 *   {type: 'sync-done', on: boolean, keep?: string, result: string} | {type: 'sync-failed', on: boolean, message: string} |
 *   {type: 'reset-click'} | {type: 'reset-timeout'} | {type: 'reset-blur'} |
 *   {type: 'saved', written: boolean} | {type: 'save-failed', message: string} |
 *   {type: 'set', id: string, value: boolean|number} |
 *   {type: 'details-copy'} | {type: 'details-copied'} | {type: 'details-copy-blocked'} |
 *   {type: 'details-failed', message: string} | {type: 'details-clear'} | {type: 'details-cleared'} |
 *   {type: 'details-clear-failed', message: string}} SettingsPageEvent
 *   clear: the row's × button. stored: the settings store's watch reported in. sync-done and sync-failed:
 *   SettingsStore.setSync finished. saved and save-failed: SettingsStore.update finished. set: a switch or the
 *   slider of one of SETTINGS (shared.js) changed. details-copy and details-clear: the About tab's bug report buttons; details-copied and the rest say how
 *   that went (the clipboard and storage are options.js's job).
 *
 * @typedef {{save: string, shortcut: Shortcut} | {turnOff: string} | {set: {id: string, value: boolean|number}} |
 *   {setSync: {on: boolean, keep?: string}} | {focus: string} | {status: string, error?: boolean, spokenOnly?: boolean} | {armReset: number} |
 *   {reset: true} | {putBack: true} | {copyDetails: true} | {clearDetails: true}} SettingsPageEffect
 *   focus is an element id. status is also what screen readers hear: the status line is a polite live region, below
 *   the tabs so it shows on every tab. A message fades after a few seconds; an error stays until the next click or key.
 *   armReset: call back with reset-timeout after that many ms. putBack: show the stored settings again,
 *   because the change on screen wasn't saved. A status of '' takes the current message away. spokenOnly: screen
 *   readers hear it, but it isn't drawn, because it only repeats what's already on the screen (a row's own error).
 */

/** @type {SettingsPageState} */
var SETTINGS_PAGE_START = { switchOn: false, syncBusy: false, asking: false, resetArmed: false, recorder: RECORDER_START, note: '', unreadable: '' };

// What changes the settings. None of it works while the settings couldn't be read: saving would replace yours with
// the defaults on screen, and the store refuses to write after a failed read anyway.
var CHANGING_EVENTS = new Set( [ 'click', 'keydown', 'clear', 'set', 'sync-switch', 'sync-answer', 'reset-click' ] );

// Shown for as long as the settings can't be read
var UNREADABLE_MESSAGE = 'Couldn\'t read your settings, so nothing here can be changed right now. Your settings weren\'t lost. Reopen this page to try again.';

// How long Reset waits for its second click
var RESET_CONFIRM_MS = 4000;

var RECORDER_EVENTS = new Set( [ 'click', 'blur', 'keydown', 'keyup' ] );

/**
 * Every event on the settings page goes through here. Returns the new state, the effects for options.js to carry
 * out, and for key events whether they were the recorder's (options.js then keeps them from doing anything else).
 * @param {SettingsPageState} state @param {SettingsPageEvent} event @param {Settings|null} [settings] what's on screen
 * @returns {{state: SettingsPageState, effects: SettingsPageEffect[], handled: boolean}}
 */
var SettingsPage = ( state, event, settings = null ) =>
{
	const Result = ( next = {}, effects = [], handled = false ) => ( { state: { ...state, ...next }, effects, handled } );

	if( state.unreadable && CHANGING_EVENTS.has( event.type ) )
	{
		return Result();
	}

	if( RECORDER_EVENTS.has( event.type ) )
	{
		// Nothing to record into before the settings have loaded
		if( !settings )
		{
			return Result();
		}

		const { effect, judged, handled, state: recorder } = RecordKey( state.recorder, /** @type {RecorderEvent} */ ( event ), settings );

		// A refused key: say why out loud too, not only in red on the row. The row already shows it, so it's only spoken.
		if( judged?.verdict === 'refused' )
		{
			return Result( { recorder }, [ { status: judged.message, spokenOnly: true } ], handled );
		}

		// Starting to record: say what to do, since the button's new label isn't read out everywhere. When recording
		// stops, that message goes; "Saved" follows once a key is saved.
		const effects = state.recorder.waiting && !recorder.waiting ? [ { status: '' } ] : [];

		if( recorder.waiting && recorder.waiting !== state.recorder.waiting )
		{
			const { name } = SHORTCUT_ACTIONS.find( ( { id } ) => id === recorder.waiting );
			effects.push( { status: `Press the new shortcut for ${name}, or Esc to cancel` } );
		}

		if( effect )
		{
			effects.push( effect );
		}

		// Saved with a warning: the warning is said along with "Saved"
		const saving = !!effect && 'save' in effect;
		const note = saving ? ( judged?.verdict === 'warned' ? judged.message : '' ) : state.note;
		return Result( { recorder, note }, effects, handled );
	}

	switch( event.type )
	{
		// The row's × button: turns the shortcut off and clears an old refusal on that row. The × hides once the
		// shortcut is off, so keyboard focus moves to the row's key instead of falling to the top of the page.
		case 'clear':
			return Result( { recorder: { ...state.recorder, refused: { ...state.recorder.refused, [ event.id ]: '' } } }, [ { turnOff: event.id }, { focus: `key-${event.id}` } ] );

		// A failed read stops everything that changes the settings; the next read that works lets it go again
		case 'stored':
			if( event.readError )
			{
				// Also stops recording, Reset's second click and the sync question, which couldn't finish now
				return Result( { unreadable: event.readError, recorder: RECORDER_START, resetArmed: false, asking: false } );
			}

			// While asking which settings to keep, the switch shows "on" before sync really is, so leave it be
			return Result( { unreadable: '', ...( state.asking ? {} : { switchOn: event.syncOn } ) } );

		case 'sync-switch':
			// One sync change at a time: a flick while one is running is undone on screen, so a late
			// "which settings to keep?" can't show up with the switch off. (The switch isn't disabled for this,
			// because disabling it would throw keyboard focus off it.)
			if( state.syncBusy )
			{
				return Result();
			}

			// Switched off again while we were asking: nothing was changed yet, so just stop asking
			if( !event.on && state.asking )
			{
				return Result( { switchOn: false, asking: false } );
			}

			return Result( { switchOn: event.on, syncBusy: true }, [ { setSync: { on: event.on } } ] );

		case 'sync-answer':
			return Result( { syncBusy: true }, [ { setSync: { on: true, keep: event.keep } } ] );

		case 'sync-done':
		{
			// Different settings on both sides: ask before replacing either. The switch stays on while asking.
			if( event.result === 'conflict' )
			{
				return Result( { syncBusy: false, asking: true }, [ { focus: 'sync-keep-this' } ] );
			}

			const status = event.result === 'adopted' ? 'Sync turned on, using the synced settings' : event.on ? 'Sync turned on' : 'Sync turned off';
			const effects = [ { status } ];

			// The question disappears once answered, so keyboard focus goes back to the switch instead of getting lost
			if( event.keep )
			{
				effects.push( { focus: 'sync-settings' } );
			}

			return Result( { syncBusy: false, asking: false, switchOn: event.on }, effects );
		}

		case 'sync-failed':
			return Result( { syncBusy: false, asking: false, switchOn: !event.on }, [ { status: `Couldn't change sync: ${event.message}`, error: true } ] );

		// Reset asks for a second click, so one stray click can't wipe out your own shortcuts.
		// Resetting also stops any recording and clears the rows' refusals.
		case 'reset-click':
			return state.resetArmed
				? Result( { resetArmed: false, recorder: RECORDER_START }, [ { reset: true } ] )
				: Result( { resetArmed: true }, [ { armReset: RESET_CONFIRM_MS }, { status: `Click Reset again within ${RESET_CONFIRM_MS / 1000} seconds to put back the default shortcuts and settings` } ] );

		case 'reset-timeout':
		case 'reset-blur':
			return Result( { resetArmed: false } );

		// Nothing to say when nothing changed, like turning off a shortcut that's already off
		case 'saved':
			return Result( { note: '' }, event.written ? [ { status: state.note ? `Saved. ${state.note}` : 'Saved' } ] : [] );

		case 'save-failed':
			return Result( { note: '' }, [ { putBack: true }, { status: `Couldn't save: ${event.message}`, error: true } ] );

		case 'set':
			return Result( {}, [ { set: { id: event.id, value: event.value } } ] );

		// The bug report details are always there to copy, even when the settings couldn't be read: that's
		// when they're needed most
		case 'details-copy':
			return Result( {}, [ { copyDetails: true } ] );

		case 'details-clear':
			return Result( {}, [ { clearDetails: true } ] );

		case 'details-failed':
			return Result( {}, [ { status: `Couldn't gather the details: ${event.message}`, error: true } ] );

		case 'details-clear-failed':
			return Result( {}, [ { status: `Couldn't clear the key presses: ${event.message}`, error: true } ] );

		case 'details-copied':
			return Result( {}, [ { status: 'Copied. Paste it into your bug report.' } ] );

		// The details are shown and selected below the buttons, so they can still be copied by hand
		case 'details-copy-blocked':
			return Result( {}, [ { status: 'Copying was blocked here. The details below are selected, so press Ctrl + C (Cmd + C on a Mac).', error: true } ] );

		case 'details-cleared':
			return Result( {}, [ { status: 'Cleared the key presses' } ] );

		default:
			return Result();
	}
};

/**
 * What each shortcut row shows, worked out from the page's state and the settings on screen. options.js only puts
 * this on the page. The key's spoken label says what it is and what clicking does; error and warning are also
 * linked to the key, so moving to it reads them out.
 * @param {SettingsPageState} state @param {Settings} settings @param {Platform} [platform]
 * @returns {Record<string, {text: string, label: string, recording: boolean, off: boolean, canClear: boolean, error: string, warning: string}>}
 */
var RowView = ( state, settings, platform = PLATFORM ) =>
{
	// Stored shortcuts can break the rules too: synced from a Mac, or saved by an older version
	const verdicts = JudgeSettings( settings.shortcuts, platform );
	const { recorder } = state;

	return Object.fromEntries( SHORTCUT_ACTIONS.map( ( { id, name } ) =>
	{
		const shortcut = settings.shortcuts[ id ];
		const recording = recorder.waiting === id;
		const judged = recording ? null : verdicts[ id ];
		const shown = shortcut ? FormatShortcut( shortcut, platform ) : '';

		return [ id, {
			// Only modifiers held so far, like "Ctrl + …", or the prompt
			text: recording ? ( recorder.preview ? `${ModifierNames( recorder.preview, platform ).join( ' + ' )} + …` : 'Press a key…' ) : ( shown || 'Off' ),
			label: recording ? `${name}: press the new shortcut, or Esc to cancel` : `${name} shortcut: ${shown || 'off'}. Click to change`,
			recording,
			off: !recording && !shortcut,
			canClear: !!shortcut && !recording,
			error: recorder.refused[ id ] || ( judged?.verdict === 'refused' ? judged.message : '' ),
			warning: judged?.verdict === 'warned' ? judged.message : '',
		} ];
	} ) );
};

/**
 * A length in ms the way the page and the README write it: 500 is "0.5 seconds", 1000 is "1 second". Before a
 * noun it's "1-second", as in "a 1-second cooldown".
 * @param {number} ms @param {boolean} [beforeNoun]
 */
var SecondsText = ( ms, beforeNoun = false ) => beforeNoun ? `${ms / 1000}-second` : `${ms / 1000} ${ms === 1000 ? 'second' : 'seconds'}`;

/**
 * What the switches and the cooldown slider show, from the page's state and the settings on screen. Like RowView,
 * options.js only puts this on the page. Everything is locked while the settings couldn't be read.
 * @param {SettingsPageState} state @param {Settings} settings
 * @returns {{switches: Record<string, {checked: boolean, disabled: boolean}>, cooldown: {hidden: boolean, disabled: boolean, value: number, text: string}}}
 */
var SettingsView = ( state, settings ) =>
{
	const disabled = !!state.unreadable;

	return {
		switches: Object.fromEntries( SETTINGS.filter( ( { kind } ) => kind === 'switch' ).map( ( { id } ) => [ id, { checked: settings[ id ], disabled } ] ) ),
		cooldown: { hidden: !settings.customCooldown, disabled, value: settings.steamCooldownMs, text: SecondsText( settings.steamCooldownMs ) },
	};
};
