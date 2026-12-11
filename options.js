'use strict';

// Needs: SHORTCUT_ACTIONS, SETTINGS, STEAM_COOLDOWN, STORE_COOLDOWN_MS, ErrorText, ExtApi and WELCOME_QUERY from
// shared.js; SettingsStore and KeyLog from store.js; SettingsPage, ApplyChange, RowView, PageView, SettingsView, SecondsText and
// SETTINGS_PAGE_START from settings-page.js;
// FormatShortcut and PLATFORM from rulebook.js; BugReportText from diagnostics.js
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
	const syncWaiting = document.getElementById( 'sync-waiting-note' );
	const resetButton = document.getElementById( 'reset' );
	const welcomeStoreOn = document.getElementById( 'welcome-store-on' );
	const welcomeStoreOff = document.getElementById( 'welcome-store-off' );
	const welcomeStoreKey = document.getElementById( 'welcome-store-key' );
	const status = document.getElementById( 'status' );
	const unreadable = document.getElementById( 'unreadable' );
	const unreadableText = document.getElementById( 'unreadable-text' );
	const useDefaults = /** @type {HTMLButtonElement} */ ( document.getElementById( 'use-defaults' ) );

	// One switch per on/off setting, marked with data-setting="<its id in SETTINGS>" in options.html
	const switches = /** @type {HTMLInputElement[]} */ ( [ ...document.querySelectorAll( 'input[type="checkbox"][data-setting]' ) ] );

	// One slider per slider setting, also marked with data-setting. Its range comes from SETTINGS, and the numbers in
	// the notes from shared.js, so the page can't say something the code doesn't do. Inside .slider-setting, which
	// is hidden while the switch it needs is off, are the slider and the number written next to it.
	/** @type {Record<string, {input: HTMLInputElement, box: HTMLElement, output: HTMLElement, timer: number}>} */
	const sliders = {};

	for( const input of /** @type {HTMLInputElement[]} */ ( [ ...document.querySelectorAll( 'input[type="range"][data-setting]' ) ] ) )
	{
		const { min, max, step } = SETTINGS.find( ( { id } ) => id === input.dataset.setting );
		const box = input.closest( '.slider-setting' );
		Object.assign( input, { min, max, step } );
		sliders[ input.dataset.setting ] = { input, box, output: box.querySelector( 'output' ), timer: 0 };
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
	// fades and when an error goes is settings-page.js's call (armStatus, then status-timeout, and pointer events).
	// spokenExtra is text only screen readers get, after the drawn text.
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
	};

	/**
	 * Puts text on the page only when it's different. The unreadable message is an alert and Reset's text is its name:
	 * written again with every key press or change, a screen reader may read them out again each time.
	 */
	const SetText = ( element, text ) =>
	{
		if( element.textContent !== text )
		{
			element.textContent = text;
		}
	};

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
		SetText( unreadableText, shown.unreadable );
		useDefaults.disabled = shown.useDefaults.disabled;
		useDefaults.hidden = shown.useDefaults.hidden;
		syncSettings.disabled = shown.sync.disabled;
		syncSettings.checked = shown.sync.checked;
		syncWaiting.hidden = !shown.sync.waiting;
		syncChoice.hidden = shown.sync.questionHidden;
		for( const answer of syncChoice.querySelectorAll( 'button' ) )
		{
			answer.disabled = shown.sync.answersDisabled;
		}
		resetButton.disabled = shown.reset.disabled;
		SetText( resetButton, shown.reset.text );
		resetButton.classList.toggle( 'confirm', shown.reset.armed );

		if( !settings )
		{
			return;
		}

		// The welcome names your own Store key, not always Q
		const store = settings.shortcuts.store;
		welcomeStoreOn.hidden = !store;
		welcomeStoreOff.hidden = !!store;
		welcomeStoreKey.textContent = store ? FormatShortcut( store, PLATFORM ) : '';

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
			clear.classList.toggle( 'nothing', !row.canClear );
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

			ShowSlider( slider, view );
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
			const copy = structuredClone( settings );
			settings = change( copy ) ?? copy;
			Render();
		}

		try
		{
			Dispatch( { type: 'saved', written: await SettingsStore.update( change ) } );
		}
		catch( error )
		{
			Dispatch( { type: 'save-failed', message: ErrorText( error ) } );
		}
	};

	/** Turns sync off in this browser when the synced settings can't be read, and tells SettingsPage how it went */
	const RunUseDefaults = async() =>
	{
		try
		{
			Dispatch( { type: 'defaults-done', start: await SettingsStore.useDefaultsHere() } );
		}
		catch( error )
		{
			Dispatch( { type: 'defaults-failed', message: ErrorText( error ) } );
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
			// uploaded: turning it on failed only after this browser's settings were uploaded (store.js)
			Dispatch( { type: 'sync-failed', on, message: ErrorText( error ), uploaded: !!error?.uploaded } );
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
			else if( 'useDefaults' in effect )
			{
				RunUseDefaults();
			}
			else if( 'focus' in effect )
			{
				document.getElementById( effect.focus ).focus();
			}
			else if( 'focusSelectedTab' in effect )
			{
				document.querySelector( '[role="tab"][aria-selected="true"]' ).focus();
			}
			else if( 'status' in effect )
			{
				ShowStatus( effect );
			}
			else if( 'armStatus' in effect )
			{
				clearTimeout( statusTimer );
				statusTimer = setTimeout( () => Dispatch( { type: 'status-timeout' } ), effect.armStatus );
			}
			else if( 'armReset' in effect )
			{
				clearTimeout( resetTimer );
				resetTimer = setTimeout( () => Dispatch( { type: 'reset-timeout' } ), effect.armReset );
			}
			else if( 'armSlider' in effect )
			{
				const slider = sliders[ effect.armSlider.id ];
				clearTimeout( slider.timer );
				slider.timer = setTimeout( () => Dispatch( { type: 'slider-timeout', id: effect.armSlider.id } ), effect.armSlider.ms );
			}
			else if( 'clearSlider' in effect )
			{
				clearTimeout( sliders[ effect.clearSlider ].timer );
			}
			else if( 'putBack' in effect )
			{
				settings = stored;
				Render();
			}
			else
			{
				// Asking for something this page can't do is a mistake in the code, not something to skip quietly
				throw new Error( `The settings page doesn't know the effect ${Object.keys( effect ).join( ', ' )}` );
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

	// What a slider does with these is SettingsPage's call (the number follows it, and it saves once it's let go or still)
	for( const [ id, slider ] of Object.entries( sliders ) )
	{
		slider.input.addEventListener( 'input', () => Dispatch( { type: 'slider-input', id, value: Number( slider.input.value ) } ) );

		for( const type of [ 'pointerup', 'pointercancel', 'blur' ] )
		{
			slider.input.addEventListener( type, () => Dispatch( { type: 'slider-release', id } ) );
		}
	}

	syncSettings.addEventListener( 'change', () => Dispatch( { type: 'sync-switch', on: syncSettings.checked } ) );
	document.getElementById( 'sync-keep-this' ).addEventListener( 'click', () => Dispatch( { type: 'sync-answer', keep: 'this' } ) );
	document.getElementById( 'sync-keep-synced' ).addEventListener( 'click', () => Dispatch( { type: 'sync-answer', keep: 'synced' } ) );

	useDefaults.addEventListener( 'click', () => Dispatch( { type: 'use-defaults' } ) );
	// detail is 0 for clicks made by the keyboard, as on the rows' keys
	resetButton.addEventListener( 'click', ( e ) => Dispatch( { type: 'reset-click', byKeyboard: e.detail === 0 } ) );
	// The timer is only ever set by armReset. One left over after a blur finds Reset already put back, and does nothing.
	resetButton.addEventListener( 'blur', () => Dispatch( { type: 'reset-blur' } ) );

	// Shows the stored settings, and keeps them current when they change in another window (the popup and the
	// settings tab both open) or on another computer through sync. That includes while a key is being recorded:
	// the other rows update, and the row being recorded keeps waiting for its key.
	SettingsStore.watch( ( latest, on, readError, syncWait ) =>
	{
		settings = latest;
		stored = latest;
		Dispatch( { type: 'stored', syncOn: on, readError, syncWait } );

		// The switches slide only from now on (see .ready in options.css), not as they're first set to what's stored.
		// A frame has to pass first, or the change that's just been drawn would still slide. Only the first time.
		if( !document.body.classList.contains( 'ready' ) )
		{
			requestAnimationFrame( () => requestAnimationFrame( () => document.body.classList.add( 'ready' ) ) );
		}
	} );

	// The welcome after installing (background.js opens options.html?welcome, see WELCOME_QUERY). Closing it also takes
	// ?welcome off the address, so reloading the page doesn't bring it back. It's only text, so the page model doesn't need to know.
	const welcome = document.getElementById( 'welcome' );
	welcome.hidden = !new URLSearchParams( location.search ).has( WELCOME_QUERY );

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
			Dispatch( { type: 'details-failed', message: ErrorText( error ) } );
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

			// The message says the details are below, so make sure they are in view and not under the message itself
			details.scrollIntoView( { block: 'nearest' } );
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
			Dispatch( { type: 'details-clear-failed', message: ErrorText( error ) } );
			return;
		}

		details.hidden = true;
		Dispatch( { type: 'details-cleared' } );
	};

	document.getElementById( 'copy-details' ).addEventListener( 'click', () => Dispatch( { type: 'details-copy' } ) );
	document.getElementById( 'clear-details' ).addEventListener( 'click', () => Dispatch( { type: 'details-clear' } ) );
} )();
