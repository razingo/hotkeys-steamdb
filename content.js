'use strict';

// Needs: StoreRequest, LOG_PREFIX and ExtApi from shared.js; JudgeSettings from rulebook.js; SettingsStore and
// KeyLog from store.js; FindHoverTarget from hover-target.js; PageBridge from page-bridge.js; KeyGate, DecidePress
// and PressSession from key-press.js
//
// Runs on steamdb.info (buttons in the game popup) and on the Steam store: game pages, the front page,
// store lists, recommendations and sale pages. hover-target.js finds what's under the mouse and how each
// shortcut works there, and key-press.js decides what a press does, remembering the cooldowns and the popup between
// presses (PressSession). This file listens for the keys and does it: flashing, opening, clicking, sending and
// recording, and watching the page for a popup that's being redrawn. On Steam, steam-page-click.js does the clicking.

( () =>
{
	// Added once only. On a fresh install background.js adds this file to tabs that were already open; if the browser
	// had done that too, a second copy would make every key press count twice.
	if( globalThis.__popupHotkeysContent )
	{
		return;
	}

	globalThis.__popupHotkeysContent = true;

	/** @type {Settings|null} null for the few milliseconds before they've loaded; keys are left alone until then */
	let settings = null;

	/** Which shortcuts are active, worked out once per settings change instead of on every key press */
	let verdicts = {};

	SettingsStore.watch( ( latest ) =>
	{
		settings = latest;
		verdicts = JudgeSettings( latest.shortcuts );
	} );

	// The manifest only runs this on SteamDB and the Steam store
	const SITE = location.hostname === 'steamdb.info' ? 'steamdb' : 'steam';

	/** What has focus, as plain facts for KeyGate */
	const FocusOf = ( el ) => el instanceof HTMLElement
		? { tag: el.localName, type: el instanceof HTMLInputElement ? el.type : '', editable: el.isContentEditable }
		: { tag: '' };

	// The colours and how long a flash stays on are DecidePress.FLASH (key-press.js), next to what flashes
	const FLASH = DecidePress.FLASH;

	// Remembers each button's own outline and its offset while it's flashing. Without this, a second flash within FLASH.ms
	// would save the first flash's outline as "the original" and leave it on for good.
	/** @type {WeakMap<HTMLElement, {outline: string, offset: string, timer: number}>} */
	const flashing = new WeakMap();

	const Flash = ( el, color ) =>
	{
		const current = flashing.get( el );
		const outline = current ? current.outline : el.style.outline;
		const offset = current ? current.offset : el.style.outlineOffset;
		clearTimeout( current?.timer );

		// A small gap between the ring and the edge, so it doesn't blend into a button's own border
		el.style.outline = `2px solid ${color}`;
		el.style.outlineOffset = '2px';
		flashing.set( el, {
			outline,
			offset,
			timer: setTimeout( () =>
			{
				el.style.outline = outline;
				el.style.outlineOffset = offset;
				flashing.delete( el );
			}, FLASH.ms ),
		} );
	};

	/**
	 * What PageBridge needs to follow one press while it waits for an answer: the flash goes on the game (for a
	 * capsule that's the game, not its "..." button), and a late answer settles the press's record.
	 * @param {{settle: ( result: string ) => void}} press @param {HTMLElement} flash
	 */
	const FollowEdges = ( press, flash ) => ( {
		flash: ( ok ) => Flash( flash, ok ? FLASH.ok : FLASH.nothingDone ),
		settle: press.settle,
		setTimer: ( run, ms ) => setTimeout( run, ms ),
		clearTimer: ( timer ) => clearTimeout( timer ),
	} );

	/**
	 * Steam's page, the way PageBridge.SendEvent sees it: answers come in as events on the document, and the press's
	 * id and wait go on the element for as long as the event is being sent, since the page reads them straight away.
	 * @param {HTMLElement} element
	 */
	const PageEdges = ( element ) => ( {
		listen: ( type, handler ) =>
		{
			document.addEventListener( type, handler );
			return () => document.removeEventListener( type, handler );
		},
		dispatch: ( name, attributes ) =>
		{
			Object.assign( element.dataset, attributes );
			element.dispatchEvent( new CustomEvent( name, { bubbles: true } ) );

			for( const attribute of Object.keys( attributes ) )
			{
				delete element.dataset[ attribute ];
			}
		},
	} );

	/**
	 * Runs what DecidePress planned, and gives the result to record, as far as it's known now. A SteamDB click is done
	 * as soon as it's clicked, so its result is the plan's own ("done"); opening and sending say how they went.
	 */
	const Run = ( plan, press ) =>
	{
		const { run } = plan;

		if( 'open' in run )
		{
			return PageBridge.OpenStore( {
				...FollowEdges( press, run.flash ),
				send: () => ExtApi.runtime.sendMessage( StoreRequest( run.open, settings.storeInBackground ) ),
				openDirect: () => window.open( run.open, '_blank', 'noopener' ),
			} );
		}

		if( 'click' in run )
		{
			run.click.click();
			return plan.result;
		}

		return PageBridge.SendEvent( run.send, press, { ...FollowEdges( press, run.flash ), ...PageEdges( run.element ) } );
	};

	const session = PressSession( { site: SITE, findTarget: () => FindHoverTarget( SITE ) } );

	/** Keeps the key from the page, flashes and starts the cooldown as the plan says, then runs it and records how it went */
	const Carry = ( plan, now, e ) =>
	{
		if( plan.prevent && e )
		{
			e.preventDefault();
			e.stopPropagation();
		}

		session.Started( plan, now );

		if( plan.flash )
		{
			Flash( plan.flash.element, plan.flash.ok ? FLASH.ok : FLASH.nothingDone );
		}

		if( plan.warn )
		{
			console.warn( `${LOG_PREFIX} steam-page-click.js has nothing for ${plan.action} here` );
		}

		const press = KeyLog.Start( { action: plan.action, site: SITE } );
		press.record( plan.run ? Run( plan, press ) : plan.result );
	};

	/**
	 * Tells the session when the page changes, for a press that's waiting on a popup being redrawn. The page is
	 * searched once per frame at most, however many changes the redraw makes. Gives back a way to stop.
	 */
	const WatchPage = ( changed ) =>
	{
		let frame = 0;

		const observer = new MutationObserver( () =>
		{
			frame ||= requestAnimationFrame( () =>
			{
				frame = 0;
				changed();
			} );
		} );

		observer.observe( document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true } );

		return () =>
		{
			observer.disconnect();
			cancelAnimationFrame( frame );
		};
	};

	document.addEventListener( 'keydown', ( e ) =>
	{
		// A page can fire its own key events. Only a key you pressed counts.
		if( !settings || !e.isTrusted )
		{
			return;
		}

		// Repeats, typing in a text box (but not a focused checkbox or button), and keys that aren't shortcuts
		const gate = KeyGate( e, { focus: FocusOf( e.target ), shortcuts: settings.shortcuts, verdicts } );
		const { plan, at } = session.Decide( gate, settings );

		if( !plan )
		{
			return;
		}

		// The key is kept from the page while waiting: it was meant for the popup
		if( plan.wait )
		{
			e.preventDefault();
			e.stopPropagation();
			session.Wait( gate, () => settings, plan, { watch: WatchPage, setTimer: setTimeout, clearTimer: clearTimeout, carry: Carry } );
			return;
		}

		Carry( plan, at, e );
	}, true );
} )();
