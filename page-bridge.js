'use strict';

// Needs: nothing from the other files
//
// How content.js and steam-page-click.js talk, and the rules for waiting on an answer: from steam-page-click.js,
// which runs in Steam's page (Step), and from background.js, which opens store tabs (StoreStep). Both go the same
// way: record, flash once the answer is known, give up after ANSWER_MS, and let a late answer still correct the
// record. Follow carries those rules out for one press, with the timers and the flashing handed in by content.js.
// SendEvent and OpenStore are the two ways a press goes out, and carry out Step and StoreStep with Follow. The page's
// own edges (listening for answers, dispatching the event, messaging background.js, opening a tab) are handed in too.
// Loaded after hover-target.js and before key-press.js, which picks what to do (WayOf), and content.js,
// which hands in the page's edges. It doesn't touch the page, so the tests run it in Node.
//
// steam-page-click.js can't load this file (it runs in the page's own context), so it spells the same names out
// itself. tests/steam-store.spec.js sends every event to the real page script and checks each gets an answer, and
// tests/package-scripts.node.spec.js checks the shape of an answer's name.
//
// Only PageBridge is shared. Everything else stays inside, because in Firefox all content scripts share one
// global space.

/**
 * How one press sent to Steam's page goes, one step at a time:
 *  - sending: the event is being sent. Buttons and list rows answer before it's done.
 *  - waiting: sent, no answer yet (a capsule's menu takes a moment)
 *  - timed-out: no answer in time. Recorded as no-answer, but a late answer still corrects the record.
 *  - answered: nothing more happens
 * @typedef {'sending'|'waiting'|'timed-out'|'answered'} BridgePhase
 * @typedef {{sent: true, answer?: 'done'|'unavailable'} | {answer: 'done'|'unavailable'} | {deadline: true}} BridgeEvent
 *   sent: the event has been sent, with the answer if it came while sending. deadline: ANSWER_MS have passed.
 * @typedef {{phase: BridgePhase, record?: string, settle?: string, why?: string, flash?: boolean, stop?: true, stopAfter?: number}} BridgeStep
 *   record: the result to record now (only once sent). settle: the result to correct the record to.
 *   why: when the page couldn't do it, which part was missing (PAGE_WHYS), for the key log. flash: flash now, true for
 *   done (blue) and false for nothing done (amber). No flash for a late correction, so the game doesn't flash twice. stop: stop listening for answers now. stopAfter: listen this many ms more,
 *   for a late answer to correct the record, then stop.
 *
 * The store opener goes the same way, with background.js's answer to "open this store page":
 * @typedef {{threw: true} | {sent: true} | {answer: {success?: boolean}} | {lost: true} | {deadline: true}} StoreEvent
 *   threw: sending threw straight away, which happens in a tab left open while the extension updated: the page
 *   opens it directly instead. lost: the answer won't come (the message port closed).
 */
