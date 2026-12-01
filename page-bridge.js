'use strict';

// The rules for waiting on an answer: from steam-page-click.js, which runs in Steam's page, and from background.js,
// which opens store tabs. Loaded after key-press.js and before content.js, which keeps the timers and does the
// sending, the flashing and the recording. It doesn't touch the page, so the tests run it in Node.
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
 * @typedef {{phase: BridgePhase, record?: string, settle?: string, flash?: boolean}} BridgeStep
 *   record: the result to record now (only once sent). settle: the result to correct the record to.
 *   flash: flash now, true for done (blue) and false for nothing done (amber). No flash for a late correction,
 *   so the game doesn't flash twice.
 */
var PageBridge = ( () =>
{
	// Long enough for a capsule's menu to show its option, which takes up to half a second. After that, nobody's
	// listening: an old tab after an update, say.
	const ANSWER_MS = 1000;

	// steam-page-click.js gives up this much sooner, so its "unavailable" always arrives before content.js stops
	// waiting. content.js tells it with each event, since it can't load this file.
	const PAGE_WAIT_MS = ANSWER_MS - 200;

	/** What each answer from the page means for the record */
	const RESULTS = { done: 'done', unavailable: 'page-unavailable' };

	/**
	 * The next step for one press, given what just happened
	 * @param {BridgePhase} phase @param {BridgeEvent} event @returns {BridgeStep}
	 */
	const Step = ( phase, event ) =>
	{
		if( phase === 'sending' && 'sent' in event )
		{
			return event.answer
				? { phase: 'answered', record: RESULTS[ event.answer ], flash: event.answer === 'done' }
				: { phase: 'waiting', record: 'waiting' };
		}

		if( phase === 'waiting' && 'answer' in event )
		{
			return { phase: 'answered', settle: RESULTS[ event.answer ], flash: event.answer === 'done' };
		}

		if( phase === 'waiting' && 'deadline' in event )
		{
			return { phase: 'timed-out', settle: 'no-answer', flash: false };
		}

		// It worked (or didn't) after all: the record says so, without another flash
		if( phase === 'timed-out' && 'answer' in event )
		{
			return { phase: 'answered', settle: RESULTS[ event.answer ] };
		}

		return { phase };
	};

	/**
	 * What background.js's answer to "open this store page" means for the record: null when it opened it.
	 * No answer at all (failed) means the tab may have opened anyway, so nothing else is opened.
	 * @param {{success?: boolean}|undefined} response @param {boolean} failed
	 * @returns {string|null}
	 */
	const StoreResult = ( response, failed ) => failed ? 'no-answer' : response?.success ? null : 'extension-said-no';

	return { ANSWER_MS, PAGE_WAIT_MS, Step, StoreResult };
} )();
