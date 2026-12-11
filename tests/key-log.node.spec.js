// @ts-check
'use strict';

// KeyLog from store.js: the last few key presses for bug reports, and the rules for what counts as one record. Through
// Start and read, on the pretend extension storage, in Node.

const { test, expect } = require( '@playwright/test' );
const { NodePage, Read } = require( './helpers' );
const { InstallFakeExtensionApi } = require( './fake-extension-api' );

/** The scripts behind the pretend extension storage, fresh for each test, with a page-like evaluate (helpers.js) */
let page;
test.beforeEach( () =>
{
	page = NodePage( [ 'shared.js', 'store.js' ], { before: [ [ InstallFakeExtensionApi, {} ] ] } );
} );

test.describe( 'KeyLog records', () =>
{
	/**
	 * Records each press in turn, [ action, result, site ], and gives back what's stored as "action result",
	 * plus how many times storage was written
	 */
	const Recorded = ( presses ) => page.evaluate( async( presses ) =>
	{
		for( const [ action, result, site = 'steam' ] of presses )
		{
			await KeyLog.Start( { id: String( Math.random() ), action, site } ).record( result );
		}

		return { list: ( await KeyLog.read() ).map( ( r ) => `${r.action} ${r.result}${r.site === 'steamdb' ? ' (steamdb)' : ''}` ), writes: window.__writes };
	}, presses );

	// A private window shouldn't leave anything behind, and Chrome shares the extension's storage with your normal windows
	test( 'presses in a private window are not kept, and write nothing', async() =>
	{
		const incognito = NodePage( [ 'shared.js', 'store.js' ], { before: [ [ InstallFakeExtensionApi, { incognito: true } ] ] } );

		const after = await incognito.evaluate( async() =>
		{
			const press = KeyLog.Start( { id: 'press-1', action: 'store', site: 'steamdb' } );
			await press.record( 'waiting' );
			await press.settle( 'done' );
			return { list: await KeyLog.read(), writes: window.__writes };
		} );

		expect( after ).toEqual( { list: [], writes: 0 } );
	} );

	test( 'a record has when, which site, which action and the result', async() =>
	{
		const [ record ] = await page.evaluate( async() =>
		{
			await KeyLog.Start( { id: 'press-1', action: 'store', site: 'steamdb' } ).record( 'done' );
			return KeyLog.read();
		} );

		expect( record ).toMatchObject( { site: 'steamdb', action: 'store', result: 'done' } );
		expect( record.id, 'the id it was started with' ).toBe( 'press-1' );
		expect( new Date( record.time ).toISOString() ).toBe( record.time );
	} );

	test( 'a run of typing is one record, so typing a search can\'t push a failed press out', async() =>
	{
		const { list } = await Recorded( [
			[ 'wishlist', 'no-target' ],
			...[ 'store', 'wishlist', 'follow', 'ignore', 'store', 'wishlist', 'follow', 'ignore', 'store', 'wishlist', 'follow', 'ignore' ].map( ( action ) => [ action, 'typing' ] ),
		] );

		// The run's first record, saying when it started
		expect( list ).toEqual( [ 'wishlist no-target', 'store typing' ] );
	} );

	test( 'a run of steam-off presses is one record too, and continuing a run writes nothing', async() =>
	{
		const { list, writes } = await Recorded( [ [ 'wishlist', 'steam-off' ], [ 'ignore', 'steam-off' ] ] );
		expect( list ).toEqual( [ 'wishlist steam-off' ] );

		const more = await Recorded( [ [ 'store', 'steam-off' ] ] );
		expect( more.writes ).toBe( writes );
	} );

	test( 'typing on another site, or after another press, starts a new record', async() =>
	{
		const { list } = await Recorded( [
			[ 'store', 'typing' ],
			[ 'store', 'typing', 'steamdb' ],
			[ 'wishlist', 'done' ],
			[ 'store', 'typing' ],
		] );

		expect( list ).toEqual( [ 'store typing', 'store typing (steamdb)', 'wishlist done', 'store typing' ] );
	} );

	test( 'only the last 10 are kept', async() =>
	{
		const { list } = await Recorded( Array.from( { length: 14 }, ( _, i ) => [ i % 2 ? 'store' : 'wishlist', 'done' ] ) );

		expect( list ).toHaveLength( 10 );
	} );

	// The page and the README name the number, so it can't drift from what's really kept
	test( 'every place that says how many presses are kept says the number that really is', async() =>
	{
		const { list } = await Recorded( Array.from( { length: 40 }, () => [ 'store', 'done' ] ) );
		const said = [ Read( 'options.html' ), Read( 'README.md' ) ].flatMap( ( text ) => [ ...text.matchAll( /last (\d+) shortcut presses/g ) ].map( ( found ) => Number( found[ 1 ] ) ) );

		expect( said.length, 'the page and the README both say it' ).toBeGreaterThanOrEqual( 2 );
		expect( said.every( ( number ) => number === list.length ) ).toBe( true );
	} );

	test( 'a press that fails later is settled in its own record, and a record that\'s gone stays gone', async() =>
	{
		const result = await page.evaluate( async() =>
		{
			const first = KeyLog.Start( { id: String( Math.random() ), action: 'store', site: 'steam' } );
			const second = KeyLog.Start( { id: String( Math.random() ), action: 'wishlist', site: 'steam' } );
			await first.record( 'done' );
			await second.record( 'done' );
			await second.settle( 'page-unavailable' );
			const settled = ( await KeyLog.read() ).map( ( r ) => `${r.action} ${r.result}` );

			// Pushed out of the list by ten more, then settled: nothing to settle, nothing written
			for( let i = 0; i < 10; i++ )
			{
				await KeyLog.Start( { id: String( Math.random() ), action: 'follow', site: 'steam' } ).record( i % 2 ? 'done' : 'no-target' );
			}

			const writes = window.__writes;
			await first.settle( 'no-answer' );
			return { settled, nothingWritten: window.__writes === writes, gone: ( await KeyLog.read() ).every( ( r ) => r.action === 'follow' ) };
		} );

		expect( result.settled ).toEqual( [ 'store done', 'wishlist page-unavailable' ] );
		expect( result.nothingWritten ).toBe( true );
		expect( result.gone ).toBe( true );
	} );

	// W, E and R on a SteamDB popup without the SteamDB extension are three different questions; R five times is one
	test( 'a run of not-here presses is one record per key', async() =>
	{
		const { list } = await Recorded( [
			...[ 1, 2, 3, 4, 5 ].map( () => [ 'ignore', 'not-here', 'steamdb' ] ),
			[ 'wishlist', 'not-here', 'steamdb' ], [ 'follow', 'not-here', 'steamdb' ], [ 'ignore', 'not-here', 'steamdb' ],
		] );

		expect( list ).toEqual( [ 'ignore not-here (steamdb)', 'wishlist not-here (steamdb)', 'follow not-here (steamdb)', 'ignore not-here (steamdb)' ] );
	} );

	test( 'Clear removes them all', async() =>
	{
		const after = await page.evaluate( async() =>
		{
			await KeyLog.Start( { id: String( Math.random() ), action: 'store', site: 'steam' } ).record( 'done' );
			await KeyLog.clear();
			return KeyLog.read();
		} );

		expect( after ).toEqual( [] );
	} );
} );