var PageBridge = ( () =>
{
	// Long enough for a capsule's menu to show its option, which takes up to half a second. After that, nobody's
	// listening.
	const ANSWER_MS = 1000;

	// How long W and R wait for Steam's own wishlist and ignore functions (store lists and boxes). They answer when Steam's
	// server does, which is usually quick but has no limit: Steam gives them no timeout, so one that never calls back
	// is amber and "no answer" after this. A late "yes" still corrects the record.
	const STEAM_ANSWER_MS = 5000;

	// How long Q waits for background.js to open the tab. Right after a browser restart or an update it can take
	// seconds to start, and a tab that opens after Q gave up would open twice when Q is pressed again.
	const STORE_ANSWER_MS = 5000;

	// steam-page-click.js gives up this much sooner, so its "unavailable" always arrives before content.js stops
	// waiting. content.js tells it with each event, since it can't load this file.
	const PAGE_WAIT_MS = ANSWER_MS - 200;

	// The one list of how an action is done, by the `how` hover-target.js puts on each action it finds (the finders
	// write those names themselves, since hover-target.js loads first).
	//  - run: what content.js does about it: open a store tab, click the element right here (SteamDB), or send an event
	//    to steam-page-click.js, which does it from Steam's page
	//  - events: for send, the event that does each action this way, or '*' when one event does any action. The action
	//    is in the event's name because extra event data from the extension needs special handling in Firefox. An
	//    action that's missing has no event (a capsule's menu has no "Played elsewhere", say).
	//  - answerMs: for send, how long content.js waits for the answer (ANSWER_MS unless it says more)
	const HOW = {
		'open': { run: 'open' },
		'click': { run: 'click' },
		'page-click': { run: 'send', events: { '*': 'hotkeys-steamdb:click' } },
		'toggle': { run: 'send', events: { wishlist: 'hotkeys-steamdb:toggle-wishlist', ignore: 'hotkeys-steamdb:toggle-ignore' }, answerMs: STEAM_ANSWER_MS },
		'capsule': { run: 'send', events: { wishlist: 'hotkeys-steamdb:capsule-wishlist', ignore: 'hotkeys-steamdb:capsule-ignore' } },
	};

	/**
	 * What to do for this action done this way: open, click, or send. For send, the event that does it in Steam's
	 * page, or undefined when steam-page-click.js has none. A way nobody knows is a send with no event.
	 * @param {string} how from the hover target @param {string} action
	 * @returns {{run: 'open'|'click'|'send', event?: string, answerMs?: number}}
	 */
	const WayOf = ( how, action ) =>
	{
		const way = HOW[ how ];

		if( way && way.run !== 'send' )
		{
			return { run: way.run };
		}

		return { run: 'send', event: way?.events[ action ] ?? way?.events[ '*' ], answerMs: way?.answerMs ?? ANSWER_MS };
	};

	// Every result a step can record or settle
	const RESULTS = {
		done: 'done',
		waiting: 'waiting',
		pageUnavailable: 'page-unavailable',
		noAnswer: 'no-answer',
		extensionSaidNo: 'extension-said-no',
		openedDirectly: 'opened-directly',
		steamFailed: 'steam-failed',
	};

	/**
	 * What each answer from the page means for the record: the result, and for a page that couldn't do it, which part
	 * was missing. 'unavailable' says nothing more: it's what steam-page-click.js before 1.11.20 answers, and an old copy
	 * can stay in a Firefox tab until it's reloaded.
	 */
	const PAGE_ANSWERS = {
		'done': { result: RESULTS.done },
		'unavailable': { result: RESULTS.pageUnavailable },
		'failed': { result: RESULTS.steamFailed },
		'no-menu-button': { result: RESULTS.pageUnavailable, why: 'no-menu-button' },
		'no-option': { result: RESULTS.pageUnavailable, why: 'no-option' },
		'script-error': { result: RESULTS.pageUnavailable, why: 'script-error' },
	};

	/**
	 * The page's answer to one press, named after it, so an answer can only settle the press it's for.
	 * The press's id and how long the page may take go to the page as these attributes on the element.
	 * @param {string} answer one of ANSWERS @param {string} id
	 */
	const AnswerEvent = ( answer, id ) => `hotkeys-steamdb:${answer}:${id}`;
	const ATTRIBUTES = { press: 'hotkeysPress', wait: 'hotkeysWait' };

	// Each press gets its own id: the key log finds its record by it, and the page's answer is named after it.
	// The random part stops a store page guessing it ahead of time and answering first, and stops clashes. It can
	// still read it for the moment the event is sent (it travels on the page's own element), so it's no secret
	// from a page that is watching.
	let pressCount = 0;
	const RandomPart = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString( 36 ).slice( 2 ) + Math.random().toString( 36 ).slice( 2 );
	const NewPressId = () => `${Date.now().toString( 36 )}-${++pressCount}-${RandomPart()}`;

	// How long a late answer still corrects the record, after giving up on it
	const LATE_MS = 10 * ANSWER_MS;

	/**
	 * The next step for one press, given what just happened. Both kinds of press go the same way, so there's one
	 * machine, and only what an answer means differs: Meaning( answer ) gives the result to record and whether it
	 * counts as done (a blue flash). A lost answer, or none in time, opens nothing more for a store tab, since it may be
	 * open already, and blue always means it happened.
	 * @param {( answer: any ) => {result: string, ok: boolean, why?: string}} Meaning
	 * @returns {( phase: BridgePhase, event: BridgeEvent | StoreEvent ) => BridgeStep}
	 */
	const Machine = ( Meaning ) => ( phase, event ) =>
	{
		// Sending threw straight away (Store only): the page opens it itself
		if( phase === 'sending' && 'threw' in event )
		{
			return { phase: 'answered', record: RESULTS.openedDirectly, flash: true, stop: true };
		}

		if( phase === 'sending' && 'sent' in event )
		{
			if( !event.answer )
			{
				return { phase: 'waiting', record: RESULTS.waiting };
			}

			const { result, ok, why } = Meaning( event.answer );
			return { phase: 'answered', record: result, ...( why && { why } ), flash: ok, stop: true };
		}

		if( phase === 'waiting' && 'answer' in event )
		{
			const { result, ok, why } = Meaning( event.answer );
			return { phase: 'answered', settle: result, ...( why && { why } ), flash: ok, stop: true };
		}

		if( phase === 'waiting' && 'lost' in event )
		{
			return { phase: 'answered', settle: RESULTS.noAnswer, flash: false, stop: true };
		}

		if( phase === 'waiting' && 'deadline' in event )
		{
			return { phase: 'timed-out', settle: RESULTS.noAnswer, flash: false, stopAfter: LATE_MS };
		}

		// It worked (or didn't) after all: the record says so, without another flash
		if( phase === 'timed-out' && 'answer' in event )
		{
			const { result, why } = Meaning( event.answer );
			return { phase: 'answered', settle: result, ...( why && { why } ), stop: true };
		}

		if( phase === 'timed-out' && 'lost' in event )
		{
			return { phase: 'answered', stop: true };
		}

		return { phase };
	};

	/** Steam's page answered done, or said it couldn't ('unavailable') */
	const Step = Machine( ( answer ) => ( { ...PAGE_ANSWERS[ answer ], ok: answer === 'done' } ) );

	/** background.js answered: it opened the tab, or said no */
	const StoreStep = Machine( ( answer ) => ( { result: answer.success ? RESULTS.done : RESULTS.extensionSaidNo, ok: !!answer.success } ) );

	/**
	 * Follows one press while it waits for an answer, step by step, as stepOf (Step or StoreStep) decides: flashes
	 * and settles the record when it says so, gives up after waitMs (ANSWER_MS, or STORE_ANSWER_MS for a store tab), and
	 * stops listening when it says to.
	 * An answer can come at any time: buttons and list rows answer before the event has even finished sending,
	 * so an answer while sending is kept and goes along with { sent }.
	 * The timers and what flashing and settling do are handed in, so the tests can run it with a pretend clock.
	 *  - Apply( event ): the next thing that happened. Returns the step, whose record is what to record now.
	 *  - OnStop( cleanUp ): called once it stops listening.
	 * @param {( phase: BridgePhase, event: object ) => BridgeStep} stepOf
	 * @param {{flash: ( ok: boolean ) => void, settle: ( result: string, why?: string ) => void, setTimer: ( run: () => void, ms: number ) => number, clearTimer: ( timer: number ) => void, finished?: () => void}} effects
	 * finished is called once, when the press has its answer or has given up waiting
	 * @param {number} [waitMs] how long to wait for the answer before giving up
	 */
	const Follow = ( stepOf, { flash, settle, setTimer, clearTimer, finished }, waitMs = ANSWER_MS ) =>
	{
		let phase = 'sending';
		let timer = 0;
		let stopped = false;
		let told = false;
		let early;
		const onStop = [];

		const Stop = () =>
		{
			stopped = true;
			clearTimer( timer );
			onStop.forEach( ( cleanUp ) => cleanUp() );
		};

		/** @returns {BridgeStep} */
		const Apply = ( event ) =>
		{
			if( stopped )
			{
				return { phase };
			}

			// The first answer that came while sending; any later ones change nothing, like after an answer
			if( phase === 'sending' && 'answer' in event && !( 'sent' in event ) )
			{
				early ??= event.answer;
				return { phase };
			}

			const step = stepOf( phase, 'sent' in event && early !== undefined ? { ...event, answer: early } : event );
			const wasWaiting = phase === 'waiting';
			phase = step.phase;

			if( 'flash' in step )
			{
				flash( step.flash );
			}

			if( step.settle )
			{
				settle( step.settle, step.why );
			}

			// The press has its answer, or gave up waiting (a late answer after that only corrects the record): once only
			if( !told && ( phase === 'answered' || phase === 'timed-out' ) )
			{
				told = true;
				finished?.();
			}

			if( step.stop )
			{
				Stop();
			}
			else if( step.stopAfter )
			{
				clearTimer( timer );
				timer = setTimer( Stop, step.stopAfter );
			}
			else if( phase === 'waiting' && !wasWaiting )
			{
				timer = setTimer( () => Apply( { deadline: true } ), waitMs );
			}

			return step;
		};

		return { Apply, OnStop: ( cleanUp ) => onStop.push( cleanUp ) };
	};

	/**
	 * What Follow needs, and the page's own edges for sending an action to Steam's page (SendEvent) or opening a
	 * store tab (OpenStore). content.js hands in the real ones, the tests pretend ones.
	 * @typedef {{flash: ( ok: boolean ) => void, settle: ( result: string, why?: string ) => void, setTimer: ( run: () => void, ms: number ) => number, clearTimer: ( timer: number ) => void, finished?: () => void}} FollowEdges
	 * @typedef {FollowEdges & {listen: ( type: string, handler: () => void ) => () => void, dispatch: ( name: string, attributes: Record<string, string> ) => void}} SendEdges
	 * @typedef {FollowEdges & {send: () => Promise<{success?: boolean}|undefined>|undefined, openDirect: () => void}} StoreEdges
	 */

	/**
	 * Sends an action to steam-page-click.js, which does it from the page's own context and answers. Step decides what
	 * each answer, or the lack of one, means.
	 *
	 * The press's id and how long the page may take go along as attributes on the element (ATTRIBUTES), which both
	 * sides can read in every browser (extra event data from an extension needs special handling in Firefox). dispatch
	 * puts them on for the length of the event: the page reads them straight away. Its answer names the press
	 * (AnswerEvent), and listen( type, handler ) gives back a way to stop listening. Buttons and list rows answer
	 * before dispatch has finished.
	 * @param {string} name the event, from WayOf @param {{id: string}} press @param {SendEdges} edges
	 * @param {number} [answerMs] how long to wait for the answer (WayOf says)
	 * @returns {BridgeStep} what to record as far as it's known now: record is done, steam-failed, page-unavailable
	 *   (with why) or waiting
	 */
	const SendEvent = ( name, press, edges, answerMs = ANSWER_MS ) =>
	{
		const waiting = Follow( Step, edges, answerMs );

		for( const answer of Object.keys( PAGE_ANSWERS ) )
		{
			waiting.OnStop( edges.listen( AnswerEvent( answer, press.id ), () => waiting.Apply( { answer } ) ) );
		}

		edges.dispatch( name, { [ ATTRIBUTES.press ]: press.id, [ ATTRIBUTES.wait ]: String( PAGE_WAIT_MS ) } );
		return waiting.Apply( { sent: true } );
	};

	/**
	 * Opens a Steam store page in a new tab, through background.js, which can put it next to this tab and in the
	 * background. StoreStep decides what each outcome means: blue once a tab opened, amber when background.js says no
	 * or doesn't answer within STORE_ANSWER_MS (then nothing more is opened, since the tab may already be there).
	 *
	 * Sending can throw when the extension can't be reached. Then openDirect opens it. A page can only open tabs in
	 * front, so "background tab" can't apply there. (A copy left in a tab from before an update doesn't get this far:
	 * content.js stands it aside, and the new copy background.js added takes the key.)
	 * @param {StoreEdges} edges
	 * @returns {string} the result for the record, as far as it's known now
	 */
	const OpenStore = ( edges ) =>
	{
		const waiting = Follow( StoreStep, edges, STORE_ANSWER_MS );
		let answer;

		try
		{
			answer = edges.send();
		}
		catch
		{
			edges.openDirect();
			return waiting.Apply( { threw: true } ).record;
		}

		const sent = waiting.Apply( { sent: true } );
		Promise.resolve( answer ).then( ( response ) => waiting.Apply( { answer: response ?? {} } ), () => waiting.Apply( { lost: true } ) );
		return sent.record;
	};

	// The ways a plan from DecidePress can run, as its run object says: { open }, { click } or { send }, and whether
	// an answer comes later. A new kind has to say, so the session can't forget to keep its group busy, or free it.
	const RUN_KINDS = { open: { answered: true }, click: { answered: false }, send: { answered: true } };

	/**
	 * What Perform needs from the page. content.js hands in the real ones, the tests pretend ones.
	 *  - hold: keeps the key from the page (left out when there's no key event to hold, like a press that waited)
	 *  - started( answered ): the cooldown starts; answered says an answer will come later (follow's finished is called then).
	 *    flash( element, ok ) and warn(): what the plan asks to show and say.
	 *  - start(): begins the press's record, giving back { id, record, settle }, each taking the result and, for a page that
	 *    couldn't do it, why
	 *  - follow( press, element ) and page( element ): the edges for OpenStore and SendEvent
	 *  - sendStore( url, background ), openDirect( url ) and click( element ): asking background.js, opening a tab, a SteamDB click
	 * @typedef {{hold?: () => void, started: ( answered: boolean ) => void, flash: ( element: HTMLElement, ok: boolean ) => void, warn: () => void,
	 *   start: () => {id: string, record: ( result: string, why?: string ) => void, settle: ( result: string, why?: string ) => void},
	 *   follow: ( press: object, element: HTMLElement ) => FollowEdges, page: ( element: HTMLElement ) => {listen: SendEdges['listen'], dispatch: SendEdges['dispatch']},
	 *   sendStore: ( url: string, background: boolean ) => Promise<{success?: boolean}>|undefined, openDirect: ( url: string ) => void, click: ( element: HTMLElement ) => void}} PerformEdges
	 */

	/**
	 * Carries out a plan from DecidePress, in the order that matters: keep the key from the page, start the cooldown,
	 * flash and warn as the plan says, begin the record, then run it and record how it went as far as that's known.
	 * An unknown way to run is refused before anything is done, so a new kind of press can't be sent as an event
	 * with no name.
	 * @param {{prevent?: boolean, flash?: {element: HTMLElement, ok: boolean}, warn?: boolean, result: string|null, run?: object}} plan
	 * @param {PerformEdges} edges
	 */
	const Perform = ( plan, edges ) =>
	{
		const { run } = plan;

		const kind = run && Object.keys( RUN_KINDS ).find( ( name ) => name in run );

		if( run && !kind )
		{
			throw new Error( `page-bridge.js doesn't know how to run ${Object.keys( run ).join( ', ' ) || 'nothing'}` );
		}

		if( plan.prevent )
		{
			edges.hold?.();
		}

		// Whether an answer will come later, and call finished: only then does the session keep the group busy
		edges.started( !!kind && RUN_KINDS[ kind ].answered );

		if( plan.flash )
		{
			edges.flash( plan.flash.element, plan.flash.ok );
		}

		if( plan.warn )
		{
			edges.warn();
		}

		const press = edges.start();

		if( !run )
		{
			press.record( plan.result );
		}
		else if( 'open' in run )
		{
			press.record( OpenStore( { ...edges.follow( press, run.flash ), send: () => edges.sendStore( run.open, run.background ), openDirect: () => edges.openDirect( run.open ) } ) );
		}
		else if( 'click' in run )
		{
			// A SteamDB click is done as soon as it's clicked, so its result is the plan's own
			edges.click( run.click );
			press.record( plan.result );
		}
		else
		{
			const sent = SendEvent( run.send, press, { ...edges.follow( press, run.flash ), ...edges.page( run.element ) }, run.answerMs );
			press.record( sent.record, sent.why );
		}
	};

	return {
		ANSWER_MS,
		STEAM_ANSWER_MS,
		STORE_ANSWER_MS,
		PAGE_WAIT_MS,
		EVENTS: [ ...new Set( Object.values( HOW ).flatMap( ( { events } ) => Object.values( events ?? {} ) ) ) ],
		HOWS: Object.keys( HOW ),
		ANSWERS: Object.keys( PAGE_ANSWERS ),
		ATTRIBUTES,
		WayOf,
		AnswerEvent,
		NewPressId,
		Step,
		StoreStep,
		Follow,
		SendEvent,
		OpenStore,
		Perform,
		RESULTS: Object.values( RESULTS ),
	};
} )();
