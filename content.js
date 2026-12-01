'use strict';

// Uses SHORTCUT_ACTIONS, SettingsStore, JudgeSettings, KeyGate, IsSteamStoreLink and ExtApi from shared.js, and FindHoverTarget from hover-target.js
//
// Runs on steamdb.info (buttons in the game popup) and on the Steam store: game pages, the front page,
// store lists, recommendations and sale pages. hover-target.js finds what's under the mouse and how each
// shortcut works there; this file listens for the keys and does it. On Steam, steam-page-click.js does the actual clicking.

( () =>
{
	/** @type {Settings|null} null for the few milliseconds before they've loaded; keys are left alone until then */
	let settings = null;

	/** Which shortcuts are active, worked out once per settings change instead of on every key press */
	let verdicts = {};

	SettingsStore.watch( ( latest ) =>
	{
		settings = latest;
		verdicts = JudgeSettings( latest.shortcuts );
	} );

	/** What has focus, as plain facts for KeyGate */
	const FocusOf = ( el ) => el instanceof HTMLElement
		? { tag: el.localName, type: el instanceof HTMLInputElement ? el.type : '', editable: el.isContentEditable }
		: { tag: '' };

	const FLASH_OK = '#66c0f4';

	// Amber: the key was seen but nothing happened, because of the cooldown or because Steam's page couldn't do it
	const FLASH_NOTHING_DONE = '#e0a100';

	// Remembers each button's own outline while it's flashing. Without this, a second flash within 300 ms
	// would save the first flash's outline as "the original" and leave it on for good.
	/** @type {WeakMap<HTMLElement, {outline: string, timer: number}>} */
	const flashing = new WeakMap();

	const Flash = ( el, color = FLASH_OK ) =>
	{
		const current = flashing.get( el );
		const outline = current ? current.outline : el.style.outline;
		clearTimeout( current?.timer );

		el.style.outline = `2px solid ${color}`;
		flashing.set( el, {
			outline,
			timer: setTimeout( () =>
			{
				el.style.outline = outline;
				flashing.delete( el );
			}, 300 ),
		} );
	};

	// Each action's cooldown group is in SHORTCUT_ACTIONS: the ones that send a request to Steam share one,
	// so pressing keys quickly doesn't get you temporarily blocked. Store has its own, so a double press doesn't open two tabs.
	const COOLDOWN_MS = 1000;

	/** @type {Record<string, number>} */
	const lastUsed = {};

	/** @returns {boolean} true if the action may run now (and starts its cooldown) */
	const TryStartCooldown = ( action ) =>
	{
		const group = SHORTCUT_ACTIONS.find( ( { id } ) => id === action ).cooldown;
		const now = performance.now();

		if( now - ( lastUsed[ group ] ?? -Infinity ) < COOLDOWN_MS )
		{
			return false;
		}

		lastUsed[ group ] = now;
		return true;
	};

	// Which element was flashed for each one sent to steam-page-click.js. When it answers "unavailable",
	// the amber flash goes where the green one was: for a capsule that's the game, not its "..." button.
	/** @type {WeakMap<HTMLElement, HTMLElement>} */
	const sentTo = new WeakMap();

	// Every event steam-page-click.js listens for, by how an action is done (and which action, where it matters).
	// The action is in the name because extra event data from the extension needs special handling in Firefox.
	const PAGE_EVENTS = {
		'page-click': 'hotkeys-steamdb:click',
		'toggle wishlist': 'hotkeys-steamdb:toggle-wishlist',
		'toggle ignore': 'hotkeys-steamdb:toggle-ignore',
		'capsule wishlist': 'hotkeys-steamdb:capsule-wishlist',
		'capsule ignore': 'hotkeys-steamdb:capsule-ignore',
	};

	/** Sends an action to steam-page-click.js, which does it from the page's own context */
	const SendToPage = ( how, action, element, flash ) =>
	{
		const name = PAGE_EVENTS[ how ] ?? PAGE_EVENTS[ `${how} ${action}` ];

		// A combination nobody listens for would quietly do nothing, so say so instead
		if( !name )
		{
			console.warn( `[Popup Hotkeys for SteamDB] steam-page-click.js can't do ${action} by ${how}` );
			Flash( flash, FLASH_NOTHING_DONE );
			return;
		}

		sentTo.set( element, flash );
		element.dispatchEvent( new CustomEvent( name, { bubbles: true } ) );
	};

	// Only ever answers something this script sent, so on SteamDB, where nothing is sent, it never fires
	document.addEventListener( 'hotkeys-steamdb:unavailable', ( e ) =>
	{
		const flash = e.target instanceof HTMLElement && sentTo.get( e.target );

		// Only for something this script sent, so the page can't make anything else flash
		if( flash )
		{
			Flash( flash, FLASH_NOTHING_DONE );
		}
	} );

	/**
	 * Opens a Steam store page in a new tab, through background.js, which can put it next to this tab and in the
	 * background. Anything that doesn't open gets the amber flash.
	 * - Only Steam store links (IsSteamStoreLink in shared.js). Anything else opens nothing.
	 * - background.js answering "no", or no answer at all: nothing opens. Without an answer the tab may have opened
	 *   already, so opening it here too could make a second one.
	 * - The extension gone: after an update, tabs that were already open keep running the old copy of this script,
	 *   which can't reach the extension any more, and sending throws right away (Chrome; Firefox stops old scripts).
	 *   Then the page opens directly. A page can only open tabs in front, so "background tab" can't apply there.
	 * @param {string} href @param {HTMLElement} flash
	 */
	const OpenStore = ( href, flash ) =>
	{
		const NothingOpened = () => Flash( flash, FLASH_NOTHING_DONE );

		if( !IsSteamStoreLink( href ) )
		{
			NothingOpened();
			return;
		}

		let answer;

		try
		{
			answer = ExtApi.runtime.sendMessage( { type: 'open-store', url: href, background: settings.storeInBackground } );
		}
		catch
		{
			window.open( href, '_blank', 'noopener' );
			return;
		}

		Promise.resolve( answer ).then( ( response ) =>
		{
			if( !response?.success )
			{
				NothingOpened();
			}
		}, NothingOpened );
	};

	document.addEventListener( 'keydown', ( e ) =>
	{
		if( !settings )
		{
			return;
		}

		// Repeats, typing in a text box (but not a focused checkbox or button), and keys that aren't shortcuts
		const decision = KeyGate( e, { focus: FocusOf( e.target ), shortcuts: settings.shortcuts, verdicts } );

		if( !( 'action' in decision ) )
		{
			return;
		}

		const { action } = decision;

		const target = FindHoverTarget();

		if( target?.site === 'steam' && !settings.steamStorePages )
		{
			return;
		}

		// No popup open, or this action doesn't work here (e.g. Wishlist without the SteamDB extension,
		// or Store on Steam's own page): leave the key alone
		const todo = target?.actions[ action ];

		if( !todo )
		{
			return;
		}

		e.preventDefault();
		e.stopPropagation();

		if( !TryStartCooldown( action ) )
		{
			// Too soon after the previous one: ignore the press, with an amber flash so it's clear why
			Flash( todo.flash, FLASH_NOTHING_DONE );
			return;
		}

		Flash( todo.flash );

		switch( todo.how )
		{
			case 'open':
				OpenStore( todo.href, todo.flash );
				break;

			// On SteamDB
			case 'click':
				todo.element.click();
				break;

			// On Steam: a button, a game in Steam's older store sections (Steam's own functions), or one of
			// Steam's newer capsules (sent to its "..." button, steam-page-click.js picks from its menu)
			default:
				SendToPage( todo.how, action, todo.element, todo.flash );
				break;
		}
	}, true );
} )();
