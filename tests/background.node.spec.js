// @ts-check
'use strict';

// background.js in Node, with the pretend extension API: what it does when the extension is installed or updated.
// tests/extension.spec.js checks the same in a real Chrome, which can say what the browser really lets it do.

const { test, expect } = require( '@playwright/test' );
const { OpenBackground, Install } = require( './helpers' );

const LISTENING = [ 'shared.js', 'rulebook.js', 'store.js', 'hover-target.js', 'page-bridge.js', 'key-press.js', 'content.js' ];

const OPEN_TABS = [
	{ id: 1, url: 'https://steamdb.info/charts/' },
	{ id: 2, url: 'https://store.steampowered.com/app/730/' },
	{ id: 3, url: 'https://example.com/' },
	{ id: 4, url: 'https://store.steampowered.com/login/?redir=cart' },
];

// What goes into the open tabs above: the listening scripts on both sites, and the one that clicks inside Steam's own
// page only where it may run (not the sign-in page)
const ADDED = [
	{ target: { tabId: 1 }, files: LISTENING, world: 'ISOLATED' },
	{ target: { tabId: 2 }, files: LISTENING, world: 'ISOLATED' },
	{ target: { tabId: 4 }, files: LISTENING, world: 'ISOLATED' },
	{ target: { tabId: 2 }, files: [ 'steam-page-click.js' ], world: 'MAIN' },
];

const Injected = ( page ) => page.evaluate( () => window.__injected );
const CreatedTabs = ( page ) => page.evaluate( () => window.__createdTabs );

// Chrome only adds content scripts to pages loaded after installing, so the first Q in the tab you came from did nothing
test( 'installing in Chrome adds the scripts to steamdb.info and Steam store tabs that were already open', async() =>
{
	const page = OpenBackground( { openTabs: OPEN_TABS } );

	await Install( page, 'install' );

	expect( await Injected( page ) ).toEqual( ADDED );
} );

// After an update the old copy in an open tab is cut off from the extension: Q opens in front, settings changes don't
// reach it and nothing is kept for the bug report. The new copy takes over from it (content.js, steam-page-click.js).
test( 'updating in Chrome adds the new scripts to open tabs too', async() =>
{
	const page = OpenBackground( { openTabs: OPEN_TABS } );

	await Install( page, 'update' );

	expect( await Injected( page ) ).toEqual( ADDED );
} );

// 1.11.18 and older can't stand aside for a newer copy, so adding one next to them would make every key count twice.
// Those tabs keep the old copy until they're reloaded, as before.
test( 'updating from 1.11.18 or older leaves open tabs alone', async() =>
{
	for( const previous of [ '1.11.18', '1.10.3', '1.9' ] )
	{
		const page = OpenBackground( { openTabs: OPEN_TABS } );
		await Install( page, 'update', previous );
		expect( await Injected( page ), `from ${previous}` ).toEqual( [] );
	}

	for( const previous of [ '1.11.19', '1.11.20', '1.12.0', '2.0.0' ] )
	{
		const page = OpenBackground( { openTabs: OPEN_TABS } );
		await Install( page, 'update', previous );
		expect( await Injected( page ), `from ${previous}` ).toEqual( ADDED );
	}
} );

test( 'in Firefox, which adds them to open tabs by itself, installing and updating add nothing', async() =>
{
	const page = OpenBackground( { storage: { firefox: true }, openTabs: OPEN_TABS } );

	await Install( page, 'install' );
	await Install( page, 'update' );

	expect( await Injected( page ) ).toEqual( [] );
} );

test( 'installing opens the settings page with a welcome, and an update opens nothing', async() =>
{
	const page = OpenBackground();

	await Install( page, 'update' );
	expect( await CreatedTabs( page ) ).toEqual( [] );

	await Install( page, 'install' );
	expect( await CreatedTabs( page ) ).toEqual( [ { url: 'https://extension.test/options.html?welcome' } ] );
} );
