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

	// Only to label a record when there's no hover target to say which site this is. It never decides what a key does.
	const SiteHere = () => location.hostname === 'steamdb.info' ? 'steamdb' : 'steam';

	// Each press's record gets an id, so a failure that comes back later settles that record instead of adding one
	let pressCount = 0;
	const NewPressId = () => `${Date.now().toString( 36 )}-${++pressCount}`;

	/**
	 * Records what became of a key press that was one of your shortcuts: "done", or why nothing happened. One quiet
	 * console line (shown with the console's "Verbose" level) and one record for the About tab's bug report details.
	 * @param {{id: string, action: string, site: 'steam'|'steamdb', result: string}} press
	 */
	const Record = ( { id, action, site, result } ) =>
	{
		// Steam's page can answer "unavailable" while the event is still being sent, before the press is recorded
		const final = early.get( id ) ?? result;
		early.delete( id );
		recorded.add( id );

		// Only recent presses can still fail later, so the oldest ids can go
		if( recorded.size > 50 )
		{
			recorded.delete( recorded.values().next().value );
		}

		console.debug( `${LOG_PREFIX} ${action} on ${site}: ${final}` );
		KeyLog.add( { id, time: new Date().toISOString(), site, action, result: final } );
	};

	/** @type {Set<string>} presses already recorded */
	const recorded = new Set();

	/** @type {Map<string, string>} failures that came back before their press was recorded */
	const early = new Map();

	/** Something sent on its way failed after all: the same record gets the reason */
	const Settle = ( id, action, result ) =>
	{
		if( !recorded.has( id ) )
		{
			early.set( id, result );
			return;
		}

		console.debug( `${LOG_PREFIX} ${action}: ${result} after all` );
		KeyLog.settle( id, result );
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
	// goes where the green one was (for a capsule that's the game, not its "..." button), and that press is settled.
	/** @type {WeakMap<HTMLElement, {flash: HTMLElement, id: string, action: string}>} */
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

	/**
	 * Sends an action to steam-page-click.js, which does it from the page's own context
	 * @returns {string} the result for the record: done, or no-listener
	 */
	const SendToPage = ( how, press, element, flash ) =>
	{
		const name = PAGE_EVENTS[ how ] ?? PAGE_EVENTS[ `${how} ${press.action}` ];

		// A combination nobody listens for would quietly do nothing, so say so instead
		if( !name )
		{
			console.warn( `${LOG_PREFIX} steam-page-click.js can't do ${press.action} by ${how}` );
			Flash( flash, FLASH_NOTHING_DONE );
			return 'no-listener';
		}

		sentTo.set( element, { flash, id: press.id, action: press.action } );
		element.dispatchEvent( new CustomEvent( name, { bubbles: true } ) );
		return 'done';
	};

	// Only ever answers something this script sent, so on SteamDB, where nothing is sent, it never fires
	document.addEventListener( 'hotkeys-steamdb:unavailable', ( e ) =>
	{
		const sent = e.target instanceof HTMLElement && sentTo.get( e.target );

		// Only for something this script sent, so the page can't make anything else flash
		if( sent )
		{
			Flash( sent.flash, FLASH_NOTHING_DONE );
			Settle( sent.id, sent.action, 'page-unavailable' );
		}
	} );

	/**
	 * Opens a Steam store page in a new tab, through background.js, which can put it next to this tab and in the
	 * background. Anything that doesn't open gets the amber flash.
	 * - Only Steam store links (IsSteamStoreLink in shared.js). Anything else opens nothing.
	 * - background.js answering "no", or no answer at all: nothing opens, and the press is settled with why.
	 *   Without an answer the tab may have opened already, so opening it here too could make a second one.
	 * - The extension gone: after an update, tabs that were already open keep running the old copy of this script,
	 *   which can't reach the extension any more, and sending throws right away (Chrome; Firefox stops old scripts).
	 *   Then the page opens directly. A page can only open tabs in front, so "background tab" can't apply there.
	 * @param {string} href @param {HTMLElement} flash @param {{id: string, action: string}} press
	 * @returns {string} the result for the record, as far as it's known now
	 */
	const OpenStore = ( href, flash, press ) =>
	{
		const NothingOpened = ( reason ) =>
		{
			Flash( flash, FLASH_NOTHING_DONE );
			Settle( press.id, press.action, reason );
		};

		if( !IsSteamStoreLink( href ) )
		{
			Flash( flash, FLASH_NOTHING_DONE );
			return 'not-a-store-link';
		}

		let answer;

		try
		{
			answer = ExtApi.runtime.sendMessage( { type: 'open-store', url: href, background: settings.storeInBackground } );
		}
		catch
		{
			window.open( href, '_blank', 'noopener' );
			return 'opened-directly';
		}

		Promise.resolve( answer ).then( ( response ) =>
		{
			if( !response?.success )
			{
				NothingOpened( 'extension-said-no' );
			}
		}, () => NothingOpened( 'no-answer' ) );

		return 'done';
	};

	/**
	 * Works out what a key press does and does it. Returns what to record: null for keys that aren't shortcuts and
	 * for repeats, otherwise the press with its result, "done" or why nothing happened.
	 * @param {KeyboardEvent} e
	 * @returns {{id: string, action: string, site: 'steam'|'steamdb', result: string}|null}
	 */
	const Handle = ( e ) =>
	{
		// Repeats, typing in a text box (but not a focused checkbox or button), and keys that aren't shortcuts
		const decision = KeyGate( e, { focus: FocusOf( e.target ), shortcuts: settings.shortcuts, verdicts } );

		if( !( 'action' in decision ) )
		{
			// Only recorded when it was one of your shortcuts. Repeats and other keys never are.
			const typed = ( decision.skip === 'typing' || decision.skip === 'composing' ) && ActionForKey( e, settings.shortcuts, verdicts );
			return typed ? { id: NewPressId(), action: typed, site: SiteHere(), result: decision.skip } : null;
		}

		const target = FindHoverTarget();
		const press = { id: NewPressId(), action: decision.action, site: target?.site ?? SiteHere() };

		if( press.site === 'steam' && !settings.steamStorePages )
		{
			return { ...press, result: 'steam-off' };
		}

		// No popup open, or this action doesn't work here (e.g. Wishlist without the SteamDB extension,
		// or Store on Steam's own page): leave the key alone
		const todo = target?.actions[ press.action ];

		if( !todo )
		{
			return { ...press, result: 'no-target' };
		}

		e.preventDefault();
		e.stopPropagation();

		if( !TryStartCooldown( press.action ) )
		{
			// Too soon after the previous one: ignore the press, with an amber flash so it's clear why
			Flash( todo.flash, FLASH_NOTHING_DONE );
			return { ...press, result: 'cooldown' };
		}

		Flash( todo.flash );

		switch( todo.how )
		{
			case 'open':
				return { ...press, result: OpenStore( todo.href, todo.flash, press ) };

			// On SteamDB
			case 'click':
				todo.element.click();
				return { ...press, result: 'done' };

			// On Steam: a button, a game in Steam's older store sections (Steam's own functions), or one of
			// Steam's newer capsules (sent to its "..." button, steam-page-click.js picks from its menu)
			default:
				return { ...press, result: SendToPage( todo.how, press, todo.element, todo.flash ) };
		}
	};

	document.addEventListener( 'keydown', ( e ) =>
	{
		if( !settings )
		{
			return;
		}

		const press = Handle( e );

		if( press )
		{
			Record( press );
		}
	}, true );
} )();
