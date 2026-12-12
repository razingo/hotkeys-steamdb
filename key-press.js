// @ts-check
'use strict';

// Needs: SHORTCUT_ACTIONS, KEY_RESULT_KINDS, CooldownsOf and IsSteamStoreLink from shared.js; ActionForKey and JudgeSettings from rulebook.js; PageBridge from page-bridge.js
//
// What one key press does, worked out without touching the page: KeyGate says whether it counts and as which
// shortcut, then DecidePress what to do with it. Loaded after page-bridge.js, before content.js. content.js listens
// for the keys and carries out what DecidePress says: keep the key from the page, flash, open, click or send, and
// record the result.
//
// Only KeyGate, DecidePress and PressSession are shared. Everything else stays inside, because in Firefox all content
// scripts share one global space.

/**
 * The key gate: should this key press count, and as which action? The cheap checks come first, so typing in a
 * search box costs almost nothing. Returns { action } or { skip: reason }, the reason being one short word:
 * repeat, composing, typing or no-shortcut. For composing and typing it also gives the action when the key was
 * one of your shortcuts, so the press can be recorded. (DecidePress decides the rest, such as steam-off.)
 * @param {{code: string, ctrlKey: boolean, altKey: boolean, shiftKey: boolean, metaKey: boolean, repeat?: boolean, isComposing?: boolean}} key
 *        a KeyboardEvent works
 * @param {{focus: {tag: string, type?: string, editable?: boolean}, shortcuts: Record<string, Shortcut|null>, verdicts: Record<string, {verdict: string}>}} context
 * @returns {{action: string} | {skip: string, action?: string}}
 */
var KeyGate = ( () =>
{
	// Input types you type into. Focus on any other input, like a checkbox, a button or a slider, doesn't block shortcuts.
	const TYPING_INPUTS = new Set( [ 'text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week' ] );

	/**
	 * Whether what has focus takes typing: text boxes, editable areas, and selects (typing a letter picks an option)
	 * @param {{tag: string, type?: string, editable?: boolean}} focus tag is the element's lower-case name
	 */
	const IsTyping = ( focus ) => !!focus.editable ||
		focus.tag === 'textarea' ||
		focus.tag === 'select' ||
		( focus.tag === 'input' && TYPING_INPUTS.has( ( focus.type || 'text' ).toLowerCase() ) );

	return ( key, { focus, shortcuts, verdicts } ) =>
	{
		if( key.repeat )
		{
			return { skip: 'repeat' };
		}

		const Shortcut = () => ActionForKey( /** @type {KeyboardEvent} */ ( key ), shortcuts, verdicts );
		const Skip = ( skip ) =>
		{
			const action = Shortcut();
			return action ? { skip, action } : { skip };
		};

		// Typing an accent or using an input method for another language
		if( key.isComposing )
		{
			return Skip( 'composing' );
		}

		if( IsTyping( focus ) )
		{
			return Skip( 'typing' );
		}

		const action = Shortcut();
		return action ? { action } : { skip: 'no-shortcut' };
	};
} )();

/**
 * What content.js should do with one key press.
 *  - result: what to record, one of DecidePress.RESULTS. null when it depends on how running it goes: then what's
 *    run (open or send) gives it, through page-bridge.js.
 *  - prevent: keep the key from the page. Only when there's something here for it to do.
 *  - cooldown: the cooldown group to start now.
 *  - flash: the element to flash right away, blue (ok) or amber. Something sent to Steam's page, or a store page
 *    asked of background.js, flashes once the answer comes instead (page-bridge.js), so blue always means it happened.
 *  - warn: the press can't work because of this extension, not the page (the page script has no listener for it), so
 *    it's worth a line in the console
 *  - run: open a store page (in the background or in front, as your setting says), click a button right here (SteamDB), or send an event to steam-page-click.js
 *  - wait: on SteamDB, no popup right now but there was one a moment ago, so it's probably being redrawn. Keep the
 *    key and wait this many ms for it to come back, then decide again. If it doesn't, the plan's result stands.
 * @typedef {object} PressPlan
 * @property {string} action
 * @property {string|null} result
 * @property {boolean} prevent
 * @property {boolean} [warn]
 * @property {string} [cooldown]
 * @property {{element: HTMLElement, ok: boolean}} [flash]
 * @property {{open: string, background: boolean, flash: HTMLElement} | {click: HTMLElement} | {send: string, element: HTMLElement, flash: HTMLElement, answerMs: number}} [run]
 * @property {number} [wait]
 * @property {string} [layout] which finder found the target (hover-target.js), for the key's record
 *
 * What content.js hands to PressSession.Press: PerformEdges (page-bridge.js) except the parts the session adds itself.
 * hold and started come from the session, and warn, start and follow are asked about the plan being carried out.
 * @typedef {Parameters<typeof PageBridge.Perform>[1]} PerformEdges
 * @typedef {Omit<PerformEdges, 'hold'|'started'|'warn'|'start'|'follow'> & {warn: ( plan: PressPlan ) => void,
 *   start: ( plan: PressPlan ) => ReturnType<PerformEdges['start']>, follow: PerformEdges['follow']}} PressEdges
 */

