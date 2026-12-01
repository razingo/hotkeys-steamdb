'use strict';

// Everything the settings page decides, as plain functions, so tests can feed them events and check what comes
// out without a page or timing. Loaded only by options.html, after shared.js and before options.js.
//
// - RecordKey: what happens while a shortcut row waits for a new key (the key recorder)
// - SettingsPage: every event on the page, the recorder's included, with the sync switch, Reset and the status line
// - RowView: what each shortcut row shows and what a screen reader hears for it
//
// options.js only turns page events into these, carries out the effects, and puts RowView on the page.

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
	const judged = JudgeNewKey( id, shortcut, settings.shortcuts );

	if( judged.verdict === 'refused' )
	{
		return Result( End( { refused: { ...state.refused, [ id ]: judged.message } } ) );
	}

	// Warnings save anyway, the settings page shows them on the row
	return Result( End(), { save: id, shortcut } );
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
 *
 * @typedef {RecorderEvent | {type: 'clear', id: string} | {type: 'stored', syncOn: boolean} |
 *   {type: 'sync-switch', on: boolean} | {type: 'sync-answer', keep: 'this'|'synced'} |
 *   {type: 'sync-done', on: boolean, keep?: string, result: string} | {type: 'sync-failed', on: boolean, message: string} |
 *   {type: 'reset-click'} | {type: 'reset-timeout'} | {type: 'reset-blur'} |
 *   {type: 'saved', written: boolean} | {type: 'save-failed', message: string} |
 *   {type: 'details-copied'} | {type: 'details-copy-blocked'} | {type: 'details-cleared'}} SettingsPageEvent
 *   clear: the row's × button. stored: the settings store's watch reported in. sync-done and sync-failed:
 *   SettingsStore.setSync finished. saved and save-failed: SettingsStore.update finished. details-*: the About
 *   tab's bug report buttons (the clipboard itself is options.js's job).
 *
 * @typedef {{save: string, shortcut: Shortcut} | {turnOff: string} | {setSync: {on: boolean, keep?: string}} |
 *   {focus: string} | {status: string, error?: boolean} | {armReset: number} | {reset: true} | {putBack: true}} SettingsPageEffect
 *   focus is an element id. status is also what screen readers hear: the status line is a polite live region, below
 *   the tabs so it shows on every tab. A message fades after a few seconds; an error stays until the next click or key.
 *   armReset: call back with reset-timeout after that many ms. putBack: show the stored settings again,
 *   because the change on screen wasn't saved.
 */

