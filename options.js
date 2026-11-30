'use strict';

// The settings page and toolbar popup. Uses SettingsStore, JudgeSettings and the shortcut lists from shared.js,
// RecordKey from key-recorder.js for what happens while a shortcut waits for a new key, and SettingsPage from
// settings-page.js for the sync switch, Reset and the status after saving. This file wires the page to those
// and draws what they say.

( () =>
{
	const list = document.getElementById( 'shortcuts' );
	const template = /** @type {HTMLTemplateElement} */ ( document.getElementById( 'shortcut-row' ) );
	const syncSettings = /** @type {HTMLInputElement} */ ( document.getElementById( 'sync-settings' ) );
	const syncChoice = document.getElementById( 'sync-choice' );
	const resetButton = document.getElementById( 'reset' );
	const status = document.getElementById( 'status' );

	// One checkbox per on/off option, marked with data-option="<its id in OPTIONS>" in options.html
	const optionBoxes = /** @type {HTMLInputElement[]} */ ( [ ...document.querySelectorAll( 'input[data-option]' ) ] );

	/**
	 * What the page shows. SettingsStore.watch at the bottom fills it in and keeps it current, also while a key
	 * is being recorded. It's only a copy for drawing: every change goes through SettingsStore.update.
	 * @type {Settings|null}
	 */
	let settings = null;

	/** The settings as the store last reported them, to put back on screen when a change couldn't be saved */
	let stored = null;

	/** The sync switch, its question, Reset's two clicks (settings-page.js) */
	let page = SETTINGS_PAGE_START;
	let resetTimer = 0;
	const RESET_LABEL = resetButton.textContent;

	/** What the key recorder (key-recorder.js) is doing: which row waits for a key, its preview, refusals, the held key */
	let recorder = RECORDER_START;

	/** @type {Record<string, {key: HTMLButtonElement, clear: HTMLButtonElement, error: HTMLElement, warning: HTMLElement}>} */
	const rows = {};

	let statusTimer = 0;

	const ShowStatus = ( text ) =>
	{
		status.textContent = text;
		clearTimeout( statusTimer );
		statusTimer = setTimeout( () => status.textContent = '', 2000 );
	};

	/**
	 * Makes one change. It's shown right away, then the store applies it to what's stored now, so a change that
	 * arrived from another window or computer in the meantime isn't overwritten. The store's answer comes back
	 * through watch. If the settings can't be read, nothing is written.
	 * @param {( settings: Settings ) => Settings|void} change
	 */
	const Change = async( change ) =>
	{
		// On a copy, so the stored settings are still there to put back if saving fails
		if( settings )
		{
			const copy = JSON.parse( JSON.stringify( settings ) );
			settings = change( copy ) ?? copy;
			Render();
		}

		try
		{
			Page( { type: 'saved', written: await SettingsStore.update( change ) } );
		}
		catch( error )
		{
			Page( { type: 'save-failed', message: error.message } );
		}
	};

	/** Turns sync on or off through the store, and tells SettingsPage how it went */
	const RunSync = async( { on, keep } ) =>
	{
		try
		{
			Page( { type: 'sync-done', on, keep, result: await SettingsStore.setSync( on, keep ) } );
		}
		catch( error )
		{
			Page( { type: 'sync-failed', on, message: error.message } );
		}
	};

	/**
	 * Hands one event to SettingsPage, draws its new state, then carries out what it asks for
	 * @param {SettingsPageEvent} event
	 */
	const Page = ( event ) =>
	{
		const { state, effects } = SettingsPage( page, event );
		page = state;
		Render();

		for( const effect of effects )
		{
			if( 'setSync' in effect )
			{
				RunSync( effect.setSync );
			}
			else if( 'focus' in effect )
			{
				document.getElementById( effect.focus ).focus();
			}
			else if( 'status' in effect )
			{
				ShowStatus( effect.status );
			}
			else if( 'armReset' in effect )
			{
				clearTimeout( resetTimer );
				resetTimer = setTimeout( () => Page( { type: 'reset-timeout' } ), effect.armReset );
			}
			else if( 'reset' in effect )
			{
				clearTimeout( resetTimer );
				recorder = RECORDER_START;
				Change( () => CloneDefaults() );
			}
			else if( 'putBack' in effect )
			{
				settings = stored;
				Render();
			}
		}
	};

	const Render = () =>
	{
		syncSettings.checked = page.switchOn;
		syncChoice.hidden = !page.asking;
		resetButton.textContent = page.resetArmed ? 'Click again to reset' : RESET_LABEL;
		resetButton.classList.toggle( 'confirm', page.resetArmed );

		if( !settings )
		{
			return;
		}

		// Stored shortcuts can break the rules too: synced from a Mac, or saved by an older version
		const verdicts = JudgeSettings( settings.shortcuts );

		for( const { id, name } of SHORTCUT_ACTIONS )
		{
			const { key, clear, error, warning } = rows[ id ];
			const shortcut = settings.shortcuts[ id ];
			const isRecording = recorder.waiting === id;

			key.classList.toggle( 'recording', isRecording );
			key.classList.toggle( 'off', !isRecording && !shortcut );

			if( isRecording )
			{
				// Only modifiers held so far, like "Ctrl + …", or the prompt
				key.textContent = recorder.preview ? `${ModifierNames( recorder.preview ).join( ' + ' )} + …` : 'Press a key…';
				key.setAttribute( 'aria-label', `${name}: press the new shortcut, or Escape to cancel` );
			}
			else
			{
				key.textContent = shortcut ? FormatShortcut( shortcut ) : 'Off';
				key.setAttribute( 'aria-label', `${name} shortcut: ${shortcut ? FormatShortcut( shortcut ) : 'off'}. Click to change` );
			}

			clear.disabled = !shortcut || isRecording;

			const judged = isRecording ? null : verdicts[ id ];

			const errorText = recorder.refused[ id ] || ( judged?.verdict === 'refused' ? judged.message : '' );
			error.textContent = errorText;
			error.hidden = !errorText;

			warning.textContent = judged?.verdict === 'warned' ? judged.message : '';
			warning.hidden = !warning.textContent;
		}

		for( const box of optionBoxes )
		{
			box.checked = settings[ box.dataset.option ];
		}
	};

	/**
	 * Hands one event to the key recorder, draws what it says, and saves what it asks for.
	 * Returns whether the event was the recorder's, so options.js can keep it from doing anything else.
	 * @param {RecorderEvent} event
	 */
	const Record = ( event ) =>
	{
		if( !settings )
		{
			return false;
		}

		const { state, effect, handled } = RecordKey( recorder, event, settings );
		recorder = state;

		if( effect && 'save' in effect )
		{
			Change( ( s ) =>
			{
				s.shortcuts[ effect.save ] = effect.shortcut;
			} );
		}
		else if( effect && 'turnOff' in effect )
		{
			Change( ( s ) =>
			{
				s.shortcuts[ effect.turnOff ] = null;
			} );
		}
		else
		{
			Render();
		}

		return handled;
	};

	for( const action of SHORTCUT_ACTIONS )
	{
		const row = /** @type {DocumentFragment} */ ( template.content.cloneNode( true ) );
		const key = row.querySelector( '.key' );
		const clear = row.querySelector( '.clear' );
		const error = row.querySelector( '.row-error' );
		const warning = row.querySelector( '.row-warning' );
		const description = row.querySelector( '.row-description' );

		row.querySelector( '.row-name' ).textContent = action.name;
		description.textContent = action.description;
		description.id = `desc-${action.id}`;
		key.setAttribute( 'aria-describedby', description.id );
		clear.setAttribute( 'aria-label', `Turn off ${action.name} shortcut` );

		// detail is 0 for clicks made by the keyboard (Space or Enter on the focused button)
		key.addEventListener( 'click', ( e ) => Record( { type: 'click', id: action.id, byKeyboard: e.detail === 0 } ) );
		key.addEventListener( 'blur', () => Record( { type: 'blur', id: action.id } ) );

		clear.addEventListener( 'click', () =>
		{
			recorder = { ...recorder, refused: { ...recorder.refused, [ action.id ]: '' } };
			Change( ( s ) =>
			{
				s.shortcuts[ action.id ] = null;
			} );
		} );

		rows[ action.id ] = { key, clear, error, warning };
		list.append( row );
	}

	// Captured before anything else on the page, so keys meant for the recorder don't also scroll or press buttons
	document.addEventListener( 'keydown', ( e ) =>
	{
		if( Record( e ) )
		{
			e.preventDefault();
			e.stopPropagation();
		}
	}, true );

	document.addEventListener( 'keyup', ( e ) => Record( e ) );

	for( const box of optionBoxes )
	{
		box.addEventListener( 'change', () =>
		{
			const option = box.dataset.option;
			const on = box.checked;
			Change( ( s ) =>
			{
				s[ option ] = on;
			} );
		} );
	}

	syncSettings.addEventListener( 'change', () => Page( { type: 'sync-switch', on: syncSettings.checked } ) );
	document.getElementById( 'sync-keep-this' ).addEventListener( 'click', () => Page( { type: 'sync-answer', keep: 'this' } ) );
	document.getElementById( 'sync-keep-synced' ).addEventListener( 'click', () => Page( { type: 'sync-answer', keep: 'synced' } ) );

	resetButton.addEventListener( 'click', () => Page( { type: 'reset-click' } ) );
	resetButton.addEventListener( 'blur', () =>
	{
		clearTimeout( resetTimer );
		Page( { type: 'reset-blur' } );
	} );

	// Shows the stored settings, and keeps them current when they change in another window (the popup and the
	// settings tab both open) or on another computer through sync. That includes while a key is being recorded:
	// the other rows update, and the row being recorded keeps waiting for its key.
	SettingsStore.watch( ( latest, syncOn ) =>
	{
		settings = latest;
		stored = latest;
		Page( { type: 'stored', syncOn } );
	} );
} )();
