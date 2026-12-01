'use strict';

// Uses SettingsStore, JudgeSettings, KeyGate, KeyLog, LOG_PREFIX and ExtApi from shared.js, FindHoverTarget from
// hover-target.js, DecidePress from key-press.js and PageBridge from page-bridge.js
//
// Runs on steamdb.info (buttons in the game popup) and on the Steam store: game pages, the front page,
// store lists, recommendations and sale pages. hover-target.js finds what's under the mouse and how each
// shortcut works there, and key-press.js decides what a press does. This file listens for the keys and does it:
// flashing, opening, clicking, sending and recording. On Steam, steam-page-click.js does the actual clicking.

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

	/** When each cooldown group last started, for key-press.js, which explains the cooldown */
	/** @type {Record<string, number>} */
	const lastUsed = {};

	/**
	 * Sends an action to steam-page-click.js, which does it from the page's own context and answers. page-bridge.js
	 * decides what each answer, or the lack of one, means: what to record and what to flash. The flash goes on the
	 * game (for a capsule that's the game, not its "..." button): blue for done, amber for anything else.
	 *
	 * The press's id and how long the page may take go along as attributes on the element, which both sides can
	 * read in every browser (extra event data from an extension needs special handling in Firefox). The page reads
	 * them straight away, so they're removed as soon as the event is sent. Its answer names the press, so a late
	 * answer can only settle the press it's for.
	 * @returns {string} the result for the record as far as it's known now: done, page-unavailable or waiting
	 */
	const SendToPage = ( name, press, element, flash ) =>
	{
		let phase = 'sending';
		let early;
		let timer = 0;

		const Apply = ( step ) =>
		{
			phase = step.phase;

			if( 'flash' in step )
			{
				Flash( flash, step.flash ? FLASH_OK : FLASH_NOTHING_DONE );
			}

			if( step.settle )
			{
				Settle( press.id, press.action, step.settle );
			}

			if( phase === 'answered' )
			{
				Stop();
			}

			return step;
		};

		const OnAnswer = ( answer ) => () =>
		{
			if( phase === 'sending' )
			{
				early ??= answer;
				return;
			}

			clearTimeout( timer );
			Apply( PageBridge.Step( phase, { answer } ) );
		};

		const answers = { done: OnAnswer( 'done' ), unavailable: OnAnswer( 'unavailable' ) };

		// Late answers are still listened for a while after giving up, to correct the record
		const Stop = () =>
		{
			clearTimeout( timer );

			for( const [ answer, listener ] of Object.entries( answers ) )
			{
				document.removeEventListener( `hotkeys-steamdb:${answer}:${press.id}`, listener );
			}
		};

		for( const [ answer, listener ] of Object.entries( answers ) )
		{
			document.addEventListener( `hotkeys-steamdb:${answer}:${press.id}`, listener );
		}

		element.dataset.hotkeysPress = press.id;
		element.dataset.hotkeysWait = String( PageBridge.PAGE_WAIT_MS );
		element.dispatchEvent( new CustomEvent( name, { bubbles: true } ) );
		delete element.dataset.hotkeysPress;
		delete element.dataset.hotkeysWait;

		const sent = Apply( PageBridge.Step( phase, early ? { sent: true, answer: early } : { sent: true } ) );

		if( phase === 'waiting' )
		{
			timer = setTimeout( () =>
			{
				Apply( PageBridge.Step( phase, { deadline: true } ) );
				timer = setTimeout( Stop, 10 * PageBridge.ANSWER_MS );
			}, PageBridge.ANSWER_MS );
		}

		return sent.record;
	};

	/**
	 * Opens a Steam store page in a new tab, through background.js, which can put it next to this tab and in the
	 * background. Anything that doesn't open gets the amber flash. key-press.js has already checked it's a Steam
	 * store link (IsSteamStoreLink in shared.js), and background.js checks again.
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
		const Answered = ( response, failed ) =>
		{
			const result = PageBridge.StoreResult( response, failed );

			if( result )
			{
				Flash( flash, FLASH_NOTHING_DONE );
				Settle( press.id, press.action, result );
			}
		};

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

		Promise.resolve( answer ).then( ( response ) => Answered( response, false ), () => Answered( undefined, true ) );

		return 'done';
	};

	/** Runs what DecidePress planned, and gives the result to record, as far as it's known now */
	const Run = ( run, press ) =>
	{
		if( 'open' in run )
		{
			return OpenStore( run.open, run.flash, press );
		}

		if( 'click' in run )
		{
			run.click.click();
			return 'done';
		}

		return SendToPage( run.send, press, run.element, run.flash );
	};

	document.addEventListener( 'keydown', ( e ) =>
	{
		if( !settings )
		{
			return;
		}

		// Repeats, typing in a text box (but not a focused checkbox or button), and keys that aren't shortcuts
		const gate = KeyGate( e, { focus: FocusOf( e.target ), shortcuts: settings.shortcuts, verdicts } );
		const now = performance.now();
		const plan = DecidePress( gate, { site: SITE, steamOn: settings.steamStorePages, findTarget: FindHoverTarget, now, lastUsed } );

		if( !plan )
		{
			return;
		}

		if( plan.prevent )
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
		Record( { ...press, result: plan.run ? Run( plan.run, press ) : plan.result } );
	}, true );
} )();
