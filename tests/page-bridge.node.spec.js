// @ts-check
'use strict';

// PageBridge from page-bridge.js: what each answer from Steam's page, or the lack of one, means for a press.
// It doesn't touch the page, so it runs here in Node. steam-front.spec.js and steam-store.spec.js check that
// content.js and steam-page-click.js carry it out.

const { test, expect } = require( '@playwright/test' );
const { LoadScripts } = require( './helpers' );

const { PageBridge } = LoadScripts( [ 'page-bridge.js' ] );

/** Runs the events from the start and collects every step */
const Run = ( ...events ) =>
{
	let phase = 'sending';

	return events.map( ( event ) =>
	{
		const step = PageBridge.Step( phase, event );
		phase = step.phase;
		return { ...step };
	} );
};

test( 'two presses never get the same id, and the random part differs', () =>
{
	const first = PageBridge.NewPressId();
	const second = PageBridge.NewPressId();

	expect( first ).not.toBe( second );
	expect( first.length, 'a random part, not only the time and a counter' ).toBeGreaterThan( 20 );
	expect( first.split( '-' ).slice( 2 ).join( '-' ), 'the random part' ).not.toBe( second.split( '-' ).slice( 2 ).join( '-' ) );
} );

test( 'a button answers while it\'s being sent: recorded and flashed straight away, and nothing more to wait for', () =>
{
	expect( Run( { sent: true, answer: 'done' } ) ).toEqual( [ { phase: 'answered', record: 'done', flash: true, stop: true } ] );
	expect( Run( { sent: true, answer: 'unavailable' } ) ).toEqual( [ { phase: 'answered', record: 'page-unavailable', flash: false, stop: true } ] );
} );

// Steam's own functions can say the request failed, and the page can say which part of its work was missing
test( 'Steam saying no is its own result, and the page saying what was missing goes along as why', () =>
{
	expect( Run( { sent: true, answer: 'failed' } ) ).toEqual( [ { phase: 'answered', record: 'steam-failed', flash: false, stop: true } ] );
	expect( Run( { sent: true, answer: 'no-menu-button' } ) ).toEqual( [ { phase: 'answered', record: 'page-unavailable', why: 'no-menu-button', flash: false, stop: true } ] );
	expect( Run( { sent: true }, { answer: 'no-option' } ).at( -1 ) ).toEqual( { phase: 'answered', settle: 'page-unavailable', why: 'no-option', flash: false, stop: true } );
	expect( Run( { sent: true, answer: 'script-error' } )[ 0 ] ).toMatchObject( { record: 'page-unavailable', why: 'script-error' } );
} );

// Steam's server can take a while, and a late "no" still corrects the record, like a late "yes"
test( 'a late answer from Steam that it failed corrects the record to steam-failed, without a flash', () =>
{
	expect( Run( { sent: true }, { deadline: true }, { answer: 'failed' } ).at( -1 ) ).toEqual( { phase: 'answered', settle: 'steam-failed', stop: true } );
} );

test( 'a capsule\'s menu answers later: waiting first, then settled and flashed', () =>
{
	expect( Run( { sent: true }, { answer: 'done' } ) ).toEqual( [
		{ phase: 'waiting', record: 'waiting' },
		{ phase: 'answered', settle: 'done', flash: true, stop: true },
	] );
} );

test( 'no answer in time: amber and no-answer, and late answers are still listened for a while', () =>
{
	expect( Run( { sent: true }, { deadline: true } ) ).toEqual( [
		{ phase: 'waiting', record: 'waiting' },
		{ phase: 'timed-out', settle: 'no-answer', flash: false, stopAfter: 10 * PageBridge.ANSWER_MS },
	] );
} );

// The bug this fixes: on a busy page the menu took longer than content.js waited, and a press that worked said it didn't
test( 'a late answer after giving up corrects the record, without a second flash', () =>
{
	expect( Run( { sent: true }, { deadline: true }, { answer: 'done' } ).at( -1 ) ).toEqual( { phase: 'answered', settle: 'done', stop: true } );
} );