/**
 * The press decision. Takes KeyGate's answer and what's needed to know about the page. findTarget is
 * FindHoverTarget, asked only when it's needed, so with Steam turned off the page isn't searched on every key.
 * lastUsed is when each cooldown group last started, on the same clock as now, and cooldowns is how long each group
 * stays shut (CooldownsOf in shared.js). busy is the groups whose last press is still waiting for its answer. popupSeenAt is when findTarget last found something on SteamDB, on the
 * same clock, read before this press searched. Returns null when there's nothing to record: repeats, keys that aren't your
 * shortcuts, and typing on Steam while it's turned off.
 * @param {{action?: string, skip?: string}} gate
 * @param {{site: 'steam'|'steamdb', steamOn: boolean, background?: boolean, findTarget: () => HoverTarget|null, now: number, popupSeenAt?: number, lastUsed: Record<string, number>, cooldowns: Record<string, number>, busy?: Set<string>}} context
 * @returns {PressPlan|null}
 */
var DecidePress = ( () =>
{
	// Each action's cooldown group is in SHORTCUT_ACTIONS: the ones that send a request to Steam share one, so
	// pressing keys quickly doesn't get you temporarily blocked. Store has its own, so a double press doesn't open
	// two tabs. It's per tab: sharing it across tabs would mean asking background.js on every key press, which
	// makes every press slower, for the rare case of switching tabs within a cooldown. How long each lasts is in
	// shared.js (STORE_COOLDOWN_MS and STEAM_COOLDOWN), and comes in as cooldowns.

	// Every result a plan can carry. typing and composing come from KeyGate, passed through. done is a SteamDB click,
	// which happens right here. The answers that come later are page-bridge.js's. dropped is never in a plan: it's what a
	// press that waited for a popup is recorded as when it's given up on (PressSession.Press).
	const RESULTS = {
		done: 'done',
		typing: 'typing',
		composing: 'composing',
		steamOff: 'steam-off',
		noTarget: 'no-target',
		notHere: 'not-here',
		noGameButtons: 'no-game-buttons',
		notAStoreLink: 'not-a-store-link',
		noListener: 'no-listener',
		cooldown: 'cooldown',
		steamBusy: 'steam-busy',
		dropped: 'dropped',
	};

	// steamdb.info redraws its popup after a Wishlist, Follow or Ignore (the SteamDB extension tells it to), and for a
	// moment there's no popup to find. A key pressed within this long of the last popup waits up to this long for it
	// to come back. Keys pressed elsewhere on SteamDB, with no popup a moment ago, are left alone as usual.
	const POPUP_WAIT_MS = 1000;

	// How a flash looks: blue when what the key does happened, amber when the key was heard but nothing was done
	// (the press's record in the bug report details says why), and how long it stays on. The ring is drawn inside the
	// element so a parent that clips can't cut it, with a thin dark edge so it shows on light pages too. Nothing done is
	// dashed, so where a mode replaces colours (Windows high contrast) the two still differ.
	const FLASH = { ok: '#66c0f4', nothingDone: '#e0a100', ms: 300, width: 3, edge: '#000' };

	// What KeyGate says to skip for, which is already a result (KEY_RESULT_KINDS lists them as made by the gate)
	const PASSED_THROUGH = new Set( Object.keys( KEY_RESULT_KINDS ).filter( ( result ) => KEY_RESULT_KINDS[ result ].by.includes( 'gate' ) ) );

	// In order: not a shortcut, Steam pages turned off, the gate's own skips, nothing under the mouse (or a popup about
	// to come back), this page can't do it, a link or listener that can't work, and the cooldown. Whatever's left is a
	// plan to carry out.
	const DecideHere = ( gate, { site, steamOn, background = true, findTarget, now, popupSeenAt = -Infinity, lastUsed, cooldowns, busy = new Set() } ) =>
	{
		const { action } = gate;

		// Repeats and keys that aren't shortcuts. KeyGate gives the action for typing only when it was one of yours.
		if( !action )
		{
			return null;
		}

		// With Steam turned off, the shortcuts aren't yours there, so typing them isn't worth a record
		if( site === 'steam' && !steamOn )
		{
			return gate.skip ? null : { action, result: RESULTS.steamOff, prevent: false };
		}

		// Typing in a text box, or composing an accent: the key is the page's
		if( gate.skip )
		{
			return PASSED_THROUGH.has( gate.skip ) ? { action, result: gate.skip, prevent: false } : null;
		}

		// No popup open, and no game under the mouse: leave the key alone
		const target = findTarget();

		if( !target )
		{
			// Unless SteamDB is redrawing its popup: then the key was meant for it
			if( site === 'steamdb' && now - popupSeenAt < POPUP_WAIT_MS )
			{
				return { action, result: RESULTS.noTarget, prevent: true, wait: POPUP_WAIT_MS };
			}

			return { action, result: RESULTS.noTarget, prevent: false };
		}

		// A game, but this action doesn't work on it here (e.g. Wishlist without the SteamDB extension, or Ignore on a
		// sale tile): the key is still left alone, but the game flashes amber, so it's clear the key was heard. On a game
		// page the game is its title, and Q there stays silent: Store has nothing to do on the page it is already on.
		const todo = target.actions[ action ];

		if( !todo )
		{
			const onGamePage = target.layout === 'game-page';
			const flash = target.game && !( onGamePage && action === 'store' ) && { flash: { element: target.game, ok: false } };

			// A game page with none of its buttons found (signed out, or Steam changed the page) says so, which is
			// different from one that just has no button for this key (an owned game has no Wishlist)
			const result = onGamePage && action !== 'store' && !Object.keys( target.actions ).length ? RESULTS.noGameButtons : RESULTS.notHere;
			return { action, result, prevent: false, ...flash };
		}

		const NothingDone = ( result ) => ( { action, result, prevent: true, flash: { element: todo.flash, ok: false } } );
		const way = PageBridge.WayOf( todo.how, action );

		// Known not to work before anything is sent, so these don't use up the cooldown
		if( way.run === 'open' && !IsSteamStoreLink( todo.href ) )
		{
			return NothingDone( RESULTS.notAStoreLink );
		}

		if( way.run === 'send' && !way.event )
		{
			return { ...NothingDone( RESULTS.noListener ), warn: true };
		}

		// The previous one hasn't been answered yet (a second press on a capsule would close the first press's menu), or it's
		// too soon after it: the press is ignored, with an amber flash so it's clear why. They're told apart, because one
		// is Steam being slow and the other is the cooldown you can change.
		const group = SHORTCUT_ACTIONS.find( ( { id } ) => id === action ).cooldown;

		if( busy.has( group ) )
		{
			return NothingDone( RESULTS.steamBusy );
		}

		if( now - ( lastUsed[ group ] ?? -Infinity ) < cooldowns[ group ] )
		{
			return NothingDone( RESULTS.cooldown );
		}

		const go = { action, result: null, prevent: true, cooldown: group };

		switch( way.run )
		{
			case 'open':
				return { ...go, run: { open: todo.href, background, flash: todo.flash } };

			// On SteamDB
			case 'click':
				return { ...go, result: RESULTS.done, flash: { element: todo.flash, ok: true }, run: { click: todo.element } };

			// On Steam: a button, a game in Steam's older store sections (Steam's own functions), or one of
			// Steam's newer capsules (sent to its "..." button, steam-page-click.js picks from its menu)
			case 'send':
				return { ...go, run: { send: way.event, element: todo.element, flash: todo.flash, answerMs: way.answerMs } };

			// WayOf only says open, click or send. A new kind has to be handled above, not sent to Steam's page by default.
			default:
				throw new Error( `key-press.js doesn't know how to run ${/** @type {string} */ ( way.run )}` );
		}
	};

	// The plan also says which layout the target was found by, which goes in the key's record in the bug report details
	const Decide = ( gate, context ) =>
	{
		let layout;
		const plan = DecideHere( gate, { ...context, findTarget: () => {
			const target = context.findTarget();
			layout = target?.layout;
			return target;
		} } );

		return plan && layout ? { ...plan, layout } : plan;
	};

	/**
	 * A key is waiting for the popup (its plan had a wait) and the page was looked at again: this is that new plan.
	 * Returns the plan to carry out now, or null to keep waiting. Any answer but "still nothing under the mouse"
	 * counts, so a popup that's back but can't do the action carries out as not-here, not as a timeout.
	 * @param {PressPlan} waiting @param {PressPlan|null} plan
	 */
	const AfterWait = ( waiting, plan ) => plan && plan.result !== waiting.result ? plan : null;

	// So tests can check every result has its sentence in KEY_RESULTS, and use the real waits and flash
	return Object.assign( Decide, { RESULTS: Object.values( RESULTS ), POPUP_WAIT_MS, AfterWait, FLASH } );
} )();

