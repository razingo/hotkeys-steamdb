'use strict';

// Needs: SettingsStore, KeyLog, CloneDefaults, SHORTCUT_ACTIONS, STEAM_COOLDOWN, STORE_COOLDOWN_MS, ValidCooldown and
// ExtApi from shared.js; SettingsPage, RowView, SettingsView, SecondsText, SETTINGS_PAGE_START and UNREADABLE_MESSAGE
// from settings-page.js; BugReportText from diagnostics.js
//
// The settings page and toolbar popup. settings-page.js decides everything on the page, and diagnostics.js gathers
// the About tab's bug report details. This file only turns page events into SettingsPage events, carries out the
// effects it asks for, puts RowView and SettingsView on the page, and does the clipboard.

( () =>
{
	const list = document.getElementById( 'shortcuts' );
	const template = /** @type {HTMLTemplateElement} */ ( document.getElementById( 'shortcut-row' ) );
	const syncSettings = /** @type {HTMLInputElement} */ ( document.getElementById( 'sync-settings' ) );
	const syncChoice = document.getElementById( 'sync-choice' );
	const resetButton = document.getElementById( 'reset' );
	const status = document.getElementById( 'status' );
	const unreadable = document.getElementById( 'unreadable' );
	const RESET_LABEL = resetButton.textContent;

	// One switch per on/off setting, marked with data-setting="<its id in SETTINGS>" in options.html
	const switches = /** @type {HTMLInputElement[]} */ ( [ ...document.querySelectorAll( 'input[type="checkbox"][data-setting]' ) ] );

	// The cooldown slider, shown while "Change the cooldown" is on. Its range and the numbers in the notes come from
	// shared.js, so the page can't say something the code doesn't do.
	const cooldownSetting = document.getElementById( 'cooldown-setting' );
	const cooldown = /** @type {HTMLInputElement} */ ( document.getElementById( 'cooldown' ) );
	const cooldownValue = document.getElementById( 'cooldown-value' );
	Object.assign( cooldown, { min: STEAM_COOLDOWN.min, max: STEAM_COOLDOWN.max, step: STEAM_COOLDOWN.step } );
	document.getElementById( 'cooldown-default' ).textContent = SecondsText( STEAM_COOLDOWN.default );
	document.getElementById( 'store-cooldown' ).textContent = SecondsText( STORE_COOLDOWN_MS, true );

	/** The number next to the slider, and what a screen reader says for it (the number itself is hidden from them) */
	const ShowCooldown = ( ms ) =>
	{
		cooldown.value = String( ms );
		cooldown.style.setProperty( '--fill', `${( ms - STEAM_COOLDOWN.min ) / ( STEAM_COOLDOWN.max - STEAM_COOLDOWN.min ) * 100}%` );
		cooldown.setAttribute( 'aria-valuetext', SecondsText( ms ) );
		cooldownValue.textContent = SecondsText( ms );
	};

	// While the slider is held, a settings update (from the save just made, say) mustn't pull it back under the pointer
	let dragging = false;

	/**
	 * What the page shows. SettingsStore.watch at the bottom fills it in and keeps it current, also while a key
	 * is being recorded. It's only a copy for drawing: every change goes through SettingsStore.update.
	 * @type {Settings|null}
	 */
	let settings = null;

	/** The settings as the store last reported them, to put back on screen when a change couldn't be saved */
	let stored = null;

	/** Everything else the page keeps track of (settings-page.js) */
	let page = SETTINGS_PAGE_START;

	let resetTimer = 0;
	let statusTimer = 0;

	/** A slider move waiting to be saved */
	let cooldownTimer = 0;

	/** @type {Record<string, {key: HTMLButtonElement, clear: HTMLButtonElement, error: HTMLElement, warning: HTMLElement}>} */
	const rows = {};

	// The status line is a polite live region below the tabs, so it shows and is read out on every tab.
	// A message fades after a few seconds; an error stays until the next click or key press.
	const ShowStatus = ( text, error = false, spokenOnly = false ) =>
	{
		clearTimeout( statusTimer );
		status.textContent = text;
		status.classList.toggle( 'error', error );
		status.classList.toggle( 'spoken-only', spokenOnly );

		if( !error )
		{
			statusTimer = setTimeout( () => status.textContent = '', 3000 );
		}
	};

	// Clears a standing error on the next click or key press. Added after this event is done, so the click or key
	// that caused the error doesn't clear it straight away.
	const ClearErrorSoon = () => setTimeout( () =>
	{
		for( const type of [ 'pointerdown', 'keydown' ] )
		{
			document.addEventListener( type, () =>
			{
				if( status.classList.contains( 'error' ) )
				{
					status.textContent = '';
					status.classList.remove( 'error' );
				}
			}, { once: true, capture: true } );
		}
	} );

	const Render = () =>
	{
		// When the settings couldn't be read, the rows show the defaults, which aren't yours: say so, and lock it all
		const locked = !!page.unreadable;
		unreadable.hidden = !locked;
		unreadable.textContent = locked ? UNREADABLE_MESSAGE : '';
		syncSettings.disabled = locked;
		resetButton.disabled = locked;

		syncSettings.checked = page.switchOn;
		syncChoice.hidden = !page.asking;
		resetButton.textContent = page.resetArmed ? 'Click again to reset' : RESET_LABEL;
		resetButton.classList.toggle( 'confirm', page.resetArmed );

		if( !settings )
		{
			return;
		}

		const view = RowView( page, settings );

		for( const { id } of SHORTCUT_ACTIONS )
		{
			const { key, clear, error, warning } = rows[ id ];
			const row = view[ id ];

			key.textContent = row.text;
			key.setAttribute( 'aria-label', row.label );
			key.classList.toggle( 'recording', row.recording );
			key.classList.toggle( 'off', row.off );
			key.disabled = locked;
			clear.disabled = locked || !row.canClear;
			error.textContent = row.error;
			error.hidden = !row.error;
			warning.textContent = row.warning;
			warning.hidden = !row.warning;
		}

		const shown = SettingsView( page, settings );

		for( const box of switches )
		{
			Object.assign( box, shown.switches[ box.dataset.setting ] );
		}

		cooldownSetting.hidden = shown.cooldown.hidden;
		cooldown.disabled = shown.cooldown.disabled;

		if( !dragging && !cooldownTimer )
		{
			ShowCooldown( shown.cooldown.value );
		}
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
			Dispatch( { type: 'saved', written: await SettingsStore.update( change ) } );
		}
		catch( error )
		{
			Dispatch( { type: 'save-failed', message: error.message } );
		}
	};

	/** Turns sync on or off through the store, and tells SettingsPage how it went */
	const RunSync = async( { on, keep } ) =>
	{
		try
		{
			Dispatch( { type: 'sync-done', on, keep, result: await SettingsStore.setSync( on, keep ) } );
		}
		catch( error )
		{
			Dispatch( { type: 'sync-failed', on, message: error.message } );
		}
	};

	/**
	 * Hands one event to SettingsPage, draws its new state, then carries out what it asks for.
	 * Returns whether a key event was the recorder's, so it can be kept from doing anything else on the page.
	 * @param {SettingsPageEvent} event
	 */
	const Dispatch = ( event ) =>
	{
		const { state, effects, handled } = SettingsPage( page, event, settings );
		page = state;
		Render();

		for( const effect of effects )
		{
			if( 'save' in effect )
			{
				Change( ( s ) =>
				{
					s.shortcuts[ effect.save ] = effect.shortcut;
				} );
			}
			else if( 'set' in effect )
			{
				Change( ( s ) =>
				{
					s[ effect.set.id ] = effect.set.value;
				} );
			}
			else if( 'copyDetails' in effect )
			{
				CopyDetails();
			}
			else if( 'clearDetails' in effect )
			{
				ClearDetails();
			}
			else if( 'turnOff' in effect )
			{
				Change( ( s ) =>
				{
					s.shortcuts[ effect.turnOff ] = null;
				} );
			}
			else if( 'setSync' in effect )
			{
				RunSync( effect.setSync );
			}
			else if( 'focus' in effect )
			{
				document.getElementById( effect.focus ).focus();
			}
			else if( 'status' in effect )
			{
				ShowStatus( effect.status, effect.error, effect.spokenOnly );

				if( effect.error )
				{
					ClearErrorSoon();
				}
			}
			else if( 'armReset' in effect )
			{
				clearTimeout( resetTimer );
				resetTimer = setTimeout( () => Dispatch( { type: 'reset-timeout' } ), effect.armReset );
			}
			else if( 'reset' in effect )
			{
				clearTimeout( resetTimer );
				Change( () => CloneDefaults() );
			}
			else if( 'putBack' in effect )
			{
				settings = stored;
				Render();
			}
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
		key.id = `key-${action.id}`;
		error.id = `error-${action.id}`;
		warning.id = `warning-${action.id}`;

		// Moving to the key reads its description and, when there is one, its error or warning
		key.setAttribute( 'aria-describedby', `${description.id} ${error.id} ${warning.id}` );
		// The tooltip says the same as what a screen reader hears
		clear.setAttribute( 'aria-label', `Turn off the ${action.name} shortcut` );
		clear.title = `Turn off the ${action.name} shortcut`;

		// detail is 0 for clicks made by the keyboard (Space or Enter on the focused button)
		key.addEventListener( 'click', ( e ) => Dispatch( { type: 'click', id: action.id, byKeyboard: e.detail === 0 } ) );
		key.addEventListener( 'blur', () => Dispatch( { type: 'blur', id: action.id } ) );
		clear.addEventListener( 'click', () => Dispatch( { type: 'clear', id: action.id } ) );

		rows[ action.id ] = { key, clear, error, warning };
		list.append( row );
	}

	// Captured before anything else on the page, so keys meant for the recorder don't also scroll or press buttons
	document.addEventListener( 'keydown', ( e ) =>
	{
		if( Dispatch( e ) )
		{
			e.preventDefault();
			e.stopPropagation();
		}
	}, true );

	document.addEventListener( 'keyup', ( e ) => Dispatch( e ) );

	for( const box of switches )
	{
		box.addEventListener( 'change', () => Dispatch( { type: 'set', id: box.dataset.setting, value: box.checked } ) );
	}

	// The number follows the slider as it moves. It's saved once it's let go, or COOLDOWN_SAVE_MS after the last
	// move (arrow keys, or holding it still), so a drag or a run of arrow presses is one save and one "Saved".
	const COOLDOWN_SAVE_MS = 400;

	const SaveCooldown = () =>
	{
		clearTimeout( cooldownTimer );
		cooldownTimer = 0;
		Dispatch( { type: 'set', id: cooldown.dataset.setting, value: ValidCooldown( Number( cooldown.value ) ) } );
	};

	cooldown.addEventListener( 'pointerdown', () => dragging = true );
	cooldown.addEventListener( 'input', () =>
	{
		ShowCooldown( ValidCooldown( Number( cooldown.value ) ) );
		clearTimeout( cooldownTimer );
		cooldownTimer = setTimeout( SaveCooldown, COOLDOWN_SAVE_MS );
	} );

	// Let go, or moved away from: saved straight away if it hasn't been
	for( const type of [ 'pointerup', 'pointercancel', 'blur' ] )
	{
		cooldown.addEventListener( type, () =>
		{
			dragging = false;

			if( cooldownTimer )
			{
				SaveCooldown();
			}
		} );
	}

	syncSettings.addEventListener( 'change', () => Dispatch( { type: 'sync-switch', on: syncSettings.checked } ) );
	document.getElementById( 'sync-keep-this' ).addEventListener( 'click', () => Dispatch( { type: 'sync-answer', keep: 'this' } ) );
	document.getElementById( 'sync-keep-synced' ).addEventListener( 'click', () => Dispatch( { type: 'sync-answer', keep: 'synced' } ) );

	resetButton.addEventListener( 'click', () => Dispatch( { type: 'reset-click' } ) );
	resetButton.addEventListener( 'blur', () =>
	{
		clearTimeout( resetTimer );
		Dispatch( { type: 'reset-blur' } );
	} );

	// Shows the stored settings, and keeps them current when they change in another window (the popup and the
	// settings tab both open) or on another computer through sync. That includes while a key is being recorded:
	// the other rows update, and the row being recorded keeps waiting for its key.
	SettingsStore.watch( ( latest, on, readError ) =>
	{
		settings = latest;
		stored = latest;
		Dispatch( { type: 'stored', syncOn: on, readError } );
	} );

	// The welcome after installing (background.js opens options.html?welcome). Closing it also takes ?welcome off the
	// address, so reloading the page doesn't bring it back. It's only text, so the page model doesn't need to know.
	const welcome = document.getElementById( 'welcome' );
	welcome.hidden = !new URLSearchParams( location.search ).has( 'welcome' );

	document.getElementById( 'welcome-close' ).addEventListener( 'click', () =>
	{
		welcome.hidden = true;
		history.replaceState( null, '', location.pathname );
		document.querySelector( '[role="tab"][aria-selected="true"]' ).focus();
	} );

	// The version number on the About tab
	document.getElementById( 'version' ).textContent = ExtApi.runtime.getManifest().version;

	// The About tab's bug report details. Shown in the box too, so they can be copied by hand if the clipboard says no.
	const details = /** @type {HTMLTextAreaElement} */ ( document.getElementById( 'details' ) );

	const CopyDetails = async() =>
	{
		let text;

		try
		{
			text = await BugReportText();
		}
		catch( error )
		{
			Dispatch( { type: 'details-failed', message: error instanceof Error ? error.message : String( error ) } );
			return;
		}

		details.value = text;
		details.hidden = false;

		try
		{
			await navigator.clipboard.writeText( text );
			Dispatch( { type: 'details-copied' } );
		}
		catch
		{
			details.select();
			Dispatch( { type: 'details-copy-blocked' } );
		}
	};

	const ClearDetails = async() =>
	{
		try
		{
			await KeyLog.clear();
		}
		catch( error )
		{
			Dispatch( { type: 'details-clear-failed', message: error instanceof Error ? error.message : String( error ) } );
			return;
		}

		details.hidden = true;
		Dispatch( { type: 'details-cleared' } );
	};

	document.getElementById( 'copy-details' ).addEventListener( 'click', () => Dispatch( { type: 'details-copy' } ) );
	document.getElementById( 'clear-details' ).addEventListener( 'click', () => Dispatch( { type: 'details-clear' } ) );
} )();
