// @ts-check
'use strict';

// PageBridge from page-bridge.js: what each answer from Steam's page, or the lack of one, means for a press.
// It doesn't touch the page, so it runs here in Node. steam-front.spec.js and steam-store.spec.js check that
// content.js and steam-page-click.js carry it out.

const { test, expect } = require( '@playwright/test' );
const { LoadScripts } = require( './helpers' );

test.skip( ( { browserName } ) => browserName !== 'chromium', 'No browser needed, runs once' );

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

test( 'a button answers while it\'s being sent: recorded and flashed straight away, and nothing more to wait for', () =>
{
	expect( Run( { sent: true, answer: 'done' } ) ).toEqual( [ { phase: 'answered', record: 'done', flash: true, stop: true } ] );
	expect( Run( { sent: true, answer: 'unavailable' } ) ).toEqual( [ { phase: 'answered', record: 'page-unavailable', flash: false, stop: true } ] );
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
		expect( follow.Phase() ).toBe( 'answered' );
		expect( Pending() ).toBe( 0 );
	} );
} );

test( 'each way of doing something in Steam\'s page has its own event, and a combination the page doesn\'t have has none', () =>
{
	expect( PageBridge.EventFor( 'page-click', 'wishlist' ) ).toBe( 'hotkeys-steamdb:click' );
	expect( PageBridge.EventFor( 'capsule', 'ignore' ) ).toBe( 'hotkeys-steamdb:capsule-ignore' );
	expect( PageBridge.EventFor( 'capsule', 'ignoreElsewhere' ) ).toBeUndefined();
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