/**
 * What one tab remembers between key presses, and how a press goes from key to plan: when each cooldown group last
 * started, when a popup was last seen on SteamDB, which shortcuts are active for the settings it was last given, and
 * the wait for a popup that's being redrawn. content.js gives it the page (findTarget, and how to watch for changes)
 * and carries out what comes back, so none of this touches the page and the clock can be a pretend one.
 * watch starts calling changed when the page changes and gives back a way to stop; setTimer and clearTimer are the
 * page's timers. Like now, they're the same for every press, so they're given once here.
 * @param {{site: 'steam'|'steamdb', findTarget: () => HoverTarget|null, now?: () => number,
 *   watch: ( changed: () => void ) => () => void, setTimer: ( run: () => void, ms: number ) => any, clearTimer: ( timer: any ) => void}} page
 */
var PressSession = ( { site, findTarget, now = () => performance.now(), watch, setTimer, clearTimer } ) =>
{
	/** When each cooldown group last started, on the clock of now() @type {Record<string, number>} */
	const lastUsed = {};

	// The groups whose last press is still waiting for its answer, and when it started. page-bridge.js gives up on an answer
	// after ANSWER_MS (STEAM_ANSWER_MS for Steam's own functions, STORE_ANSWER_MS for a store tab), so one that is never
	// reported finished stops counting a little after the longest of those.
	/** @type {Record<string, number>} */
	const waitingSince = {};
	const STALE_MS = 2 * Math.max( PageBridge.STEAM_ANSWER_MS, PageBridge.STORE_ANSWER_MS );

	// Which shortcuts are active, worked out once per settings change instead of on every key press. The settings
	// store hands out a new object for each change, so the object itself tells when to work them out again.
	let judged = { settings: null, verdicts: {} };

	/** @param {Settings} settings */
	const VerdictsFor = ( settings ) =>
	{
		if( judged.settings !== settings )
		{
			judged = { settings, verdicts: JudgeSettings( settings.shortcuts ) };
		}

		return judged.verdicts;
	};

	// When findTarget last found something on SteamDB, so DecidePress can tell a popup being redrawn from no popup at all
	let popupSeenAt = -Infinity;

	const Find = () =>
	{
		const target = findTarget();

		if( target && site === 'steamdb' )
		{
			popupSeenAt = now();
		}

		return target;
	};

	/**
	 * Decides one press. at is the time it was decided, to give back to Started and Wait.
	 * @param {{action?: string, skip?: string}} gate @param {Settings} settings
	 * @returns {{at: number, plan: PressPlan|null}}
	 */
	const Decide = ( gate, settings ) =>
	{
		const at = now();

		// popupSeenAt is read here, before this press searches the page
		const busy = new Set( Object.keys( waitingSince ).filter( ( group ) => at - waitingSince[ group ] < STALE_MS ) );

		return { at, plan: DecidePress( gate, { site, steamOn: settings.steamStorePages, background: settings.storeInBackground, findTarget: Find, now: at, popupSeenAt, lastUsed, cooldowns: CooldownsOf( settings ), busy } ) };
	};

	/** The plan is being carried out: its cooldown starts. answered: an answer comes later (PageBridge.Perform says) */
	const Started = ( plan, at, answered = false ) =>
	{
		if( plan.cooldown )
		{
			lastUsed[ plan.cooldown ] = at;

			// Something that gets an answer later keeps the group shut until then
			if( answered )
			{
				waitingSince[ plan.cooldown ] = at;
			}
		}
	};

	/** The press started at t has its answer (or was given up on): its group can be used again once its cooldown is over */
	const Finished = ( plan, at ) =>
	{
		if( plan.cooldown && waitingSince[ plan.cooldown ] === at )
		{
			delete waitingSince[ plan.cooldown ];
		}
	};

	/**
	 * Waits for the popup a plan with a wait is expecting. Each time the page changes (watch calls back), the press is
	 * decided again; once the answer is anything but "still nothing under the mouse", it's carried out. If the wait runs
	 * out, the waiting plan is carried out as it was. Either way it happens once, and watching stops.
	 * The settings are looked at again each time. If they can't be read any more, or the shortcut has been turned off in
	 * the meantime, the press is dropped, and dropped() is called so it can leave a record (the key was already kept from
	 * the page, so nothing else would show it happened). gateFor gives the key's answer for the current settings.
	 * @param {( settings: Settings ) => {action?: string, skip?: string}} gateFor @param {() => Settings|null} settings @param {PressPlan} waiting
	 * @param {{carry: ( plan: PressPlan, at: number ) => void, dropped?: () => void}} how
	 */
	const Wait = ( gateFor, settings, waiting, { carry, dropped } ) =>
	{
		let over = false;
		let stop = () => {};
		let timer;

		// Settings gone (a read failed) or the shortcut turned off: the press is no longer yours to carry out
		const Drop = () =>
		{
			if( !over )
			{
				over = true;
				stop();
				clearTimer( timer );
				dropped?.();
			}
		};

		const Finish = ( plan, at ) =>
		{
			if( over )
			{
				return;
			}

			over = true;
			stop();
			clearTimer( timer );
			carry( plan, at );
		};

		stop = watch( () =>
		{
			const current = settings();
			const latest = current && gateFor( current );

			if( !latest?.action )
			{
				Drop();
				return;
			}

			const { at, plan } = Decide( latest, current );
			const decided = DecidePress.AfterWait( waiting, plan );

			if( decided )
			{
				Finish( decided, at );
			}
		} );

		timer = setTimer( () => settings() ? Finish( waiting, now() ) : Drop(), waiting.wait );
	};

	/**
	 * One key press, from the key to carrying it out. Nothing happens while the settings aren't loaded yet. A press
	 * that counts is carried out at once, or, when SteamDB's popup is being redrawn, held back from the page and
	 * waited for (see Wait).
	 * @param {{code: string, ctrlKey: boolean, altKey: boolean, shiftKey: boolean, metaKey: boolean, repeat?: boolean, isComposing?: boolean}} key
	 *        a KeyboardEvent works
	 * @param {{focus: {tag: string, type?: string, editable?: boolean}, settings: () => Settings|null, hold: () => void,
	 *   edges: PressEdges}} press
	 *        hold keeps the key from the page. edges are the page's parts for PageBridge.Perform (see PerformEdges there,
	 *        without hold and started); this joins them to the session, so the cooldown starts and the group is freed when
	 *        the answer comes, and holds the key when the press is carried out at once, but not after a wait, which
	 *        already held it. A press dropped during a wait leaves a "dropped" record.
	 */
	const Press = ( key, { focus, settings, hold, edges } ) =>
	{
		/** Carries out a plan decided at `at`, with the page's own parts and this session's start and finish */
		const Carry = ( plan, at, holdKey ) => PageBridge.Perform( plan, {
			...edges,
			hold: holdKey,
			warn: () => edges.warn( plan ),
			start: () => edges.start( plan ),
			started: ( answered ) => Started( plan, at, answered ),
			follow: ( press, element ) => ( { ...edges.follow( press, element ), finished: () => Finished( plan, at ) } ),
		} );

		const current = settings();

		if( !current )
		{
			return;
		}

		// The key's answer for some settings: now, and again during a wait, when they may have changed
		const GateFor = ( latest ) => KeyGate( key, { focus, shortcuts: latest.shortcuts, verdicts: VerdictsFor( latest ) } );
		const { plan, at } = Decide( GateFor( current ), current );

		if( !plan )
		{
			return;
		}

		if( plan.wait )
		{
			hold();
			Wait( GateFor, settings, plan, {
				carry: ( carried, when ) => Carry( carried, when ),
				dropped: () => edges.start( plan ).record( 'dropped' ),
			} );
			return;
		}

		Carry( plan, at, hold );
	};

	return { Press, Decide, Started, Finished, Wait };
};