test( 'once answered, nothing else changes anything', () =>
{
	expect( Run( { sent: true }, { answer: 'done' }, { answer: 'unavailable' }, { deadline: true } ).slice( 2 ) ).toEqual( [ { phase: 'answered' }, { phase: 'answered' } ] );
} );

test( 'the page gives up before content.js does, so its answer always comes in time', () =>
{
	expect( PageBridge.PAGE_WAIT_MS ).toBeLessThan( PageBridge.ANSWER_MS );

	// A capsule's menu can take up to half a second to show its option, so the page's 0.8 s leaves room
	expect( PageBridge.PAGE_WAIT_MS ).toBeGreaterThanOrEqual( 500 );
} );

test.describe( 'the store opener', () =>
{
	const RunStore = ( ...events ) =>
	{
		let phase = 'sending';

		return events.map( ( event ) =>
		{
			const step = PageBridge.StoreStep( phase, event );
			phase = step.phase;
			return { ...step };
		} );
	};

	test( 'Q waits for background.js and flashes once: blue when a tab opened, amber when it said no', () =>
	{
		expect( RunStore( { sent: true }, { answer: { success: true } } ) ).toEqual( [
			{ phase: 'waiting', record: 'waiting' },
			{ phase: 'answered', settle: 'done', flash: true, stop: true },
		] );
		expect( RunStore( { sent: true }, { answer: { success: false } } ).at( -1 ) ).toEqual( { phase: 'answered', settle: 'extension-said-no', flash: false, stop: true } );
	} );

	test( 'a lost answer, or none in time, is no-answer, and a late one still corrects the record', () =>
	{
		expect( RunStore( { sent: true }, { lost: true } ).at( -1 ) ).toEqual( { phase: 'answered', settle: 'no-answer', flash: false, stop: true } );
		expect( RunStore( { sent: true }, { deadline: true }, { answer: { success: true } } ).slice( 1 ) ).toEqual( [
			{ phase: 'timed-out', settle: 'no-answer', flash: false, stopAfter: 10 * PageBridge.ANSWER_MS },
			{ phase: 'answered', settle: 'done', stop: true },
		] );
	} );

	// Given up already, and now the answer is lost too: the record stays no-answer, and listening stops
	test( 'an answer lost after giving up changes nothing but stops listening', () =>
	{
		expect( RunStore( { sent: true }, { deadline: true }, { lost: true } ).at( -1 ) ).toEqual( { phase: 'answered', stop: true } );
		expect( Run( { sent: true }, { deadline: true }, { lost: true } ).at( -1 ) ).toEqual( { phase: 'answered', stop: true } );
	} );

	test( 'in a tab left open while the extension updated, the page opens it directly, and that counts as done', () =>
	{
		expect( RunStore( { threw: true } ) ).toEqual( [ { phase: 'answered', record: 'opened-directly', flash: true, stop: true } ] );
	} );
} );

