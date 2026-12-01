'use strict';

// Needs: SHORTCUT_ACTIONS, SETTINGS and CloneDefaults from shared.js; PLATFORM, ModifierNames, FormatShortcut,
// JudgeSettings and JudgeNewKey from rulebook.js
//
// Everything the settings page decides, as plain functions, so tests can feed them events and check what comes
// out without a page or timing. Loaded only by options.html, after shared.js and rulebook.js and before options.js.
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
 * @property {boolean} statusError the status line is showing an error, which stays until the next click or key
 * @property {Record<string, {dragging: boolean, pending: number|null}>} sliders per slider setting: held down right
 *   now, and the value moved to but not saved yet
 * @property {string} unreadable why the settings couldn't be read, or '' when they could. Until a read works,
 *   what's on screen are the defaults, not yours, so nothing can be changed.
 *
 * @typedef {RecorderEvent | {type: 'clear', id: string} | {type: 'stored', syncOn: boolean, readError?: string} |
 *   {type: 'sync-switch', on: boolean} | {type: 'sync-answer', keep: 'this'|'synced'} |
 *   {type: 'sync-done', on: boolean, keep?: string, result: string} | {type: 'sync-failed', on: boolean, message: string} |
 *   {type: 'reset-click'} | {type: 'reset-timeout'} | {type: 'reset-blur'} |
 *   {type: 'saved', written: boolean} | {type: 'save-failed', message: string} |
 *   {type: 'set', id: string, value: boolean|number} | {type: 'status-timeout'} | {type: 'pointer'} |
 *   {type: 'slider-down', id: string} | {type: 'slider-input', id: string, value: number} |
 *   {type: 'slider-release', id: string} | {type: 'slider-timeout', id: string} |
 *   {type: 'details-copy'} | {type: 'details-copied'} | {type: 'details-copy-blocked'} |
 *   {type: 'details-failed', message: string} | {type: 'details-clear'} | {type: 'details-cleared'} |
 *   {type: 'details-clear-failed', message: string}} SettingsPageEvent
 *   clear: the row's × button. stored: the settings store's watch reported in. sync-done and sync-failed:
 *   SettingsStore.setSync finished. saved and save-failed: SettingsStore.update finished. set: a switch or the
 *   switch of one of SETTINGS (shared.js) changed. The slider events: pressed on, moved (arrow keys count), let go
 *   or moved away from, and the save timer ran out. status-timeout: a message was on for its few
 *   seconds. pointer: a click or key press is about to be handled (so a standing error can go). details-copy and details-clear: the About tab's bug report buttons; details-copied and the rest say how
 *   that went (the clipboard and storage are options.js's job).
 *
 * @typedef {{change: SettingsChange} | {setSync: {on: boolean, keep?: string}} | {focus: string} |
 *   {status: string, error?: boolean, spokenOnly?: boolean, spokenExtra?: string} | {armReset: number} |
 *   {armSlider: {id: string, ms: number}} | {clearSlider: string} |
 *   {putBack: true} | {copyDetails: true} | {clearDetails: true}} SettingsPageEffect
 *   change: change the stored settings like this (ApplyChange). focus is an element id. status is also what screen
 *   readers hear: the status line is a polite live region, below the tabs so it shows on every tab. A message
 *   fades after a few seconds (call back with status-timeout); an error stays until the next click or key (the
 *   page says so with pointer). armReset: call back with reset-timeout after that many ms. armSlider: call back
 *   with slider-timeout for that slider after that many ms, replacing any timer it had. clearSlider: stop that timer. putBack: show the
 *   stored settings again, because the change on screen wasn't saved. A status of '' takes the current message
 *   away. spokenOnly: screen readers hear it, but it isn't drawn, because it only repeats what's already on the
 *   screen (a row's own error). spokenExtra: more for screen readers to hear after the drawn text.
 *
 * @typedef {{shortcut: {id: string, value: Shortcut|null}} | {set: {id: string, value: boolean|number}} | {reset: true}} SettingsChange
 *   a shortcut set or turned off (null), one of SETTINGS set, or everything back to the defaults
 */

/** @type {SettingsPageState} */
var SETTINGS_PAGE_START = { switchOn: false, syncBusy: false, asking: false, resetArmed: false, recorder: RECORDER_START, note: '', statusError: false, sliders: {}, unreadable: '' };

// What changes the settings. None of it works while the settings couldn't be read: saving would replace yours with
// the defaults on screen, and the store refuses to write after a failed read anyway.
var CHANGING_EVENTS = new Set( [ 'click', 'keydown', 'clear', 'set', 'sync-switch', 'sync-answer', 'reset-click', 'slider-input', 'slider-timeout' ] );

// Shown for as long as the settings can't be read
var UNREADABLE_MESSAGE = 'Couldn\'t read your settings, so nothing here can be changed right now. Your settings weren\'t lost. Reopen this page to try again.';

// How long Reset waits for its second click
var RESET_CONFIRM_MS = 4000;

// A slider is saved once it's let go, or this long after the last move (arrow keys, or holding it still), so a drag
// or a run of arrow presses is one save and one "Saved"
var SLIDER_SAVE_MS = 400;

var RECORDER_EVENTS = new Set( [ 'click', 'blur', 'keydown', 'keyup' ] );

/**
 * Every event on the settings page goes through here. Returns the new state, the effects for options.js to carry
 * out, and for key events whether they were the recorder's (options.js then keeps them from doing anything else).
 * @param {SettingsPageState} state @param {SettingsPageEvent} event @param {Settings|null} [settings] what's on screen
 * @returns {{state: SettingsPageState, effects: SettingsPageEffect[], handled: boolean}}
 */
var SettingsPage = ( state, event, settings = null ) =>
{
	const result = Page( state, event, settings );

	// Whether an error is showing now, from the last thing said
	const said = result.effects.findLast( ( effect ) => 'status' in effect );
	return said ? { ...result, state: { ...result.state, statusError: !!said.error } } : result;
};

/** Where an effect from the key recorder goes: a change to the settings */
var ChangeFor = ( effect ) => 'save' in effect
	? { change: { shortcut: { id: effect.save, value: effect.shortcut } } }
	: { change: { shortcut: { id: effect.turnOff, value: null } } };

var SliderSetting = ( id ) => SETTINGS.find( ( setting ) => setting.id === id );

var Page = ( state, event, settings ) =>
{
	const Result = ( next = {}, effects = [], handled = false ) => ( { state: { ...state, ...next }, effects, handled } );

	// Saves the value a slider was moved to, and forgets the move
	const SaveSlider = ( from, id ) => Result(
		{ sliders: { ...from.sliders, [ id ]: { dragging: !!from.sliders[ id ]?.dragging, pending: null } } },
		[ { clearSlider: id }, { change: { set: { id, value: from.sliders[ id ].pending } } } ] );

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
		// stops, that message goes; "Saved" follows once a key is saved. Starting on any row also takes away every
		// row's old refusal: you've moved on, and a red message left on a row that's still fine looks like a problem.
		const effects = state.recorder.waiting && !recorder.waiting ? [ { status: '' } ] : [];
		const starting = recorder.waiting && recorder.waiting !== state.recorder.waiting;

		if( starting )
		{
			const { name } = SHORTCUT_ACTIONS.find( ( { id } ) => id === recorder.waiting );
			effects.push( { status: `Press the new shortcut for ${name}, or Esc to cancel` } );
			recorder.refused = {};
		}

		if( effect )
		{
			effects.push( ChangeFor( effect ) );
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
			return Result( { recorder: { ...state.recorder, refused: {} } }, [ ChangeFor( { turnOff: event.id } ), { focus: `key-${event.id}` } ] );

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
				? Result( { resetArmed: false, recorder: RECORDER_START }, [ { change: { reset: true } } ] )
				: Result( { resetArmed: true }, [ { armReset: RESET_CONFIRM_MS }, { status: `Click Reset again within ${RESET_CONFIRM_MS / 1000} seconds to put back the default shortcuts and settings` } ] );

		case 'reset-timeout':
		case 'reset-blur':
			return Result( { resetArmed: false } );

		// Nothing to say when nothing changed, like turning off a shortcut that's already off. A warning about the key is
		// on its row already, so it's only added for screen readers, after "Saved".
		case 'saved':
			return Result( { note: '', recorder: { ...state.recorder, refused: {} } }, event.written ? [ state.note ? { status: 'Saved', spokenExtra: state.note } : { status: 'Saved' } ] : [] );

		case 'save-failed':
			return Result( { note: '' }, [ { putBack: true }, { status: `Couldn't save: ${event.message}`, error: true } ] );

		case 'set':
			return Result( {}, [ { change: { set: { id: event.id, value: event.value } } } ] );

		case 'slider-down':
			return Result( { sliders: { ...state.sliders, [ event.id ]: { ...state.sliders[ event.id ], dragging: true, pending: state.sliders[ event.id ]?.pending ?? null } } } );

		// The number follows the slider as it moves, and the save waits for it to stop
		case 'slider-input':
			return Result(
				{ sliders: { ...state.sliders, [ event.id ]: { dragging: !!state.sliders[ event.id ]?.dragging, pending: SliderSetting( event.id ).Valid( event.value ) } } },
				[ { armSlider: { id: event.id, ms: SLIDER_SAVE_MS } } ] );

		// Let go, or moved away from: saved straight away if it hasn't been
		case 'slider-release':
		{
			const released = { ...state, sliders: { ...state.sliders, [ event.id ]: { dragging: false, pending: state.sliders[ event.id ]?.pending ?? null } } };
			return released.sliders[ event.id ].pending === null ? Result( { sliders: released.sliders } ) : SaveSlider( released, event.id );
		}

		case 'slider-timeout':
			return state.sliders[ event.id ]?.pending == null ? Result() : SaveSlider( state, event.id );

		// A message that's been on for its few seconds goes. An error stays until the next click or key press.
		case 'status-timeout':
			return state.statusError ? Result() : Result( {}, [ { status: '' } ] );

		case 'pointer':
			return state.statusError ? Result( {}, [ { status: '' } ] ) : Result();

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
			return Result( {}, [ { status: `Copying was blocked here. The details below are selected, so press ${PLATFORM.mac ? 'Cmd' : 'Ctrl'} + C.`, error: true } ] );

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
 * Applies one change to the settings, the way SettingsStore.update wants it: edits the settings it's given and
 * gives them back, or for a reset gives back the defaults.
 * @param {Settings} settings @param {SettingsChange} change
 * @returns {Settings}
 */
var ApplyChange = ( settings, change ) =>
{
	if( 'reset' in change )
	{
		return CloneDefaults();
	}

	if( 'shortcut' in change )
	{
		settings.shortcuts[ change.shortcut.id ] = change.shortcut.value;
	}
	else
	{
		settings[ change.set.id ] = change.set.value;
	}

	return settings;
};

// What the Reset button says until it's clicked once, and the sync question's switch
var RESET_LABEL = 'Reset to defaults';

/**
 * What the page around the shortcuts shows, from its state alone (the settings may not have loaded yet): the
 * unreadable message, the sync switch and its question, and Reset. Everything is locked while the settings couldn't
 * be read, as the rows are.
 * @param {SettingsPageState} state
 */
var PageView = ( state ) =>
{
	const locked = !!state.unreadable;

	return {
		locked,
		unreadable: locked ? UNREADABLE_MESSAGE : '',
		sync: { checked: state.switchOn, disabled: locked, questionHidden: !state.asking },
		reset: { text: state.resetArmed ? 'Click again to reset' : RESET_LABEL, armed: state.resetArmed, disabled: locked },
	};
};

/**
 * A slider at this value: the value, the words for it and how far along it is, 0 to 100. Also used while it's being
 * moved, before anything is saved.
 * @param {{min: number, max: number}} setting from SETTINGS @param {number} value
 */
var SliderView = ( { min, max }, value ) => ( { value, text: SecondsText( value ), fill: ( value - min ) / ( max - min ) * 100 } );

/**
 * What the switches and the sliders show, from the page's state and the settings on screen. Like RowView,
 * options.js only puts this on the page. A slider has its value, the words for it and how far along it is (0 to 100),
 * and shows only while the switch it needs is on. Everything is locked while the settings couldn't be read.
 * @param {SettingsPageState} state @param {Settings} settings
 * @returns {{switches: Record<string, {checked: boolean, disabled: boolean}>, sliders: Record<string, {hidden: boolean, disabled: boolean, value: number, text: string, fill: number}>}}
 */
var SettingsView = ( state, settings ) =>
{
	const disabled = !!state.unreadable;
	const Of = ( kind ) => SETTINGS.filter( ( setting ) => setting.kind === kind );

	return {
		switches: Object.fromEntries( Of( 'switch' ).map( ( { id } ) => [ id, { checked: settings[ id ], disabled } ] ) ),
		sliders: Object.fromEntries( Of( 'slider' ).map( ( setting ) => [ setting.id, {
			hidden: !!setting.onlyWith && !settings[ setting.onlyWith ],
			disabled,
			...SliderView( setting, state.sliders[ setting.id ]?.pending ?? settings[ setting.id ] ),
		} ] ) ),
	};
};
