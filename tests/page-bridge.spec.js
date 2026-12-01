// @ts-check
'use strict';

// PageBridge from page-bridge.js: what each answer from Steam's page, or the lack of one, means for a press.
// It doesn't touch the page, so it runs here in Node. steam-front.spec.js and steam-store.spec.js check that
// content.js and steam-page-click.js carry it out.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const vm = require( 'node:vm' );
const { test, expect } = require( '@playwright/test' );
const { BUILT } = require( './helpers' );

test.skip( ( { browserName } ) => browserName !== 'chromium', 'No browser needed, runs once' );

const sandbox = {};
vm.createContext( sandbox );
vm.runInContext( fs.readFileSync( path.join( BUILT, 'page-bridge.js' ), 'utf8' ), sandbox );

const { PageBridge } = sandbox;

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