test.describe( 'following one press', () =>
{
	/** Follow with a pretend clock, collecting what it flashes and settles */
	const Followed = ( stepOf ) =>
	{
		const seen = [];
		let now = 0;
		let timers = [];

		const follow = PageBridge.Follow( stepOf, {
			flash: ( ok ) => seen.push( ok ? 'blue' : 'amber' ),
			settle: ( result ) => seen.push( result ),
			setTimer: ( run, ms ) => timers.push( { run, at: now + ms, id: timers.length + 1 } ) && timers.length,
			clearTimer: ( id ) => timers = timers.filter( ( timer ) => timer.id !== id ),
		} );

		const RunFor = ( ms ) =>
		{
			now += ms;
			const due = timers.filter( ( timer ) => timer.at <= now );
			timers = timers.filter( ( timer ) => timer.at > now );
			due.forEach( ( timer ) => timer.run() );
		};

		return { follow, seen, RunFor, Pending: () => timers.length };
	};

	test( 'no answer within ANSWER_MS: amber and no-answer, then a late answer still settles it, without a flash', () =>
	{
		const { follow, seen, RunFor } = Followed( PageBridge.Step );
		const stopped = [];
		follow.OnStop( () => stopped.push( true ) );

		expect( follow.Apply( { sent: true } ).record ).toBe( 'waiting' );
		RunFor( PageBridge.ANSWER_MS - 1 );
		expect( seen ).toEqual( [] );

		RunFor( 1 );
		expect( seen ).toEqual( [ 'amber', 'no-answer' ] );

		follow.Apply( { answer: 'done' } );
		expect( seen ).toEqual( [ 'amber', 'no-answer', 'done' ] );
		expect( stopped ).toEqual( [ true ] );
	} );

	test( 'after giving up it listens for a while longer, then stops', () =>
	{
		const { follow, seen, RunFor, Pending } = Followed( PageBridge.Step );
		const stopped = [];
		follow.OnStop( () => stopped.push( true ) );

		follow.Apply( { sent: true } );
		RunFor( PageBridge.ANSWER_MS );
		RunFor( 10 * PageBridge.ANSWER_MS - 1 );
		expect( stopped ).toEqual( [] );

		RunFor( 1 );
		expect( stopped ).toEqual( [ true ] );
		expect( Pending() ).toBe( 0 );

		// Too late now: nothing changes
		follow.Apply( { answer: 'done' } );
		expect( seen ).toEqual( [ 'amber', 'no-answer' ] );
	} );

	test( 'an answer in time flashes blue, settles, and leaves no timer behind', () =>
	{
		const { follow, seen, Pending } = Followed( PageBridge.StoreStep );

		follow.Apply( { sent: true } );
		follow.Apply( { answer: { success: true } } );

		expect( seen ).toEqual( [ 'blue', 'done' ] );
		expect( Pending() ).toBe( 0 );
	} );
} );

test( 'each way of doing something says what to do, and in Steam\'s page has its own event, and a combination the page doesn\'t have has none', () =>
{
	expect( PageBridge.WayOf( 'open', 'store' ) ).toEqual( { run: 'open' } );
	expect( PageBridge.WayOf( 'click', 'follow' ) ).toEqual( { run: 'click' } );
	expect( PageBridge.WayOf( 'page-click', 'wishlist' ) ).toEqual( { run: 'send', event: 'hotkeys-steamdb:click', answerMs: PageBridge.ANSWER_MS } );
	expect( PageBridge.WayOf( 'capsule', 'ignore' ) ).toEqual( { run: 'send', event: 'hotkeys-steamdb:capsule-ignore', answerMs: PageBridge.ANSWER_MS } );
	expect( PageBridge.WayOf( 'capsule', 'ignoreElsewhere' ) ).toMatchObject( { run: 'send', event: undefined } );

	// Steam's own functions answer when Steam's server does, so they get longer than a button or a menu
	expect( PageBridge.WayOf( 'toggle', 'wishlist' ) ).toEqual( { run: 'send', event: 'hotkeys-steamdb:toggle-wishlist', answerMs: PageBridge.STEAM_ANSWER_MS } );
	expect( PageBridge.STEAM_ANSWER_MS ).toBe( 5000 );

	// A way nobody knows is a send with nothing to send, so key-press.js flashes amber instead of sending it
	expect( PageBridge.WayOf( 'made-up', 'wishlist' ) ).toMatchObject( { run: 'send', event: undefined } );
	expect( PageBridge.EVENTS ).toHaveLength( 5 );
} );

