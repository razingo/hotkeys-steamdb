'use strict';

// Uses SHORTCUT_ACTIONS, LoadSettings, EventMatches and ExtApi from shared.js, and FindHoverTarget from hover-target.js
//
// Runs on steamdb.info (buttons in the game popup) and on the Steam store: game pages, the front page,
// store lists, recommendations and sale pages. hover-target.js finds what's under the mouse and how each
// shortcut works there; this file listens for the keys and does it. On Steam, steam-page-click.js does the actual clicking.

( async() =>
{
	let settings = await LoadSettings();

	// Settings live in sync or local storage depending on the sync switch, so react to both
	ExtApi.storage.onChanged.addListener( async( changes ) =>
	{
		if( changes.settings || changes.syncSettings )
		{
			settings = await LoadSettings();
		}
	} );

	const IS_STEAM_STORE = location.hostname === 'store.steampowered.com';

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

	/** Sends an event to steam-page-click.js, which does it from the page's own context */
	const SendToPage = ( name, element, flash ) =>
	{
		sentTo.set( element, flash );
		element.dispatchEvent( new CustomEvent( name, { bubbles: true } ) );
	};

	if( IS_STEAM_STORE )
	{
		document.addEventListener( 'hotkeys-steamdb:unavailable', ( e ) =>
		{
			const flash = e.target instanceof HTMLElement && sentTo.get( e.target );

			// Only for something this script sent, so the page can't make anything else flash
			if( flash )
			{
				Flash( flash, FLASH_NOTHING_DONE );
			}
		} );
	}

	// On Steam, the click is done by steam-page-click.js in the page's own context: Steam's Wishlist button is a
	// javascript: link, and browsers don't run those when an extension's content script clicks them.
	const Press = ( button, flash ) =>
	{
		if( IS_STEAM_STORE )
		{
			SendToPage( 'hotkeys-steamdb:click', button, flash );
			return;
		}

		button.click();
	};

	/** @param {string} href */
	const OpenStore = ( href ) =>
	{
		const fallback = () => window.open( href, '_blank', 'noopener' );

		try
		{
			ExtApi.runtime.sendMessage( { type: 'open-store', url: href, background: settings.storeInBackground } )
				.then( ( response ) =>
				{
					if( !response?.success )
					{
						fallback();
					}
				} )
				.catch( fallback );
		}
		catch
		{
			// After the extension updates, tabs that were already open keep running the old copy of this script.
			// It can't talk to the extension any more and sendMessage throws right away, so open the page directly.
			fallback();
		}
	};

	document.addEventListener( 'keydown', ( e ) =>
	{
		if( e.repeat || e.isComposing )
		{
			return;
		}

		const action = SHORTCUT_ACTIONS.find( ( { id } ) => EventMatches( e, settings.shortcuts[ id ] ) )?.id;

		if( !action )
		{
			return;
		}

		// Don't steal keys while typing in search boxes etc. isContentEditable also covers
		// contenteditable="plaintext-only" and elements inside an editable area.
		if( e.target instanceof Element && ( e.target.closest( 'input, textarea, select' ) || ( e.target instanceof HTMLElement && e.target.isContentEditable ) ) )
		{
			return;
		}

		if( IS_STEAM_STORE && !settings.steamStorePages )
		{
			return;
		}

		// No popup open, or this action doesn't work here (e.g. Wishlist without the SteamDB extension,
		// or Store on Steam's own page): leave the key alone
		const todo = FindHoverTarget()?.actions[ action ];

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
				OpenStore( todo.href );
				break;

			case 'click':
				Press( todo.element, todo.flash );
				break;

			// A game in Steam's older store sections, or one of Steam's newer capsules (sent to its "..." button):
			// steam-page-click.js does it from the page's own context
			case 'toggle':
				SendToPage( `hotkeys-steamdb:toggle-${action}`, todo.element, todo.flash );
				break;

			case 'capsule':
				SendToPage( `hotkeys-steamdb:capsule-${action}`, todo.element, todo.flash );
				break;
		}
	}, true );
} )();
