'use strict';

// The settings page's own state, apart from recording keys (that's key-recorder.js): the sync switch and its
// "which settings to keep?" question, Reset's two clicks, and what the status line says after saving.
// Loaded only by options.html, before options.js.
//
// Like the key recorder, it's one plain function: SettingsPage( state, event ) returns the new state and a list of
// effects for options.js to carry out. Tests feed it lists of events, without a page or real timers.

/**
 * @typedef {object} SettingsPageState
 * @property {boolean} switchOn what the sync switch shows
 * @property {boolean} syncBusy a sync change is running; flicking the switch meanwhile is ignored
 * @property {boolean} asking the "which settings to keep?" question is showing
 * @property {boolean} resetArmed Reset was clicked once; a second click within a few seconds resets
 *
 * @typedef {{type: 'stored', syncOn: boolean} | {type: 'sync-switch', on: boolean} | {type: 'sync-answer', keep: 'this'|'synced'} |
 *   {type: 'sync-done', on: boolean, keep?: string, result: string} | {type: 'sync-failed', on: boolean, message: string} |
 *   {type: 'reset-click'} | {type: 'reset-timeout'} | {type: 'reset-blur'} |
 *   {type: 'saved', written: boolean} | {type: 'save-failed', message: string}} SettingsPageEvent
 *   stored: the settings store's watch reported in. sync-done and sync-failed: SettingsStore.setSync finished.
 *   saved and save-failed: SettingsStore.update finished.
 *
 * @typedef {{setSync: {on: boolean, keep?: string}} | {focus: string} | {status: string} | {armReset: number} |
 *   {reset: true} | {putBack: true}} SettingsPageEffect
 *   focus is an element id. armReset: call back with reset-timeout after that many ms. putBack: show the stored
 *   settings again, because the change on screen wasn't saved.
 */

/** @type {SettingsPageState} */
var SETTINGS_PAGE_START = { switchOn: false, syncBusy: false, asking: false, resetArmed: false };

// How long Reset waits for its second click
var RESET_CONFIRM_MS = 4000;

/**
 * @param {SettingsPageState} state @param {SettingsPageEvent} event
 * @returns {{state: SettingsPageState, effects: SettingsPageEffect[]}}
 */
var SettingsPage = ( state, event ) =>
{
	const Result = ( next = {}, effects = [] ) => ( { state: { ...state, ...next }, effects } );

	switch( event.type )
	{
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
			return Result( { syncBusy: false, asking: false, switchOn: !event.on }, [ { status: `Could not change sync: ${event.message}` } ] );

		// Reset asks for a second click, so one stray click can't wipe out your own shortcuts
		case 'reset-click':
			return state.resetArmed
				? Result( { resetArmed: false }, [ { reset: true } ] )
				: Result( { resetArmed: true }, [ { armReset: RESET_CONFIRM_MS } ] );

		case 'reset-timeout':
		case 'reset-blur':
			return Result( { resetArmed: false } );

		// Nothing to say when nothing changed, like turning off a shortcut that's already off
		case 'saved':
			return Result( {}, event.written ? [ { status: 'Saved' } ] : [] );

		case 'save-failed':
			return Result( {}, [ { putBack: true }, { status: `Could not save: ${event.message}` } ] );

		default:
			return Result();
	}
};