// Buttons and list rows answer while the event is still being sent, before content.js knows it was sent
test( 'an answer that comes while sending is kept and counts once sent, and only the first one', () =>
{
	const seen = [];
	const follow = PageBridge.Follow( PageBridge.Step, {
		flash: ( ok ) => seen.push( ok ? 'blue' : 'amber' ),
		settle: ( result ) => seen.push( result ),
		setTimer: () => 0,
		clearTimer: () => {},
	} );

	expect( follow.Apply( { answer: 'done' } ) ).toEqual( { phase: 'sending' } );
	follow.Apply( { answer: 'unavailable' } );
	expect( seen ).toEqual( [] );

	expect( follow.Apply( { sent: true } ) ).toEqual( { phase: 'answered', record: 'done', flash: true, stop: true } );
	expect( seen ).toEqual( [ 'blue' ] );
} );

// key-press.js keeps a Steam group shut until this says the press is over, so it must say so once, for either ending
test( 'a press says it is finished once, when it is answered or gives up, and a late answer does not say it again', () =>
{
	const Make = () =>
	{
		const seen = [];
		const follow = PageBridge.Follow( PageBridge.Step, {
			flash: () => {},
			settle: () => {},
			finished: () => seen.push( 'finished' ),
			setTimer: () => 0,
			clearTimer: () => {},
		} );
		return { follow, seen };
	};

	const answered = Make();
	answered.follow.Apply( { sent: true } );
	expect( answered.seen ).toEqual( [] );
	answered.follow.Apply( { answer: 'done' } );
	answered.follow.Apply( { answer: 'done' } );
	expect( answered.seen ).toEqual( [ 'finished' ] );

	const gaveUp = Make();
	gaveUp.follow.Apply( { sent: true } );
	gaveUp.follow.Apply( { deadline: true } );
	gaveUp.follow.Apply( { answer: 'done' } );
	expect( gaveUp.seen ).toEqual( [ 'finished' ] );
} );
// Steam's page and background.js are two kinds of answer to one kind of press, so they keep time the same way
test( 'a page press and a store press give up, and take a late answer, on the same terms', () =>
{
	const { Step, StoreStep } = PageBridge;
	const kinds = [
		{ step: Step, answered: { answer: 'done' } },
		{ step: StoreStep, answered: { answer: { success: true } } },
	];

	for( const { step, answered } of kinds )
	{
		expect( step( 'sending', { sent: true } ) ).toEqual( { phase: 'waiting', record: 'waiting' } );
		expect( step( 'waiting', { deadline: true } ) ).toMatchObject( { phase: 'timed-out', settle: 'no-answer', flash: false } );
		expect( step( 'waiting', answered ) ).toMatchObject( { phase: 'answered', settle: 'done', flash: true, stop: true } );

		// Late: it corrects the record, and doesn't flash a second time
		const late = step( 'timed-out', answered );
		expect( late ).toEqual( { phase: 'answered', settle: 'done', stop: true } );
		expect( step( 'answered', answered ) ).toEqual( { phase: 'answered' } );
	}
} );

