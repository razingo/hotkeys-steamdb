// @ts-check
'use strict';

// Needs: StoreRequest, LOG_PREFIX and ExtApi from shared.js; SettingsStore and KeyLog from store.js;
// FindHoverTarget from hover-target.js; PageBridge from page-bridge.js; DecidePress and PressSession from key-press.js
//
// Runs on steamdb.info (buttons in the game popup) and on the Steam store: game pages, the front page,
// store lists, recommendations and sale pages. hover-target.js finds what's under the mouse and how each
// shortcut works there, and key-press.js decides what a press does, remembering the cooldowns and the popup between
// presses (PressSession). This file listens for the keys and does it: flashing, opening, clicking, sending and
// recording, and watching the page for a popup that's being redrawn. On Steam, steam-page-click.js does the clicking.

( () =>
{
	// One copy handles the keys, the newest. On install and on updates background.js adds this file to tabs that were
	// already open, so a tab can have two: one the browser added too, or the old version's, cut off from the extension
	// by the update (Q would open in front, settings changes wouldn't reach it, nothing would be kept for the bug report).
	// Each copy puts its own mark here, which a newer copy in the same place replaces, and a copy acts only while the
	// mark is still its own and its extension is still there. Chrome gives the old version's copy a place of its own,
	// so there it's the second check that makes it stand aside. Nothing passes between the copies, so a page can't
	// pretend to be one, and a page element named like the mark can't match it.
	const mark = {};
	globalThis.__popupHotkeysContent = mark;
	const InCharge = () => globalThis.__popupHotkeysContent === mark && !!ExtApi.runtime?.id;

	/** @type {Settings|null} null for the few milliseconds before they've loaded, and while they can't be read; keys are left alone then */
	let settings = null;

	// When the settings can't be read, what comes back is the defaults, which aren't yours: a shortcut you turned off
	// would work again. So until a read works, the keys are left alone, as before they load.
	SettingsStore.watch( ( latest, syncOn, readError ) =>
	{
		settings = readError ? null : latest;
	} );

	// The manifest only runs this on SteamDB and the Steam store
	const SITE = location.hostname === 'steamdb.info' ? 'steamdb' : 'steam';

	/** What has focus, as plain facts for the key gate */
	const FocusOf = ( el ) => el instanceof HTMLElement
		? { tag: el.localName, type: el instanceof HTMLInputElement ? el.type : '', editable: el.isContentEditable }
		: { tag: '' };

	// The colours and how long a flash stays on are DecidePress.FLASH (key-press.js), next to what flashes
	const FLASH = DecidePress.FLASH;

	// Remembers each button's own outline, offset and shadow (with their priorities) while it's flashing. Without this, a
	// second flash within FLASH.ms would save the first flash's look as "the original" and leave it on for good.
	const LOOK = [ 'outline', 'outline-offset', 'box-shadow' ];

	/** @type {WeakMap<HTMLElement, {look: string[][], timer: number}>} */
	const flashing = new WeakMap();

	const Flash = ( el, color, nothingDone ) =>
	{
		const current = flashing.get( el );
		const look = current ? current.look : LOOK.map( ( name ) => [ el.style.getPropertyValue( name ), el.style.getPropertyPriority( name ) ] );
		clearTimeout( current?.timer );

		// Inside the element, so a parent that clips can't cut it, and "important" so the page's own stylesheet can't turn
		// it off. The thin dark line outside makes it show on a light page. A dashed ring means nothing was done.
		el.style.setProperty( 'outline', `${FLASH.width}px ${nothingDone ? 'dashed' : 'solid'} ${color}`, 'important' );
		el.style.setProperty( 'outline-offset', `-${FLASH.width}px`, 'important' );
		el.style.setProperty( 'box-shadow', `0 0 0 1px ${FLASH.edge}`, 'important' );
		flashing.set( el, {
			look,
			timer: setTimeout( () =>
			{
				LOOK.forEach( ( name, i ) => el.style.setProperty( name, look[ i ][ 0 ], look[ i ][ 1 ] ) );
				flashing.delete( el );
			}, FLASH.ms ),
		} );
	};

	// Blue when it worked, amber when it didn't
	const FlashResult = ( element, ok ) => Flash( element, ok ? FLASH.ok : FLASH.nothingDone, !ok );

	/**
	 * What PageBridge needs to follow one press while it waits for an answer: the flash goes on the game (for a
	 * capsule that's the game, not its "..." button), and a late answer settles the press's record.
	 * @param {{settle: ( result: string ) => void}} press @param {HTMLElement} flash
	 */
	const FollowEdges = ( press, flash ) => ( {
		flash: ( ok ) => FlashResult( flash, ok ),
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
	 * What PageBridge.Perform needs from the page, for a press that is carried out: the flash, the console, the log,
	 * Steam's page, the extension's messages, new tabs and a click. warn and start are given the plan. PressSession.Press
	 * adds holding the key and the cooldown's start and finish, and Perform decides the order.
	 */
	const edges = {
		flash: FlashResult,
		warn: ( plan ) => console.warn( `${LOG_PREFIX} steam-page-click.js has nothing for ${plan.action} here` ),
		start: ( plan ) => KeyLog.Start( { id: PageBridge.NewPressId(), action: plan.action, site: SITE, layout: plan.layout, lang: document.documentElement.lang } ),
		follow: FollowEdges,
		page: PageEdges,
		sendStore: ( url, background ) => ExtApi.runtime.sendMessage( StoreRequest( url, background ) ),
		openDirect: ( url ) => window.open( url, '_blank', 'noopener' ),
		click: ( element ) => element.click(),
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

	const session = PressSession( { site: SITE, findTarget: () => FindHoverTarget( SITE ), watch: WatchPage, setTimer: setTimeout, clearTimer: clearTimeout } );

	document.addEventListener( 'keydown', ( e ) =>
	{
		// A page can fire its own key events. Only a key you pressed counts, and only in the copy that's in charge.
		if( !e.isTrusted || !InCharge() )
		{
			return;
		}

		// The key is kept from the page when there's something here for it to do, or while waiting for a popup
		const hold = () =>
		{
			e.preventDefault();
			e.stopPropagation();
		};

		// For a key typed inside an open shadow root, e.target is the host. The first element on the path is the real one.
		session.Press( e, { focus: FocusOf( e.composedPath()[ 0 ] ?? e.target ), settings: () => settings, hold, edges } );
	}, true );
} )();
