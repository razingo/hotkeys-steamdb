'use strict';

// Needs: SettingsStore, JudgeSettings, KeyGate, KeyLog, CooldownsOf, LOG_PREFIX and ExtApi from shared.js; FindHoverTarget from
// hover-target.js; DecidePress from key-press.js; PageBridge from page-bridge.js
//
// Runs on steamdb.info (buttons in the game popup) and on the Steam store: game pages, the front page,
// store lists, recommendations and sale pages. hover-target.js finds what's under the mouse and how each
// shortcut works there, and key-press.js decides what a press does. This file listens for the keys and does it:
// flashing, opening, clicking, sending and recording. On Steam, steam-page-click.js does the actual clicking.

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
		console.debug( `${LOG_PREFIX} ${action} on ${site}: ${result}` );
		KeyLog.add( { id, time: new Date().toISOString(), site, action, result } );
	};

	/**
	 * The answer for a press that was waiting came in: the same record gets it. Answers always come after the press
	 * was recorded: the ones that come back straight away are handled before it's recorded (see SendToPage).
	 */
	const Settle = ( id, action, result ) =>
	{
		console.debug( `${LOG_PREFIX} ${action}: ${result} after all` );
		KeyLog.settle( id, result );
	};

	/** What has focus, as plain facts for KeyGate */
	const FocusOf = ( el ) => el instanceof HTMLElement
		? { tag: el.localName, type: el instanceof HTMLInputElement ? el.type : '', editable: el.isContentEditable }
		: { tag: '' };

	const FLASH_OK = '#66c0f4';

	// Amber: the key was heard, but nothing was done (the press's record in the bug report details says why)
	const FLASH_NOTHING_DONE = '#e0a100';

	// How long a flash stays on
	const FLASH_MS = 300;

	// Remembers each button's own outline and its offset while it's flashing. Without this, a second flash within FLASH_MS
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
			}, FLASH_MS ),
		} );
	};

	/** When each cooldown group last started, handed to DecidePress (key-press.js explains the cooldown) @type {Record<string, number>} */
	const lastUsed = {};

	/**
	 * Follows one press while it waits for an answer, step by step, as stepOf (from page-bridge.js) decides:
	 * flashes and settles the record when it says so, gives up after PageBridge.ANSWER_MS, and stops listening
	 * when it says to. The flash goes on the game (for a capsule that's the game, not its "..." button).
	 * @param {{id: string, action: string}} press @param {HTMLElement} flash
	 * @param {( phase: string, event: object ) => BridgeStep} stepOf
	 */
	const Await = ( press, flash, stepOf ) =>
	{
		let phase = 'sending';
		let timer = 0;
		let stopped = false;
		const onStop = [];

		const Stop = () =>
		{
			stopped = true;
			clearTimeout( timer );
			onStop.forEach( ( cleanUp ) => cleanUp() );
		};

		/** @returns {BridgeStep} */
		const Apply = ( event ) =>
		{
			if( stopped )
			{
				return { phase };
			}

			const step = stepOf( phase, event );
			const wasWaiting = phase === 'waiting';
			phase = step.phase;

			if( 'flash' in step )
			{
				Flash( flash, step.flash ? FLASH_OK : FLASH_NOTHING_DONE );
			}

			if( step.settle )
			{
				Settle( press.id, press.action, step.settle );
			}

			if( step.stop )
			{
				Stop();
			}
			else if( step.stopAfter )
			{
				clearTimeout( timer );
				timer = setTimeout( Stop, step.stopAfter );
			}
			else if( phase === 'waiting' && !wasWaiting )
			{
				timer = setTimeout( () => Apply( { deadline: true } ), PageBridge.ANSWER_MS );
			}

			return step;
		};

		return { Apply, Phase: () => phase, OnStop: ( cleanUp ) => onStop.push( cleanUp ) };
	};

	/**
	 * Sends an action to steam-page-click.js, which does it from the page's own context and answers.
	 * PageBridge.Step decides what each answer, or the lack of one, means.
	 *
	 * The press's id and how long the page may take go along as attributes on the element, which both sides can
	 * read in every browser (extra event data from an extension needs special handling in Firefox). The page reads
	 * them straight away, so they're removed as soon as the event is sent. Its answer names the press, so a late
	 * answer can only settle the press it's for. Buttons and list rows answer before the event has finished sending.
	 * @returns {string} the result for the record as far as it's known now: done, page-unavailable or waiting
	 */
	const SendToPage = ( name, press, element, flash ) =>
	{
		const waiting = Await( press, flash, PageBridge.Step );
		let early;

		const OnAnswer = ( answer ) => () =>
		{
			if( waiting.Phase() === 'sending' )
			{
				early ??= answer;
				return;
			}

			waiting.Apply( { answer } );
		};

		for( const answer of [ 'done', 'unavailable' ] )
		{
			const type = `hotkeys-steamdb:${answer}:${press.id}`;
			const listener = OnAnswer( answer );
			document.addEventListener( type, listener );
			waiting.OnStop( () => document.removeEventListener( type, listener ) );
		}

		element.dataset.hotkeysPress = press.id;
		element.dataset.hotkeysWait = String( PageBridge.PAGE_WAIT_MS );
		element.dispatchEvent( new CustomEvent( name, { bubbles: true } ) );
		delete element.dataset.hotkeysPress;
		delete element.dataset.hotkeysWait;

		return waiting.Apply( early ? { sent: true, answer: early } : { sent: true } ).record;
	};

	/**
	 * Opens a Steam store page in a new tab, through background.js, which can put it next to this tab and in the
	 * background. PageBridge.StoreStep decides what each outcome means: blue once a tab opened, amber when
	 * background.js says no or doesn't answer (then nothing more is opened, since the tab may already be there).
	 * key-press.js has already checked it's a Steam store link (IsSteamStoreLink in shared.js), and background.js
	 * checks again.
	 *
	 * The extension gone: after an update, tabs that were already open keep running the old copy of this script,
	 * which can't reach the extension any more, and sending throws right away (Chrome; Firefox stops old scripts).
	 * Then the page opens directly. A page can only open tabs in front, so "background tab" can't apply there.
	 * @param {string} href @param {HTMLElement} flash @param {{id: string, action: string}} press
	 * @returns {string} the result for the record, as far as it's known now
	 */
	const OpenStore = ( href, flash, press ) =>
	{
		const waiting = Await( press, flash, PageBridge.StoreStep );
		let answer;

		try
		{
			answer = ExtApi.runtime.sendMessage( { type: 'open-store', url: href, background: settings.storeInBackground } );
		}
		catch
		{
			window.open( href, '_blank', 'noopener' );
			return waiting.Apply( { threw: true } ).record;
		}

		const sent = waiting.Apply( { sent: true } );
		Promise.resolve( answer ).then( ( response ) => waiting.Apply( { answer: response ?? {} } ), () => waiting.Apply( { lost: true } ) );
		return sent.record;
	};

	/**
	 * Runs what DecidePress planned, and gives the result to record, as far as it's known now. A SteamDB click is done
	 * as soon as it's clicked, so its result is the plan's own ("done"); opening and sending say how they went.
	 */
	const Run = ( plan, press ) =>
	{
		const { run } = plan;

		if( 'open' in run )
		{
			return OpenStore( run.open, run.flash, press );
		}

		if( 'click' in run )
		{
			run.click.click();
			return plan.result;
		}

		return SendToPage( run.send, press, run.element, run.flash );
	};

	/** Keeps the key from the page, flashes and starts the cooldown as the plan says, then runs it and records how it went */
	const Carry = ( plan, now, e ) =>
	{
		if( plan.prevent && e )
		{
			e.preventDefault();
			e.stopPropagation();
		}

		if( plan.cooldown )
		{
			lastUsed[ plan.cooldown ] = now;
		}

		if( plan.flash )
		{
			Flash( plan.flash.element, plan.flash.ok ? FLASH_OK : FLASH_NOTHING_DONE );
		}

		if( plan.result === 'no-listener' )
		{
			console.warn( `${LOG_PREFIX} steam-page-click.js has nothing for ${plan.action} here` );
		}

		const press = { id: NewPressId(), action: plan.action, site: SITE };
		Record( { ...press, result: plan.run ? Run( plan, press ) : plan.result } );
	};

	// steamdb.info redraws its popup after a Wishlist, Follow or Ignore (the SteamDB extension tells it to), and for a
	// moment there's no popup to find. A key pressed then waits up to POPUP_WAIT_MS for it to come back, rather than
	// doing nothing. Only right after a popup was there, so keys pressed elsewhere on SteamDB are left alone.
	const POPUP_WAIT_MS = 1000;
	let popupSeenAt = -Infinity;

	const FindTarget = () =>
	{
		const target = FindHoverTarget();

		if( target && SITE === 'steamdb' )
		{
			popupSeenAt = performance.now();
		}

		return target;
	};

	const Decide = ( gate ) =>
	{
		const now = performance.now();
		return { now, plan: DecidePress( gate, { site: SITE, steamOn: settings.steamStorePages, findTarget: FindTarget, now, lastUsed, cooldowns: CooldownsOf( settings ) } ) };
	};

	/** Watches the page until the popup is back, then decides the press again. Gives up after POPUP_WAIT_MS with no-target. */
	const WaitForPopup = ( gate, missed ) =>
	{
		let frame = 0;

		const Done = ( plan, now ) =>
		{
			observer.disconnect();
			cancelAnimationFrame( frame );
			clearTimeout( timer );
			Carry( plan, now );
		};

		// Checked once per frame at most, however many changes the redraw makes
		const observer = new MutationObserver( () =>
		{
			frame ||= requestAnimationFrame( () =>
			{
				frame = 0;

				if( FindHoverTarget() )
				{
					const { plan, now } = Decide( gate );
					Done( plan, now );
				}
			} );
		} );

		const timer = setTimeout( () => Done( missed, performance.now() ), POPUP_WAIT_MS );
		observer.observe( document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true } );
	};

	document.addEventListener( 'keydown', ( e ) =>
	{
		if( !settings )
		{
			return;
		}

		// Repeats, typing in a text box (but not a focused checkbox or button), and keys that aren't shortcuts
		const gate = KeyGate( e, { focus: FocusOf( e.target ), shortcuts: settings.shortcuts, verdicts } );
		const before = popupSeenAt;
		const { plan, now } = Decide( gate );

		if( !plan )
		{
			return;
		}

		if( plan.result === 'no-target' && now - before < POPUP_WAIT_MS )
		{
			// The key is kept from the page while waiting: it was meant for the popup
			e.preventDefault();
			e.stopPropagation();
			WaitForPopup( gate, plan );
			return;
		}

		Carry( plan, now, e );
	}, true );
} )();