// SendEvent and OpenStore with pretend edges: what content.js does is hand in the page's own listeners, event and
// messaging, so the whole send runs here without a page
test.describe( 'sending with the page\'s edges handed in', () =>
{
	/** Pretend edges that note what happened. Timers never run, they're only counted. */
	const Edges = () =>
	{
		const seen = [];
		const listeners = new Map();
		let timers = 0;

		return {
			seen,
			listeners,
			Timers: () => timers,
			flash: ( ok ) => seen.push( ok ? 'blue' : 'amber' ),
			settle: ( result ) => seen.push( result ),
			setTimer: () => ++timers,
			clearTimer: () => {},
			listen: ( type, handler ) =>
			{
				listeners.set( type, handler );
				seen.push( `listen ${type}` );
				return () => seen.push( `stop ${type}` );
			},
		};
	};

	test( 'SendEvent listens for both answers named after the press, then sends the event with the press and wait attributes', () =>
	{
		const edges = Edges();
		let sent;
		const { record } = PageBridge.SendEvent( 'hotkeys-steamdb:click', { id: 'p1' }, { ...edges, dispatch: ( name, attributes ) => { sent = { name, attributes }; } } );

		expect( [ ...edges.listeners.keys() ] ).toEqual( PageBridge.ANSWERS.map( ( answer ) => `hotkeys-steamdb:${answer}:p1` ) );
		expect( PageBridge.ANSWERS ).toEqual( [ 'done', 'unavailable', 'failed', 'no-menu-button', 'no-option', 'script-error' ] );
		expect( sent ).toEqual( { name: 'hotkeys-steamdb:click', attributes: { hotkeysPress: 'p1', hotkeysWait: String( PageBridge.PAGE_WAIT_MS ) } } );
		expect( record ).toBe( 'waiting' );
		expect( edges.Timers() ).toBe( 1 );
	} );

	test( 'SendEvent: a button answers while the event is still being sent, so it is recorded and flashed at once and the listeners go', () =>
	{
		const edges = Edges();
		const { record } = PageBridge.SendEvent( 'hotkeys-steamdb:click', { id: 'p2' }, { ...edges, dispatch: () => edges.listeners.get( 'hotkeys-steamdb:done:p2' )() } );

		expect( record ).toBe( 'done' );
		expect( edges.seen ).toContain( 'blue' );
		expect( edges.seen ).toContain( 'stop hotkeys-steamdb:done:p2' );
		expect( edges.seen ).toContain( 'stop hotkeys-steamdb:unavailable:p2' );
		expect( edges.Timers() ).toBe( 0 );
	} );

	test( 'SendEvent: a menu answers later, which settles the record and flashes once', () =>
	{
		const edges = Edges();
		const { record } = PageBridge.SendEvent( 'hotkeys-steamdb:capsule-ignore', { id: 'p3' }, { ...edges, dispatch: () => {} } );
		expect( record ).toBe( 'waiting' );

		edges.listeners.get( 'hotkeys-steamdb:unavailable:p3' )();
		expect( edges.seen.filter( ( line ) => !line.startsWith( 'listen' ) && !line.startsWith( 'stop' ) ) ).toEqual( [ 'amber', 'page-unavailable' ] );
	} );

	// The scripts run in their own realm, so their promises need a few turns to settle: wait for a whole one
	const Flush = () => new Promise( ( done ) => setTimeout( done, 0 ) );

	const Store = ( edges, send ) => PageBridge.OpenStore( { ...edges, send, openDirect: () => edges.seen.push( 'opened directly' ) } );

	test( 'OpenStore: a tab was opened, so it flashes blue and settles done', async() =>
	{
		const edges = Edges();
		const record = Store( edges, () => Promise.resolve( { success: true } ) );

		expect( record ).toBe( 'waiting' );
		await Flush();
		expect( edges.seen ).toEqual( [ 'blue', 'done' ] );
	} );

	test( 'OpenStore: background.js saying no, or its answer being lost, flashes amber and opens nothing more', async() =>
	{
		const no = Edges();
		Store( no, () => Promise.resolve( { success: false } ) );
		await Flush();
		expect( no.seen ).toEqual( [ 'amber', 'extension-said-no' ] );

		const lost = Edges();
		Store( lost, () => Promise.reject( new Error( 'port closed' ) ) );
		await Flush();
		expect( lost.seen ).toEqual( [ 'amber', 'no-answer' ] );
	} );

	// An answer with nothing in it isn't a yes
	test( 'OpenStore: background.js answering with nothing counts as it saying no', async() =>
	{
		const edges = Edges();
		Store( edges, () => Promise.resolve( undefined ) );
		await Flush();
		expect( edges.seen ).toEqual( [ 'amber', 'extension-said-no' ] );
	} );

	// After a browser restart or an update, the background script can take seconds to start. Q gives it 5 seconds, so a
	// tab that opens late isn't shown as failed, and pressed again, opened twice. Steam's page answers in under one.
	test( 'Q waits 5 seconds for background.js before giving up, and Steam\'s page gets 1 second', () =>
	{
		const Waits = () =>
		{
			const waits = [];
			return { ...Edges(), waits, setTimer: ( run, ms ) => waits.push( ms ), dispatch: () => {} };
		};

		const store = Waits();
		Store( store, () => new Promise( () => {} ) );
		expect( store.waits ).toEqual( [ 5000 ] );

		const page = Waits();
		PageBridge.SendEvent( 'hotkeys-steamdb:click', { id: 'p4' }, page );
		expect( page.waits ).toEqual( [ 1000 ] );

		// Steam's own wishlist and ignore functions answer when Steam's server does
		const steam = Waits();
		PageBridge.SendEvent( 'hotkeys-steamdb:toggle-wishlist', { id: 'p5' }, steam, PageBridge.STEAM_ANSWER_MS );
		expect( steam.waits ).toEqual( [ 5000 ] );
	} );

	test( 'OpenStore: when sending throws (the extension was updated under this tab) the page opens it directly', () =>
	{
		const edges = Edges();
		const record = Store( edges, () => { throw new Error( 'Extension context invalidated.' ); } );

		expect( record ).toBe( 'opened-directly' );
		expect( edges.seen ).toEqual( [ 'opened directly', 'blue' ] );
	} );
} );

