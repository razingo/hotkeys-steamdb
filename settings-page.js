'use strict';

// Needs: SHORTCUT_ACTIONS, SETTINGS, IsInUse and CloneDefaults from shared.js; PLATFORM, ModifierNames, FormatShortcut and
// JudgeSettings from rulebook.js; RecordKey and RECORDER_START from key-recorder.js
//
// Everything the settings page decides, as plain functions, so tests can feed them events and check what comes
// out without a page or timing. Loaded only by options.html, after key-recorder.js and before options.js.
//
// - SettingsPage: every event on the page, the recorder's included (key-recorder.js), with the sync switch, Reset,
//   the sliders' saving and the status line
// - RowView: what each shortcut row shows and what a screen reader hears for it
// - PageView and SettingsView: what the sync switch, Reset, the switches and the cooldown slider show
// - ApplyChange: one change to the settings
// - SecondsText: a length of time the way the page and the README write it
//
// options.js only turns page events into these, carries out the effects, and puts the views on the page.
//
// Only those names are shared (and SETTINGS_PAGE_START). Everything else stays inside.

var { SETTINGS_PAGE_START, SettingsPage, RowView, SecondsText, ApplyChange, PageView, SettingsView } = ( () =>
{
	// The page around the recorder: the sync switch and its "which settings to keep?" question, Reset's two clicks,
	// and what the status line says. SettingsPage takes every event on the settings page, the recorder's included.

	/**
	 * @typedef {object} SettingsPageState
	 * @property {boolean} switchOn what the sync switch shows
	 * @property {boolean} syncBusy a sync change is running; flicking the switch meanwhile is ignored
	 * @property {boolean} asking the "which settings to keep?" question is showing
	 * @property {boolean} resetArmed Reset was clicked once; a second click within a few seconds resets
	 * @property {boolean} resetKeyHeld Reset was armed by a key that hasn't been let go yet, so its keyboard clicks
	 *   (Enter repeats, one per repeat) aren't the second click
	 * @property {RecorderState} recorder what the key recorder is doing
	 * @property {string} note a warning about the key just recorded, said along with "Saved" once it's saved
	 * @property {boolean} statusError the status line is showing an error, which stays until the next click or key
	 * @property {Record<string, number>} sliders per slider setting that was moved: the value moved to, not saved yet
	 * @property {string} unreadable why the settings couldn't be read, or '' when they could. Until a read works,
	 *   what's on screen are the defaults, not yours, so nothing can be changed.
	 * @property {boolean} syncOff sync is known to be off, so turning it off here is no way out of an unreadable read
	 * @property {SyncWait} syncWait where a new install's wait for its synced settings stands (store.js)
	 *
	 * @typedef {RecorderEvent | {type: 'clear', id: string} | {type: 'stored', syncOn: boolean|null, readError?: string, syncWait?: SyncWait} |
	 *   {type: 'sync-switch', on: boolean} | {type: 'sync-answer', keep: 'this'|'synced'} |
	 *   {type: 'sync-done', on: boolean, keep?: string, result: string} | {type: 'sync-failed', on: boolean, message: string, uploaded?: boolean} |
	 *   {type: 'reset-click', byKeyboard?: boolean} | {type: 'reset-timeout'} | {type: 'reset-blur'} |
	 *   {type: 'use-defaults'} | {type: 'defaults-done', start?: 'own'|'defaults'} | {type: 'defaults-failed', message: string} |
	 *   {type: 'saved', written: boolean} | {type: 'save-failed', message: string} |
	 *   {type: 'set', id: string, value: boolean|number} | {type: 'status-timeout'} | {type: 'pointer'} |
	 *   {type: 'slider-input', id: string, value: number} | {type: 'slider-release', id: string} |
	 *   {type: 'slider-timeout', id: string} |
	 *   {type: 'details-copy'} | {type: 'details-copied'} | {type: 'details-copy-blocked'} |
	 *   {type: 'details-failed', message: string} | {type: 'details-clear'} | {type: 'details-cleared'} |
	 *   {type: 'details-clear-failed', message: string}} SettingsPageEvent
	 *   clear: the row's × button. stored: the settings store's watch reported in (syncOn is null when even that
	 *   couldn't be read). sync-done and sync-failed: SettingsStore.setSync finished (uploaded: it failed after the
	 *   upload). reset-click: byKeyboard for Enter or Space on the focused button. use-defaults: the unreadable notice's
	 *   button; defaults-done (start: which settings it started from) and defaults-failed: SettingsStore.useDefaultsHere
	 *   finished. saved and save-failed: SettingsStore.update finished. set: a switch of SETTINGS (shared.js) changed to
	 *   a new value (sliders have their own events). The slider events: moved (arrow keys count), let go or moved
	 *   away from, and the save timer ran out. status-timeout: a message was on for its few seconds. pointer: a click or
	 *   key press is about to be handled (so a standing error can go). details-copy and details-clear: the About
	 *   tab's bug report buttons; details-copied and the rest say how that went (the clipboard and storage are
	 *   options.js's job).
	 *
	 * @typedef {{change: SettingsChange} | {setSync: {on: boolean, keep?: string}} | {focus: string} | {focusSelectedTab: true} |
	 *   {status: string, error?: boolean, spokenOnly?: boolean, spokenExtra?: string, fadeMs?: number, stays?: boolean} | {armReset: number} | {armStatus: number} |
	 *   {armSlider: {id: string, ms: number}} | {clearSlider: string} |
	 *   {putBack: true} | {copyDetails: true} | {clearDetails: true} | {useDefaults: true}} SettingsPageEffect
	 *   change: change the stored settings like this (ApplyChange). focus is an element id; focusSelectedTab is the tab
	 *   that's showing. status is also what screen
	 *   readers hear: the status line is a polite live region, outside the tab panels so it shows on every tab. A message
	 *   fades after a few seconds (armStatus: call back with status-timeout after that many ms, replacing any
	 *   timer it had; fadeMs on a status says how long it stays instead, which is how Reset's message lasts as long as
	 *   Reset waits; stays on a status means it doesn't fade, like the recording prompt that lasts as long as recording);
	 *   an error stays until the next click or key (the page says so with pointer).
	 *   armReset: call back with reset-timeout after that many ms. armSlider: call back
	 *   with slider-timeout for that slider after that many ms, replacing any timer it had. clearSlider: stop that
	 *   timer. putBack: show the stored settings again, because the change on screen wasn't saved. A status of '' takes the current message
	 *   away. spokenOnly: screen readers hear it, but it isn't drawn, because it only repeats what's already on the
	 *   screen (a row's own error). spokenExtra: more for screen readers to hear after the drawn text. useDefaults: call
	 *   SettingsStore.useDefaultsHere.
	 *
	 * @typedef {{shortcut: {id: string, value: Shortcut|null}} | {set: {id: string, value: boolean|number}} | {reset: true}} SettingsChange
	 *   a shortcut set or turned off (null), one of SETTINGS set, or everything back to the defaults
	 */

	/** @type {SettingsPageState} */
	const SETTINGS_PAGE_START = { switchOn: false, syncBusy: false, asking: false, resetArmed: false, resetKeyHeld: false, recorder: RECORDER_START, note: '', statusError: false, sliders: {}, unreadable: '', syncOff: false, syncWait: '' };

	// What changes the settings. None of it works while the settings couldn't be read: saving would replace yours with
	// the defaults on screen, and the store refuses to write after a failed read anyway.
	const CHANGING_EVENTS = new Set( [ 'click', 'keydown', 'clear', 'set', 'sync-switch', 'sync-answer', 'reset-click', 'slider-input', 'slider-release', 'slider-timeout' ] );

	// Shown for as long as the settings can't be read. The way out, turning sync off here, only when sync isn't known to be off already.
	const UNREADABLE_MESSAGE = 'Couldn\'t read your settings, so nothing here can be changed right now. Your settings weren\'t lost. Reopen this page to try again.';
	const UNREADABLE_WAY_OUT = ' or if it keeps happening, turn sync off in this browser for now.';

	// How long Reset waits for its second click
	const RESET_CONFIRM_MS = 4000;

	// How long a message stays on the status line
	const STATUS_MS = 3000;

	// A slider is saved once it's let go, or this long after the last move (arrow keys, or holding it still), so a drag
	// or a run of arrow presses is one save and one "Saved"
	const SLIDER_SAVE_MS = 400;

	const RECORDER_EVENTS = new Set( [ 'click', 'blur', 'keydown', 'keyup' ] );

	// What a row waiting for a key says, out loud in the status line and as the key's name. One wording for both.
	const RecordingText = ( name ) => `Press the new shortcut for ${name}, or Esc or Tab to cancel`;

	/**
	 * Every event on the settings page goes through here. Returns the new state, the effects for options.js to carry
	 * out, and for key events whether they were the recorder's (options.js then keeps them from doing anything else).
	 * @param {SettingsPageState} state @param {SettingsPageEvent} event @param {Settings|null} [settings] what's on screen
	 * @returns {{state: SettingsPageState, effects: SettingsPageEffect[], handled: boolean}}
	 */
	const SettingsPage = ( state, event, settings = null ) =>
	{
		const result = Page( state, event, settings );

		// Whether an error is showing now, from the last thing said. A message fades; an error or an empty one doesn't.
		const said = result.effects.findLast( ( effect ) => 'status' in effect );

		if( !said )
		{
			return result;
		}

		const fades = said.status !== '' && !said.error && !said.stays;
		return { ...result, state: { ...result.state, statusError: !!said.error }, effects: fades ? [ ...result.effects, { armStatus: said.fadeMs ?? STATUS_MS } ] : result.effects };
	};

	/** Where an effect from the key recorder goes: a change to the settings */
	const ChangeFor = ( effect ) => 'save' in effect
		? { change: { shortcut: { id: effect.save, value: effect.shortcut } } }
		: { change: { shortcut: { id: effect.turnOff, value: null } } };

	const SliderSetting = ( id ) => SETTINGS.find( ( setting ) => setting.id === id );

	// The real work behind SettingsPage: one event in, the new state and the effects out. It never arms the status
	// line's fade itself, SettingsPage adds that from whatever was said last.
	const Page = ( state, event, settings ) =>
	{
		const Result = ( next = {}, effects = [], handled = false ) => ( { state: { ...state, ...next }, effects, handled } );

		// Saves the value a slider was moved to, and forgets the move
		const SaveSlider = ( id ) =>
		{
			const { [ id ]: value, ...rest } = state.sliders;
			return Result( { sliders: rest }, [ { clearSlider: id }, { change: { set: { id, value } } } ] );
		};

		if( state.unreadable && CHANGING_EVENTS.has( event.type ) )
		{
			return Result();
		}

		if( RECORDER_EVENTS.has( event.type ) )
		{
			// Any key let go means the next keyboard click on Reset is a fresh press, not the one that armed it
			if( event.type === 'keyup' && state.resetKeyHeld )
			{
				state = { ...state, resetKeyHeld: false };
			}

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
				effects.push( { status: RecordingText( name ), stays: true } );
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
					// Also stops recording (and its prompt), Reset's second click, the sync question and a slider that was moved
					// but not saved yet, none of which could finish now
					return Result(
						{ unreadable: event.readError, syncOff: event.syncOn === false, recorder: RECORDER_START, resetArmed: false, asking: false, sliders: {} },
						[ ...Object.keys( state.sliders ).map( ( id ) => ( { clearSlider: id } ) ), ...( state.recorder.waiting ? [ { status: '' } ] : [] ) ] );
				}

				// A new install's synced settings arrived different from the ones changed here: ask which to keep, with the
				// question sync already has, unless a sync change is running (its end decides). Focus isn't moved, since
				// this can come in while you're doing something else on the page.
				if( event.syncWait === 'conflict' && !state.syncBusy )
				{
					return Result( { unreadable: '', syncOff: false, syncWait: 'conflict', asking: true, switchOn: true } );
				}

				// While asking which settings to keep, or while a sync change is running (turning sync on writes to synced storage
				// first, so the page re-reads while the flag still says off), the switch shows "on" before sync really is, so
				// leave it be: the end of the change decides
				return Result( { unreadable: '', syncOff: false, syncWait: event.syncWait ?? '', ...( state.asking || state.syncBusy ? {} : { switchOn: !!event.syncOn } ) } );

			case 'sync-switch':
				// One sync change at a time: a flick while one is running is undone on screen, so a late
				// "which settings to keep?" can't show up with the switch off. (The switch isn't disabled for this,
				// because disabling it would throw keyboard focus off it.)
				if( state.syncBusy )
				{
					return Result();
				}

				// Switched off again while we were asking: nothing was changed yet, so just stop asking. Unless the store
				// itself is asking (a new install's synced settings arrived different): then off is the answer, and this
				// browser keeps its own.
				if( !event.on && state.asking && state.syncWait !== 'conflict' )
				{
					return Result( { switchOn: false, asking: false } );
				}

				return Result( { switchOn: event.on, syncBusy: true, asking: false }, [ { setSync: { on: event.on } } ] );

			case 'sync-answer':
				// A second click on an answer (a double click) while the first is being carried out does nothing
				if( state.syncBusy )
				{
					return Result();
				}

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
			{
				// Turning it on uploads first, so it can fail with this browser's settings already on the others: say so
				const message = !event.on ? `Couldn't turn sync off: ${event.message}`
					: event.uploaded ? `Your settings were uploaded to sync, but sync couldn't be turned on in this browser: ${event.message}. Try the switch again.`
						: `Couldn't turn sync on: ${event.message}`;

				// The question hides when it fails, so keyboard focus goes back to the switch like after an answer
				return Result( { syncBusy: false, asking: false, switchOn: !event.on }, [ ...( state.asking ? [ { focus: 'sync-settings' } ] : [] ), { status: message, error: true } ] );
			}

			// Reset asks for a second click, so one stray click can't wipe out your own shortcuts. Held Enter clicks once
			// per repeat, so a keyboard click only counts as the second once a key has been let go since the first.
			// Resetting also stops any recording and clears the rows' refusals.
			case 'reset-click':
				if( state.resetArmed && event.byKeyboard && state.resetKeyHeld )
				{
					return Result();
				}

				return state.resetArmed
					? Result( { resetArmed: false, resetKeyHeld: false, recorder: RECORDER_START }, [ { change: { reset: true } } ] )
					: Result( { resetArmed: true, resetKeyHeld: !!event.byKeyboard }, [ { armReset: RESET_CONFIRM_MS }, { status: `Click again within ${RESET_CONFIRM_MS / 1000} seconds to put back the default shortcuts and settings`, fadeMs: RESET_CONFIRM_MS } ] );

			case 'reset-timeout':
			case 'reset-blur':
				return Result( { resetArmed: false, resetKeyHeld: false } );

			// The only thing that works while the settings can't be read, and only on a click: sync off here, starting from
			// this browser's own earlier settings or the defaults. One at a time, like the sync switch. Not when sync is
			// known to be off: the button is hidden then, since it could only fail.
			case 'use-defaults':
				return state.unreadable && !state.syncOff && !state.syncBusy ? Result( { syncBusy: true }, [ { useDefaults: true } ] ) : Result();

			// The button hides once the settings read again, so keyboard focus goes to the tab you're on instead of getting lost
			case 'defaults-done':
				return Result( { syncBusy: false, switchOn: false }, [ { focusSelectedTab: true }, { status: event.start === 'own'
					? 'Sync turned off. This browser uses its own earlier settings now, and your synced ones are still there for when you turn sync back on.'
					: 'Sync turned off. This browser uses the default settings now, and your synced ones are still there for when you turn sync back on.' } ] );

			// The button was disabled while it ran, which drops keyboard focus, so it goes back there
			case 'defaults-failed':
				return Result( { syncBusy: false }, [ { focus: 'use-defaults' }, { status: `Couldn't turn sync off in this browser: ${event.message}`, error: true } ] );

			// Nothing to say when nothing changed, like turning off a shortcut that's already off. A warning about the key is
			// on its row already, so it's only added for screen readers, after "Saved".
			case 'saved':
				return Result( { note: '', recorder: { ...state.recorder, refused: {} } }, event.written ? [ state.note ? { status: 'Saved', spokenExtra: state.note } : { status: 'Saved' } ] : [] );

			case 'save-failed':
				return Result( { note: '' }, [ { putBack: true }, { status: `Couldn't save: ${event.message}`, error: true } ] );

			case 'set':
				return Result( {}, [ { change: { set: { id: event.id, value: event.value } } } ] );

			// The number follows the slider as it moves, and the save waits for it to stop
			case 'slider-input':
				return Result(
					{ sliders: { ...state.sliders, [ event.id ]: SliderSetting( event.id ).Valid( event.value ) } },
					[ { armSlider: { id: event.id, ms: SLIDER_SAVE_MS } } ] );

			// Let go, or moved away from, or the save timer ran out: saved now, if there's anything to save
			case 'slider-release':
			case 'slider-timeout':
				return event.id in state.sliders ? SaveSlider( event.id ) : Result();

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
				return Result( {}, [ { status: `Couldn't get the details: ${event.message}`, error: true } ] );

			case 'details-clear-failed':
				return Result( {}, [ { status: `Couldn't clear the shortcut presses: ${event.message}`, error: true } ] );

			case 'details-copied':
				return Result( {}, [ { status: 'Copied, now paste it into your bug report' } ] );

			// The details are shown and selected below the buttons, so they can still be copied by hand
			case 'details-copy-blocked':
				return Result( {}, [ { status: `Copying was blocked here, but the details below are selected, so press ${PLATFORM.mac ? 'Cmd' : 'Ctrl'} + C`, error: true } ] );

			case 'details-cleared':
				return Result( {}, [ { status: 'Cleared the shortcut presses' } ] );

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
	const RowView = ( state, settings, platform = PLATFORM ) =>
	{
		// Stored shortcuts can break the rules too: synced from a Mac, or saved by an older version
		const verdicts = JudgeSettings( settings.shortcuts, platform );
		const { recorder } = state;

		// Clicking does nothing while the settings couldn't be read, so the label doesn't offer it then
		const offer = state.unreadable ? '' : '. Click to change';

		return Object.fromEntries( SHORTCUT_ACTIONS.map( ( { id, name } ) =>
		{
			const shortcut = settings.shortcuts[ id ];
			const recording = recorder.waiting === id;
			const judged = recording ? null : verdicts[ id ];
			const shown = shortcut ? FormatShortcut( shortcut, platform ) : '';

			return [ id, {
				// Only modifiers held so far, like "Ctrl + …", or the prompt
				text: recording ? ( recorder.preview ? `${ModifierNames( recorder.preview, platform ).join( ' + ' )} + …` : 'Press a key…' ) : ( shown || 'Off' ),
				label: recording ? RecordingText( name ) : shown ? `${name} shortcut: ${shown}${offer}` : `${name} shortcut is off${offer}`,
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
	const SecondsText = ( ms, beforeNoun = false ) => beforeNoun ? `${ms / 1000}-second` : `${ms / 1000} ${ms === 1000 ? 'second' : 'seconds'}`;

	/**
	 * Applies one change to the settings, the way SettingsStore.update wants it: edits the settings it's given and
	 * gives them back, or for a reset gives back the defaults.
	 * @param {Settings} settings @param {SettingsChange} change
	 * @returns {Settings}
	 */
	const ApplyChange = ( settings, change ) =>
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

	// What the Reset button says until it's clicked once
	const RESET_LABEL = 'Reset to defaults';

	/**
	 * What the page around the shortcuts shows, from its state alone (the settings may not have loaded yet): the
	 * unreadable message and its button, the sync switch, its question and the note while a new install waits for its
	 * synced settings, and Reset. Everything is locked while the settings couldn't be read, as the rows are.
	 * @param {SettingsPageState} state
	 */
	const PageView = ( state ) =>
	{
		const locked = !!state.unreadable;

		return {
			locked,
			unreadable: !locked ? '' : state.syncOff ? UNREADABLE_MESSAGE : UNREADABLE_MESSAGE.replace( /\.$/, `,${UNREADABLE_WAY_OUT}` ),
			useDefaults: { disabled: state.syncBusy, hidden: state.syncOff },
			sync: { checked: state.switchOn, disabled: locked, questionHidden: !state.asking, answersDisabled: state.syncBusy, waiting: !locked && state.syncWait === 'waiting' },
			reset: { text: state.resetArmed ? 'Click again to reset' : RESET_LABEL, armed: state.resetArmed, disabled: locked },
		};
	};

	/**
	 * A slider at this value: the value, the words for it and how far along it is, 0 to 100. Also used while it's being
	 * moved, before anything is saved.
	 * @param {{min: number, max: number}} setting from SETTINGS @param {number} value
	 */
	const SliderView = ( { min, max }, value ) => ( { value, text: SecondsText( value ), fill: ( value - min ) / ( max - min ) * 100 } );

	/**
	 * What the switches and the sliders show, from the page's state and the settings on screen. Like RowView,
	 * options.js only puts this on the page. A slider has its value, the words for it and how far along it is (0 to 100),
	 * and shows only while the switch it needs is on. Everything is locked while the settings couldn't be read.
	 * @param {SettingsPageState} state @param {Settings} settings
	 * @returns {{switches: Record<string, {checked: boolean, disabled: boolean}>, sliders: Record<string, {hidden: boolean, disabled: boolean, value: number, text: string, fill: number}>}}
	 */
	const SettingsView = ( state, settings ) =>
	{
		const disabled = !!state.unreadable;
		const Of = ( kind ) => SETTINGS.filter( ( setting ) => setting.kind === kind );

		return {
			switches: Object.fromEntries( Of( 'switch' ).map( ( { id } ) => [ id, { checked: settings[ id ], disabled } ] ) ),
			sliders: Object.fromEntries( Of( 'slider' ).map( ( setting ) => [ setting.id, {
				hidden: !IsInUse( setting, settings ),
				disabled,
				...SliderView( setting, state.sliders[ setting.id ] ?? settings[ setting.id ] ),
			} ] ) ),
		};
	};

	// The waits, for the tests to read instead of copying them (the page tests run on a pretend clock)
	Object.assign( SettingsPage, { TIMINGS: { RESET_CONFIRM_MS, STATUS_MS, SLIDER_SAVE_MS } } );

	return { SETTINGS_PAGE_START, SettingsPage, RowView, SecondsText, ApplyChange, PageView, SettingsView };
} )();
