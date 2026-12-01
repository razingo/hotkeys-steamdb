'use strict';

// Needs: SHORTCUT_ACTIONS, SETTINGS, STEAM_COOLDOWN, STORE_COOLDOWN_MS and ExtApi from shared.js; SettingsStore and
// KeyLog from store.js; SettingsPage, ApplyChange, RowView, PageView, SettingsView, SliderView, SecondsText and
// SETTINGS_PAGE_START from settings-page.js;
// BugReportText from diagnostics.js
//
// The settings page and toolbar popup. settings-page.js decides everything on the page, and diagnostics.js gathers
// the About tab's bug report details. This file only turns page events into SettingsPage events, carries out the
// effects it asks for (storing changes, starting timers), puts the views on the page, and does the clipboard.

( () =>
{
	const list = document.getElementById( 'shortcuts' );
	const template = /** @type {HTMLTemplateElement} */ ( document.getElementById( 'shortcut-row' ) );
	const syncSettings = /** @type {HTMLInputElement} */ ( document.getElementById( 'sync-settings' ) );
	const syncChoice = document.getElementById( 'sync-choice' );
	const resetButton = document.getElementById( 'reset' );
	const status = document.getElementById( 'status' );
	const unreadable = document.getElementById( 'unreadable' );

	// One switch per on/off setting, marked with data-setting="<its id in SETTINGS>" in options.html
	const switches = /** @type {HTMLInputElement[]} */ ( [ ...document.querySelectorAll( 'input[type="checkbox"][data-setting]' ) ] );

	// One slider per slider setting, also marked with data-setting. Its range comes from SETTINGS, and the numbers in
	// the notes from shared.js, so the page can't say something the code doesn't do. Inside .slider-setting, which
	// is hidden while the switch it needs is off, are the slider and the number written next to it.
	/** @type {Record<string, {input: HTMLInputElement, box: HTMLElement, output: HTMLElement, timer: number, dragging: boolean}>} */
	const sliders = {};

	for( const input of /** @type {HTMLInputElement[]} */ ( [ ...document.querySelectorAll( 'input[type="range"][data-setting]' ) ] ) )
	{
		const { min, max, step } = SETTINGS.find( ( { id } ) => id === input.dataset.setting );
		const box = input.closest( '.slider-setting' );
		Object.assign( input, { min, max, step } );
		sliders[ input.dataset.setting ] = { input, box, output: box.querySelector( 'output' ), timer: 0, dragging: false };
	}

	document.getElementById( 'cooldown-default' ).textContent = SecondsText( STEAM_COOLDOWN.default );
	document.getElementById( 'store-cooldown' ).textContent = SecondsText( STORE_COOLDOWN_MS, true );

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

	/** @type {Record<string, {key: HTMLButtonElement, clear: HTMLButtonElement, error: HTMLElement, warning: HTMLElement}>} */
	const rows = {};

	// The status line is a polite live region below the tabs, so it shows and is read out on every tab. When a message
	// fades and when an error goes is settings-page.js's call (status-timeout and pointer events). spokenExtra is
	// text only screen readers get, after the drawn text.
	const ShowStatus = ( { status: text, error = false, spokenOnly = false, spokenExtra = '' } ) =>
	{
		clearTimeout( statusTimer );
		status.textContent = text;
		status.classList.toggle( 'error', error );
		status.classList.toggle( 'spoken-only', spokenOnly );

		if( spokenExtra )
		{
			const extra = document.createElement( 'span' );
			extra.className = 'visually-hidden';
			extra.textContent = `. ${spokenExtra}`;
			status.append( extra );
		}

		if( text && !error )
		{
			statusTimer = setTimeout( () => Dispatch( { type: 'status-timeout' } ), STATUS_MS );
		}
	};

	// How long a message stays
	const STATUS_MS = 3000;

	/** The slider's place, and the number written next to it. A screen reader hears the slider's value text instead. */
	const ShowSlider = ( { input, output }, { value, text, fill } ) =>
	{
		input.value = String( value );
		input.style.setProperty( '--fill', `${fill}%` );
		input.setAttribute( 'aria-valuetext', text );
		output.textContent = text;
	};

	const Render = () =>
	{
		// When the settings couldn't be read, the rows show the defaults, which aren't yours: say so, and lock it all
		const shown = PageView( page );
		unreadable.hidden = !shown.locked;
		unreadable.textContent = shown.unreadable;
		syncSettings.disabled = shown.sync.disabled;
		syncSettings.checked = shown.sync.checked;
		syncChoice.hidden = shown.sync.questionHidden;
		resetButton.disabled = shown.reset.disabled;
		resetButton.textContent = shown.reset.text;
		resetButton.classList.toggle( 'confirm', shown.reset.armed );

		if( !settings )
		{
			return;
		}

		const view = RowView( page, settings );
		const locked = shown.locked;

		for( const { id } of SHORTCUT_ACTIONS )
		{
			const { key, clear, error, warning } = rows[ id ];
			const row = view[ id ];

			key.textContent = row.text;
			key.setAttribute( 'aria-label', row.label );
			key.title = row.label;
			key.classList.toggle( 'recording', row.recording );
			key.classList.toggle( 'off', row.off );
			key.classList.toggle( 'warned', !!row.warning );
			key.disabled = locked;
			clear.disabled = locked || !row.canClear;
			error.textContent = row.error;
			error.hidden = !row.error;
			warning.textContent = row.warning;
			warning.hidden = !row.warning;
		}

		const controls = SettingsView( page, settings );

		for( const box of switches )
		{
			Object.assign( box, controls.switches[ box.dataset.setting ] );
		}

		for( const [ id, slider ] of Object.entries( sliders ) )
		{
			const view = controls.sliders[ id ];
			slider.box.hidden = view.hidden;
			slider.input.disabled = view.disabled;

			// Not while it's being moved, or a settings update (from the save just made, say) would pull it back
			if( !slider.dragging && !slider.timer )
			{
				ShowSlider( slider, view );
			}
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
			if( 'change' in effect )
			{
				Change( ( s ) => ApplyChange( s, effect.change ) );
			}
			else if( 'copyDetails' in effect )
			{
				CopyDetails();
			}
			else if( 'clearDetails' in effect )
			{
				ClearDetails();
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
				ShowStatus( effect );
			}
			else if( 'armReset' in effect )
			{
				clearTimeout( resetTimer );
				resetTimer = setTimeout( () => Dispatch( { type: 'reset-timeout' } ), effect.armReset );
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
		// A standing error goes with the next click or key, but not the one that made it: that's handled after
		Dispatch( { type: 'pointer' } );

		if( Dispatch( e ) )
		{
			e.preventDefault();
			e.stopPropagation();
		}
	}, true );

	document.addEventListener( 'keyup', ( e ) => Dispatch( e ) );
	document.addEventListener( 'pointerdown', () => Dispatch( { type: 'pointer' } ), true );

	for( const box of switches )
	{
		box.addEventListener( 'change', () => Dispatch( { type: 'set', id: box.dataset.setting, value: box.checked } ) );
	}

	// The number follows the slider as it moves. It's saved once it's let go, or SLIDER_SAVE_MS after the last move
	// (arrow keys, or holding it still), so a drag or a run of arrow presses is one save and one "Saved".
	const SLIDER_SAVE_MS = 400;

	for( const [ id, slider ] of Object.entries( sliders ) )
	{
		const setting = SETTINGS.find( ( { id: other } ) => other === id );
		const Value = () => setting.Valid( Number( slider.input.value ) );

		const Save = () =>
		{
			clearTimeout( slider.timer );
			slider.timer = 0;
			Dispatch( { type: 'set', id, value: Value() } );
		};

		slider.input.addEventListener( 'pointerdown', () => slider.dragging = true );
		slider.input.addEventListener( 'input', () =>
		{
			ShowSlider( slider, SliderView( setting, Value() ) );
			clearTimeout( slider.timer );
			slider.timer = setTimeout( Save, SLIDER_SAVE_MS );
		} );

		// Let go, or moved away from: saved straight away if it hasn't been
		for( const type of [ 'pointerup', 'pointercancel', 'blur' ] )
		{
			slider.input.addEventListener( type, () =>
			{
				slider.dragging = false;

				if( slider.timer )
				{
					Save();
				}
			} );
		}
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

		// The switches slide only from now on (see .ready in options.css), not as they're first set to what's stored.
		// A frame has to pass first, or the change that's just been drawn would still slide.
		requestAnimationFrame( () => requestAnimationFrame( () => document.body.classList.add( 'ready' ) ) );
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
