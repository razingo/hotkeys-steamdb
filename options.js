'use strict';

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

	/** @type {string|null} id of the action currently waiting for a key */
	let recording = null;

	/** @type {Record<string, {key: HTMLButtonElement, clear: HTMLButtonElement, error: HTMLElement, warning: HTMLElement}>} */
	const rows = {};

	let statusTimer = 0;

	// Recording Space or Enter on a focused button would otherwise "click" it again and restart recording
	let lastRecordedAt = 0;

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

	/** @type {Record<string, string>} why the last key pressed for a row was refused, until the row is clicked again */
	const recordErrors = {};

	// Shown on the next Render, which every caller does right after
	const ShowError = ( id, text ) =>
	{
		recordErrors[ id ] = text;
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
			const isRecording = recording === id;

			key.classList.toggle( 'recording', isRecording );
			key.classList.toggle( 'off', !isRecording && !shortcut );

			if( isRecording )
			{
				key.textContent = 'Press a key…';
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

			const errorText = recordErrors[ id ] || ( judged?.verdict === 'refused' ? judged.message : '' );
			error.textContent = errorText;
			error.hidden = !errorText;

			warning.textContent = judged?.verdict === 'warned' ? judged.message : '';
			warning.hidden = !warning.textContent;
		}

		storeInBackground.checked = settings.storeInBackground;
		steamStorePages.checked = settings.steamStorePages;
	};

	const StopRecording = () =>
	{
		recording = null;
		Render();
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

		key.addEventListener( 'click', ( e ) =>
		{
			// detail is 0 for clicks synthesized by the keyboard, real mouse clicks always go through
			if( e.detail === 0 && Date.now() - lastRecordedAt < 500 )
			{
				return;
			}

			ShowError( action.id, '' );
			recording = recording === action.id ? null : action.id;
			Render();
		} );

		// Clicking or tabbing away cancels recording
		key.addEventListener( 'blur', () =>
		{
			if( recording === action.id )
			{
				StopRecording();
			}
		} );

		clear.addEventListener( 'click', () =>
		{
			ShowError( action.id, '' );
			Change( ( s ) =>
			{
				s.shortcuts[ action.id ] = null;
			} );
		} );

		rows[ action.id ] = { key, clear, error, warning };
		list.append( row );
	}

	document.addEventListener( 'keydown', ( e ) =>
	{
		if( !recording || !settings )
		{
			return;
		}

		const id = recording;
		lastRecordedAt = Date.now();

		e.preventDefault();
		e.stopPropagation();

		const noModifiers = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;

		if( e.key === 'Escape' && noModifiers )
		{
			StopRecording();
			return;
		}

		if( ( e.key === 'Backspace' || e.key === 'Delete' ) && noModifiers )
		{
			recording = null;
			Change( ( s ) =>
			{
				s.shortcuts[ id ] = null;
			} );
			return;
		}

		const shortcut = ShortcutFromEvent( e );

		if( !shortcut )
		{
			// Only modifiers so far, show them while waiting for the actual key
			rows[ id ].key.textContent = `${ModifierNames( {
				ctrl: e.ctrlKey,
				alt: e.altKey,
				shift: e.shiftKey,
				meta: e.metaKey,
			} ).join( ' + ' )} + …`;
			return;
		}

		// A new key can't take one another action already has, wherever that action is in the list
		const action = SHORTCUT_ACTIONS.find( ( other ) => other.id === id );
		const others = SHORTCUT_ACTIONS
			.filter( ( other ) => other.id !== id )
			.map( ( other ) => ( { name: other.name, shortcut: settings.shortcuts[ other.id ] } ) );
		const judged = JudgeShortcut( shortcut, { action: action.name, others } );

		if( judged.verdict === 'refused' )
		{
			ShowError( id, judged.message );
			StopRecording();
			return;
		}

		// Warnings save anyway, Render shows them on the row
		recording = null;
		Change( ( s ) =>
		{
			s.shortcuts[ id ] = shortcut;
		} );
	}, true );

	document.addEventListener( 'keyup', ( e ) =>
	{
		// Releasing a modifier without pressing a key: go back to the prompt
		if( recording && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey )
		{
			Render();
		}
	} );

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

		for( const { id } of SHORTCUT_ACTIONS )
		{
			ShowError( id, '' );
		}

		recording = null;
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