/** @type {SettingsPageState} */
var SETTINGS_PAGE_START = { switchOn: false, syncBusy: false, asking: false, resetArmed: false, recorder: RECORDER_START, note: '' };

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

	if( RECORDER_EVENTS.has( event.type ) )
	{
		// Nothing to record into before the settings have loaded
		if( !settings )
		{
			return Result();
		}

		const recorded = RecordKey( state.recorder, /** @type {RecorderEvent} */ ( event ), settings );
		const { effect } = recorded;
		const id = state.recorder.waiting;
		const refusal = id && recorded.state.refused[ id ] && recorded.state.refused[ id ] !== state.recorder.refused[ id ] ? recorded.state.refused[ id ] : '';

		// A refused key: say why out loud too, not only in red on the row
		if( refusal )
		{
			return Result( { recorder: recorded.state }, [ { status: refusal } ], recorded.handled );
		}

		if( effect && 'save' in effect )
		{
			// Saved with a warning: the warning is said along with "Saved"
			const judged = JudgeNewKey( effect.save, effect.shortcut, settings.shortcuts );
			return Result( { recorder: recorded.state, note: judged.verdict === 'warned' ? judged.message : '' }, [ effect ], recorded.handled );
		}

		return Result( { recorder: recorded.state }, effect ? [ effect ] : [], recorded.handled );
	}

	switch( event.type )
	{
		// The row's × button: turns the shortcut off and clears an old refusal on that row. The × hides once the
		// shortcut is off, so keyboard focus moves to the row's key instead of falling to the top of the page.
		case 'clear':
			return Result( { recorder: { ...state.recorder, refused: { ...state.recorder.refused, [ event.id ]: '' } } }, [ { turnOff: event.id }, { focus: `key-${event.id}` } ] );

		// While asking which settings to keep, the switch shows "on" before sync really is, so leave it be
		case 'stored':
			return Result( state.asking ? {} : { switchOn: event.syncOn } );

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
			return Result( { syncBusy: false, asking: false, switchOn: !event.on }, [ { status: `Could not change sync: ${event.message}`, error: true } ] );

		// Reset asks for a second click, so one stray click can't wipe out your own shortcuts.
		// Resetting also stops any recording and clears the rows' refusals.
		case 'reset-click':
			return state.resetArmed
				? Result( { resetArmed: false, recorder: RECORDER_START }, [ { reset: true } ] )
				: Result( { resetArmed: true }, [ { armReset: RESET_CONFIRM_MS }, { status: `Click Reset again within ${RESET_CONFIRM_MS / 1000} seconds to reset everything` } ] );

		case 'reset-timeout':
		case 'reset-blur':
			return Result( { resetArmed: false } );

		// Nothing to say when nothing changed, like turning off a shortcut that's already off
		case 'saved':
			return Result( { note: '' }, event.written ? [ { status: state.note ? `Saved. ${state.note}` : 'Saved' } ] : [] );

		case 'save-failed':
			return Result( { note: '' }, [ { putBack: true }, { status: `Could not save: ${event.message}`, error: true } ] );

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
			label: recording ? `${name}: press the new shortcut, or Escape to cancel` : `${name} shortcut: ${shown || 'off'}. Click to change`,
			recording,
			off: !recording && !shortcut,
			canClear: !!shortcut && !recording,
			error: recorder.refused[ id ] || ( judged?.verdict === 'refused' ? judged.message : '' ),
			warning: judged?.verdict === 'warned' ? judged.message : '',
		} ];
	} ) );
};

/**
 * The text the About tab's "Copy details for a bug report" button copies: which version, browser and OS, whether
 * sync is on, every shortcut and what the rulebook says about it, the options, and the last key presses with their
 * results. Nothing here is sent anywhere; you paste it into the report yourself.
 * @param {{version: string, userAgent: string, platform: Platform, syncOn: boolean, settings: Settings, recent: KeyRecord[]}} facts
 */
var BugReportDetails = ( { version, userAgent, platform, syncOn, settings, recent } ) =>
{
	// Edge also says "Chrome" in its user agent, so it's checked first
	let browser = 'unknown browser';

	for( const [ token, name ] of [ [ 'Firefox', 'Firefox' ], [ 'Edg', 'Edge' ], [ 'Chrome', 'Chrome' ] ] )
	{
		const match = new RegExp( `${token}/(\\d+)` ).exec( userAgent );

		if( match )
		{
			browser = `${name} ${match[ 1 ]}`;
			break;
		}
	}
	const os = platform.mac ? 'Mac' : platform.windows ? 'Windows' : platform.linux ? 'Linux' : 'another OS';
	const verdicts = JudgeSettings( settings.shortcuts, platform );

	const shortcuts = SHORTCUT_ACTIONS.map( ( { id, name } ) =>
	{
		const shortcut = settings.shortcuts[ id ];
		const { verdict, reason } = verdicts[ id ];
		return `  ${name}: ${shortcut ? FormatShortcut( shortcut, platform ) : 'off'}${verdict === 'ok' ? '' : ` (${verdict}: ${reason})`}`;
	} );

	const options = OPTIONS.map( ( { id } ) => `  ${id}: ${settings[ id ] ? 'on' : 'off'}` );

	// Newest last, with the time in UTC, to the second
	const presses = recent.length
		? recent.map( ( record ) => `  ${record.time.replace( 'T', ' ' ).slice( 0, 19 )} ${record.site} ${record.action}: ${record.result}` )
		: [ '  (none yet)' ];

	return [
		`Popup Hotkeys for SteamDB ${version}`,
		`Browser: ${browser} on ${os}`,
		`Sync: ${syncOn ? 'on' : 'off'}`,
		'Shortcuts:',
		...shortcuts,
		'Options:',
		...options,
		'Last key presses:',
		...presses,
	].join( '\n' );
};