// Perform with pretend edges: the order of a press, which is only otherwise tested in a real browser
test.describe( 'carrying out a press', () =>
{
	/** Pretend edges that write what they were asked, in order, into `seen` */
	const Edges = ( { hold = true, sendStore = () => Promise.resolve( { success: true } ) } = {} ) =>
	{
		const seen = [];
		const records = [];

		return {
			seen,
			records,
			edges: {
				...( hold && { hold: () => seen.push( 'hold' ) } ),
				started: () => seen.push( 'started' ),
				flash: ( element, ok ) => seen.push( `flash ${element} ${ok ? 'blue' : 'amber'}` ),
				warn: () => seen.push( 'warn' ),
				start: () => { seen.push( 'start' ); return { id: 'p1', record: ( result ) => records.push( result ), settle: ( result ) => records.push( `settled ${result}` ) }; },
				follow: ( press, element ) => ( { flash: ( ok ) => seen.push( `follow flash ${element} ${ok}` ), settle: press.settle, setTimer: () => 1, clearTimer: () => {} } ),
				page: ( element ) => ( { listen: () => () => {}, dispatch: ( name ) => seen.push( `dispatch ${name} on ${element}` ) } ),
				sendStore: ( url, background ) => { seen.push( `send ${url}${background === false ? ' in front' : ''}` ); return sendStore( url ); },
				openDirect: ( url ) => seen.push( `open ${url}` ),
				click: ( element ) => seen.push( `click ${element}` ),
			},
		};
	};

	test( 'a SteamDB click holds the key, starts the cooldown, flashes, begins the record, clicks, and records the plan\'s own result', () =>
	{
		const { seen, records, edges } = Edges();

		PageBridge.Perform( { prevent: true, flash: { element: 'wishlist', ok: true }, result: 'done', run: { click: 'button' } }, edges );

		expect( seen ).toEqual( [ 'hold', 'started', 'flash wishlist blue', 'start', 'click button' ] );
		expect( records ).toEqual( [ 'done' ] );
	} );

	test( 'the answer\'s why goes into the record with the result', () =>
	{
		const { records, edges } = Edges();
		const listeners = {};
		edges.page = () => ( { listen: ( type, handler ) => { listeners[ type ] = handler; return () => {}; }, dispatch: () => listeners[ 'hotkeys-steamdb:no-menu-button:p1' ]() } );
		const whys = [];
		const start = edges.start;
		edges.start = () => { const press = start(); return { ...press, record: ( result, why ) => { whys.push( why ); press.record( result ); } }; };

		PageBridge.Perform( { prevent: true, result: null, run: { send: 'hotkeys-steamdb:toggle-wishlist', element: 'row', flash: 'row', answerMs: 5000 } }, edges );

		expect( records ).toEqual( [ 'page-unavailable' ] );
		expect( whys ).toEqual( [ 'no-menu-button' ] );
	} );

	test( 'a press sent to Steam\'s page doesn\'t flash first: the page\'s answer does, and the record says waiting until then', () =>
	{
		const { seen, records, edges } = Edges();

		PageBridge.Perform( { prevent: true, result: null, run: { send: 'hotkeys-steamdb:capsule-ignore', element: 'capsule', flash: 'game' } }, edges );

		expect( seen ).toEqual( [ 'hold', 'started', 'start', 'dispatch hotkeys-steamdb:capsule-ignore on capsule' ] );
		expect( records ).toEqual( [ 'waiting' ] );
	} );

	test( 'opening a store page asks the extension for it, and records waiting until it answers', async() =>
	{
		const { seen, records, edges } = Edges();

		PageBridge.Perform( { prevent: true, result: null, run: { open: 'https://store.steampowered.com/app/730/', flash: 'game' } }, edges );

		expect( seen ).toEqual( [ 'hold', 'started', 'start', 'send https://store.steampowered.com/app/730/' ] );
		expect( records ).toEqual( [ 'waiting' ] );

		await new Promise( ( done ) => setTimeout( done, 0 ) );
		expect( seen.slice( 4 ) ).toEqual( [ 'follow flash game true' ] );
		expect( records ).toEqual( [ 'waiting', 'settled done' ] );
	} );

	test( 'the plan says whether the tab opens in the background, and that goes to the extension as it is', () =>
	{
		const { seen, edges } = Edges();

		PageBridge.Perform( { prevent: true, result: null, run: { open: 'https://store.steampowered.com/app/730/', background: false, flash: 'game' } }, edges );

		expect( seen ).toContain( 'send https://store.steampowered.com/app/730/ in front' );
	} );

	test( 'with the extension gone, the page opens the link itself', () =>
	{
		const { seen, records, edges } = Edges( { sendStore: () => { throw new Error( 'Extension context invalidated.' ); } } );

		PageBridge.Perform( { prevent: true, result: null, run: { open: 'https://store.steampowered.com/app/730/', flash: 'game' } }, edges );

		expect( seen ).toContain( 'open https://store.steampowered.com/app/730/' );
		expect( records ).toEqual( [ 'opened-directly' ] );
	} );

	test( 'a press that does nothing still flashes amber, warns when asked, and records the plan\'s result without running anything', () =>
	{
		const { seen, records, edges } = Edges();

		PageBridge.Perform( { prevent: true, flash: { element: 'game', ok: false }, warn: true, result: 'no-listener' }, edges );

		expect( seen ).toEqual( [ 'hold', 'started', 'flash game amber', 'warn', 'start' ] );
		expect( records ).toEqual( [ 'no-listener' ] );
	} );

	test( 'a key that is left to the page, or has no key event to hold, isn\'t held', () =>
	{
		const left = Edges();
		PageBridge.Perform( { prevent: false, result: 'not-here' }, left.edges );
		expect( left.seen ).toEqual( [ 'started', 'start' ] );

		// A press that waited for SteamDB's popup was held when it began, so there's no event to hold now
		const waited = Edges( { hold: false } );
		PageBridge.Perform( { prevent: true, result: 'done', run: { click: 'button' } }, waited.edges );
		expect( waited.seen ).toEqual( [ 'started', 'start', 'click button' ] );
	} );

	test( 'a way to run it doesn\'t know is refused before anything is done', () =>
	{
		const { seen, edges } = Edges();

		expect( () => PageBridge.Perform( { prevent: true, result: null, run: { teleport: 'x' } }, edges ) ).toThrow( /doesn't know how to run teleport/ );
		expect( seen ).toEqual( [] );
	} );
} );