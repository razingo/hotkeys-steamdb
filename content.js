'use strict';

// Uses SHORTCUT_ACTIONS, SettingsStore, JudgeSettings, KeyGate, ActionForKey, KeyLog, LOG_PREFIX, IsSteamStoreLink
// and ExtApi from shared.js, and FindHoverTarget from hover-target.js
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

	// Only for the records: the hover target knows the site too, but there may not be one
	const SiteHere = () => location.hostname === 'steamdb.info' ? 'steamdb' : 'steam';

	/**
	 * Notes what became of a key press that was one of your shortcuts: "done", or why nothing happened. One quiet
	 * console line (shown with the console's "Verbose" level) and one record for the About tab's bug report details.
	 * @param {string} action @param {'steam'|'steamdb'} site @param {string} result
	 */
	const Note = ( action, site, result ) =>
	{
		console.debug( `${LOG_PREFIX} ${action} on ${site}: ${result}` );
		KeyLog.add( { time: new Date().toISOString(), site, action, result } );
	};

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

	// What was sent to steam-page-click.js, by the element it went to. When it answers "unavailable", the amber flash
	// goes where the green one was (for a capsule that's the game, not its "..." button), and it's noted for that action.
	/** @type {WeakMap<HTMLElement, {flash: HTMLElement, action: string}>} */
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
			console.warn( `${LOG_PREFIX} steam-page-click.js can't do ${action} by ${how}` );
			Flash( flash, FLASH_NOTHING_DONE );
			Note( action, 'steam', 'no-listener' );
			return false;
		}

		sentTo.set( element, { flash, action } );
		element.dispatchEvent( new CustomEvent( name, { bubbles: true } ) );
		return true;
	};

	// Only ever answers something this script sent, so on SteamDB, where nothing is sent, it never fires
	document.addEventListener( 'hotkeys-steamdb:unavailable', ( e ) =>
	{
		const sent = e.target instanceof HTMLElement && sentTo.get( e.target );

		// Only for something this script sent, so the page can't make anything else flash
		if( sent )
		{
			Flash( sent.flash, FLASH_NOTHING_DONE );
			Note( sent.action, 'steam', 'page-unavailable' );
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
	 * Returns false when it's already clear nothing will open.
	 * @param {string} href @param {HTMLElement} flash @param {'steam'|'steamdb'} site
	 */
	const OpenStore = ( href, flash, site ) =>
	{
		const NothingOpened = ( reason ) =>
		{
			Flash( flash, FLASH_NOTHING_DONE );
			Note( 'store', site, reason );
		};

		if( !IsSteamStoreLink( href ) )
		{
			NothingOpened( 'not-a-store-link' );
			return false;
		}

		let answer;

		try
		{
			answer = ExtApi.runtime.sendMessage( { type: 'open-store', url: href, background: settings.storeInBackground } );
		}
		catch
		{
			window.open( href, '_blank', 'noopener' );
			Note( 'store', site, 'opened-directly' );
			return false;
		}

		Promise.resolve( answer ).then( ( response ) =>
		{
			if( !response?.success )
			{
				NothingOpened( 'extension-said-no' );
			}
		}, () => NothingOpened( 'no-answer' ) );

		return true;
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
			// Only noted when it was one of your shortcuts. Repeats and other keys never are.
			const typed = ( decision.skip === 'typing' || decision.skip === 'composing' ) && ActionForKey( e, settings.shortcuts, verdicts );

			if( typed )
			{
				Note( typed, SiteHere(), decision.skip );
			}

			return;
		}

		const { action } = decision;

		const target = FindHoverTarget();
		const site = target?.site ?? SiteHere();

		if( site === 'steam' && !settings.steamStorePages )
		{
			Note( action, site, 'steam-off' );
			return;
		}

		// No popup open, or this action doesn't work here (e.g. Wishlist without the SteamDB extension,
		// or Store on Steam's own page): leave the key alone
		const todo = target?.actions[ action ];

		if( !todo )
		{
			Note( action, site, 'no-target' );
			return;
		}

		e.preventDefault();
		e.stopPropagation();

		if( !TryStartCooldown( action ) )
		{
			// Too soon after the previous one: ignore the press, with an amber flash so it's clear why
			Flash( todo.flash, FLASH_NOTHING_DONE );
			Note( action, site, 'cooldown' );
			return;
		}

		Flash( todo.flash );

		let sent = true;

		switch( todo.how )
		{
			case 'open':
				sent = OpenStore( todo.href, todo.flash, site );
				break;

			// On SteamDB
			case 'click':
				todo.element.click();
				break;

			// On Steam: a button, a game in Steam's older store sections (Steam's own functions), or one of
			// Steam's newer capsules (sent to its "..." button, steam-page-click.js picks from its menu)
			default:
				sent = SendToPage( todo.how, action, todo.element, todo.flash );
				break;
		}

		// Sent on its way. If it fails later (no answer, or Steam's page couldn't do it), that's noted too.
		if( sent )
		{
			Note( action, site, 'done' );
		}
	}, true );
} )();
