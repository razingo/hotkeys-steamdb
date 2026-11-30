'use strict';

// The settings page and toolbar popup. Uses SettingsStore, JudgeShortcut and the shortcut lists from shared.js,
// and RecordKey from key-recorder.js for what happens while a shortcut waits for a new key.

( () =>
{
	const list = document.getElementById( 'shortcuts' );
	const template = /** @type {HTMLTemplateElement} */ ( document.getElementById( 'shortcut-row' ) );
	const storeInBackground = /** @type {HTMLInputElement} */ ( document.getElementById( 'store-in-background' ) );
	const steamStorePages = /** @type {HTMLInputElement} */ ( document.getElementById( 'steam-store-pages' ) );
	const syncSettings = /** @type {HTMLInputElement} */ ( document.getElementById( 'sync-settings' ) );
	const resetButton = document.getElementById( 'reset' );
	const status = document.getElementById( 'status' );

	/**
	 * What the page shows. SettingsStore.watch at the bottom fills it in and keeps it current, also while a key
	 * is being recorded. It's only a copy for drawing: every change goes through SettingsStore.update.
	 * @type {Settings|null}
	 */
	let settings = null;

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
		if( settings )
		{
			settings = change( settings ) ?? settings;
			Render();
		}

		try
		{
			await SettingsStore.update( change );
			ShowStatus( 'Saved' );
		}
		catch( error )
		{
			ShowStatus( `Could not save: ${error.message}` );
		}
	};

	const Render = () =>
	{
		if( !settings )
		{
			return;
		}

		for( const [ index, { id, name } ] of SHORTCUT_ACTIONS.entries() )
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

			// Stored shortcuts can break the rules too: synced from a Mac, or saved by an older version.
			// Earlier actions win a shared key, because content.js uses the first one that matches.
			const others = SHORTCUT_ACTIONS.slice( 0, index ).map( ( other ) => ( { name: other.name, shortcut: settings.shortcuts[ other.id ] } ) );
			const judged = isRecording ? null : JudgeShortcut( shortcut, { action: name, others } );

			const errorText = recorder.refused[ id ] || ( judged?.verdict === 'refused' ? judged.message : '' );
			error.textContent = errorText;
			error.hidden = !errorText;

			warning.textContent = judged?.verdict === 'warned' ? judged.message : '';
			warning.hidden = !warning.textContent;
		}

		storeInBackground.checked = settings.storeInBackground;
		steamStorePages.checked = settings.steamStorePages;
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

	// Each checkbox and the option in OPTIONS (shared.js) it switches
	for( const [ checkbox, option ] of [ [ storeInBackground, 'storeInBackground' ], [ steamStorePages, 'steamStorePages' ] ] )
	{
		checkbox.addEventListener( 'change', () =>
		{
			const on = checkbox.checked;
			Change( ( s ) =>
			{
				s[ option ] = on;
			} );
		} );
	}

	const syncChoice = document.getElementById( 'sync-choice' );

	/** Turns sync on or off; keep says which settings win if the synced ones differ from this browser's */
	const ChangeSync = async( enabled, keep ) =>
	{
		try
		{
			const result = await SettingsStore.setSync( enabled, keep );

			// Different settings on both sides: ask before replacing either. The switch stays on while asking.
			if( result === 'conflict' )
			{
				syncChoice.hidden = false;
				document.getElementById( 'sync-keep-this' ).focus();
				return;
			}

			syncChoice.hidden = true;
			syncSettings.checked = enabled;

			// The store's watch below brings in the synced settings
			if( result === 'adopted' )
			{
				ShowStatus( 'Sync turned on, using the synced settings' );
			}
			else
			{
				ShowStatus( enabled ? 'Sync turned on' : 'Sync turned off' );
			}
		}
		catch( error )
		{
			syncChoice.hidden = true;
			syncSettings.checked = !enabled;
			ShowStatus( `Could not change sync: ${error.message}` );
		}
	};

	syncSettings.addEventListener( 'change', () =>
	{
		if( !syncSettings.checked && !syncChoice.hidden )
		{
			// Switched off again while we were asking: nothing was changed yet, so just stop asking
			syncChoice.hidden = true;
			return;
		}

		ChangeSync( syncSettings.checked );
	} );

	// The question disappears once answered, so put keyboard focus back on the switch instead of losing it
	const AnswerSyncQuestion = async( keep ) =>
	{
		await ChangeSync( true, keep );
		syncSettings.focus();
	};

	document.getElementById( 'sync-keep-this' ).addEventListener( 'click', () => AnswerSyncQuestion( 'this' ) );
	document.getElementById( 'sync-keep-synced' ).addEventListener( 'click', () => AnswerSyncQuestion( 'synced' ) );

	// Reset asks for a second click, so one stray click can't wipe out your own shortcuts
	const RESET_LABEL = resetButton.textContent;
	let resetArmedUntil = 0;
	let resetTimer = 0;

	const DisarmReset = () =>
	{
		resetArmedUntil = 0;
		resetButton.textContent = RESET_LABEL;
		resetButton.classList.remove( 'confirm' );
	};

	resetButton.addEventListener( 'click', () =>
	{
		if( Date.now() > resetArmedUntil )
		{
			resetArmedUntil = Date.now() + 4000;
			resetButton.textContent = 'Click again to reset';
			resetButton.classList.add( 'confirm' );
			clearTimeout( resetTimer );
			resetTimer = setTimeout( DisarmReset, 4000 );
			return;
		}

		clearTimeout( resetTimer );
		DisarmReset();

		recorder = RECORDER_START;
		Change( () => CloneDefaults() );
	} );

	resetButton.addEventListener( 'blur', () =>
	{
		clearTimeout( resetTimer );
		DisarmReset();
	} );

	// Shows the stored settings, and keeps them current when they change in another window (the popup and the
	// settings tab both open) or on another computer through sync. That includes while a key is being recorded:
	// the other rows update, and the row being recorded keeps waiting for its key.
	SettingsStore.watch( ( latest, syncOn ) =>
	{
		settings = latest;

		// While asking which settings to keep, the switch shows "on" before sync really is, so leave it be
		if( syncChoice.hidden )
		{
			syncSettings.checked = syncOn;
		}

		Render();
	} );
} )();
