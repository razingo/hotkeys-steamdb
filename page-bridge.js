'use strict';

// Needs: nothing from the other files
//
// The rules for waiting on an answer: from steam-page-click.js, which runs in Steam's page (Step), and from
// background.js, which opens store tabs (StoreStep). Both go the same way: record, flash once the answer is known,
// give up after ANSWER_MS, and let a late answer still correct the record. Loaded after key-press.js and before
// content.js, which keeps the timers and does the sending, the flashing and the recording. It doesn't touch the
// page, so the tests run it in Node.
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
 * @typedef {{phase: BridgePhase, record?: string, settle?: string, flash?: boolean, stop?: true, stopAfter?: number}} BridgeStep
 *   record: the result to record now (only once sent). settle: the result to correct the record to.
 *   flash: flash now, true for done (blue) and false for nothing done (amber). No flash for a late correction,
 *   so the game doesn't flash twice. stop: stop listening for answers now. stopAfter: listen this many ms more,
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
	// listening: an old tab after an update, say.
	const ANSWER_MS = 1000;

	// steam-page-click.js gives up this much sooner, so its "unavailable" always arrives before content.js stops
	// waiting. content.js tells it with each event, since it can't load this file.
	const PAGE_WAIT_MS = ANSWER_MS - 200;

	// Every result a step can record or settle
	const RESULTS = {
		done: 'done',
		waiting: 'waiting',
		pageUnavailable: 'page-unavailable',
		noAnswer: 'no-answer',
		extensionSaidNo: 'extension-said-no',
		openedDirectly: 'opened-directly',
	};

	/** What each answer from the page means for the record */
	const PAGE_ANSWERS = { done: RESULTS.done, unavailable: RESULTS.pageUnavailable };

	// How long a late answer still corrects the record, after giving up on it
	const LATE_MS = 10 * ANSWER_MS;

	/**
	 * The next step for one press, given what just happened
	 * @param {BridgePhase} phase @param {BridgeEvent} event @returns {BridgeStep}
	 */
	const Step = ( phase, event ) =>
	{
		if( phase === 'sending' && 'sent' in event )
		{
			return event.answer
				? { phase: 'answered', record: PAGE_ANSWERS[ event.answer ], flash: event.answer === 'done', stop: true }
				: { phase: 'waiting', record: RESULTS.waiting };
		}

		if( phase === 'waiting' && 'answer' in event )
		{
			return { phase: 'answered', settle: PAGE_ANSWERS[ event.answer ], flash: event.answer === 'done', stop: true };
		}

		if( phase === 'waiting' && 'deadline' in event )
		{
			return { phase: 'timed-out', settle: RESULTS.noAnswer, flash: false, stopAfter: LATE_MS };
		}

		// It worked (or didn't) after all: the record says so, without another flash
		if( phase === 'timed-out' && 'answer' in event )
		{
			return { phase: 'answered', settle: PAGE_ANSWERS[ event.answer ], stop: true };
		}

		return { phase };
	};

	/** What background.js's answer means: it opened the tab, or it said no */
	const StoreAnswer = ( answer ) => answer.success ? RESULTS.done : RESULTS.extensionSaidNo;

	/**
	 * The next step for one Store press. Q flashes once, when background.js answers, like the other shortcuts, so
	 * blue always means a tab opened. A lost answer, or none in time, opens nothing more: the tab may be open already.
	 * @param {BridgePhase} phase @param {StoreEvent} event @returns {BridgeStep}
	 */
	const StoreStep = ( phase, event ) =>
	{
		if( phase === 'sending' && 'threw' in event )
		{
			return { phase: 'answered', record: RESULTS.openedDirectly, flash: true, stop: true };
		}

		if( phase === 'sending' && 'sent' in event )
		{
			return { phase: 'waiting', record: RESULTS.waiting };
		}

		if( phase === 'waiting' && 'answer' in event )
		{
			return { phase: 'answered', settle: StoreAnswer( event.answer ), flash: !!event.answer.success, stop: true };
		}

		if( phase === 'waiting' && ( 'lost' in event || 'deadline' in event ) )
		{
			return 'lost' in event
				? { phase: 'answered', settle: RESULTS.noAnswer, flash: false, stop: true }
				: { phase: 'timed-out', settle: RESULTS.noAnswer, flash: false, stopAfter: LATE_MS };
		}

		if( phase === 'timed-out' && 'answer' in event )
		{
			return { phase: 'answered', settle: StoreAnswer( event.answer ), stop: true };
		}

		if( phase === 'timed-out' && 'lost' in event )
		{
			return { phase: 'answered', stop: true };
		}

		return { phase };
	};

	return { ANSWER_MS, PAGE_WAIT_MS, Step, StoreStep, RESULTS: Object.values( RESULTS ) };
} )();
