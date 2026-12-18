// @ts-check
'use strict';

const { test, expect } = require( '@playwright/test' );
const path = require( 'node:path' );
const { BUILT, OpenWithContentScript, SettingsWith, KeyResults, FLASH, PAST_COOLDOWN_MS, ANSWER_MS, SCRIPT_GLOBALS, Clicks, KeysSeenByPage } = require( './helpers' );
const { SteamStorePage } = require( './pages/steam-game' );

const URL = 'https://store.steampowered.com/app/730/CounterStrike_2/';

// Wishlist, Follow and Ignore share a cooldown, so each press skips past it first
const PressEach = async( page, keys ) =>
{
	for( const [ index, key ] of keys.entries() )
	{
		if( index > 0 )
		{
			await page.clock.runFor( PAST_COOLDOWN_MS );
		}

		await page.keyboard.press( key );
	}
};

test( 'W, E and R press Steam\'s Wishlist, Follow and Ignore buttons', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	await PressEach( page, [ 'KeyW', 'KeyE', 'KeyR' ] );

	expect( await Clicks( page ) ).toEqual( { wishlist: 1, unwishlist: 0, follow: 1, unfollow: 0, ignore: 1, unignore: 0, ignoreElsewhere: 0 } );
	expect( await KeysSeenByPage( page ) ).toEqual( [] );
} );

test( 'the page answers each press, and the button flashes blue once it has', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	await page.keyboard.press( 'KeyW' );

	await expect( page.locator( '#add_to_wishlist_area a' ) ).toHaveCSS( 'outline-color', FLASH.done );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist done' ] );
} );

// steam-page-click.js and page-bridge.js can't share a file (one runs in the page's own context), so this is what
// keeps their lists of events, answers and attributes the same: every event PageBridge can send gets an answer
test( 'steam-page-click.js answers every event page-bridge.js can send, named after the press, and ignores what is not an element', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	const { EVENTS, ATTRIBUTES } = SCRIPT_GLOBALS.PageBridge;
	const AnswerEvent = ( answer, id ) => SCRIPT_GLOBALS.PageBridge.AnswerEvent( answer, id );

	// Nothing here can really be done (no Steam functions, no menus), so every answer is "unavailable", which is still an
	// answer. The ones that wait for a menu are given 50 ms. The button's own event is the one that does something.
	// Each waits for its first answer, then a moment longer to be sure no second one follows.
	const answers = await page.evaluate( async( { events, attributes, names } ) =>
	{
		const results = {};

		for( const event of events )
		{
			const id = `press-${event.replace( /\W/g, '' )}`;
			const element = document.createElement( 'div' );
			element.dataset.dsAppid = '123';
			document.body.append( element );
			const heard = [];
			let firstAnswer;
			const answered = new Promise( ( resolve ) => { firstAnswer = resolve; } );

			for( const answer of names )
			{
				document.addEventListener( `hotkeys-steamdb:${answer}:${id}`, () =>
				{
					heard.push( answer );
					firstAnswer();
				} );
			}

			element.dataset[ attributes.press ] = id;
			element.dataset[ attributes.wait ] = '50';
			element.dispatchEvent( new CustomEvent( event, { bubbles: true } ) );

			// The first answer ends the wait. Two seconds is only how long to give up if none ever comes.
			await Promise.race( [ answered, new Promise( ( resolve ) => setTimeout( resolve, 2000 ) ) ] );

			// A second answer would be the failure, and there's nothing to wait for: give one a moment to show up
			await new Promise( ( resolve ) => setTimeout( resolve, 60 ) );
			results[ event ] = heard;
		}

		// An event on something that isn't an element is nobody's press: no answer, no error
		const heard = [];
		document.addEventListener( 'hotkeys-steamdb:done:undefined', () => heard.push( 'done' ) );
		document.dispatchEvent( new CustomEvent( events[ 0 ] ) );
		results.nonElement = heard;
		return results;
	}, { events: EVENTS, attributes: ATTRIBUTES, names: SCRIPT_GLOBALS.PageBridge.ANSWERS } );

	for( const event of EVENTS )
	{
		expect( answers[ event ], `${event} gets one answer` ).toHaveLength( 1 );
		expect( SCRIPT_GLOBALS.PageBridge.ANSWERS ).toContain( answers[ event ][ 0 ] );
	}

	expect( answers.nonElement ).toEqual( [] );
	expect( AnswerEvent( 'done', 'x' ) ).toBe( 'hotkeys-steamdb:done:x' );
} );

// Steam changing something can make a handler throw. The press still gets its answer straight away.
test( 'a handler that throws still answers "script-error" at once', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	const { ATTRIBUTES } = SCRIPT_GLOBALS.PageBridge;

	const heard = await page.evaluate( async( attributes ) =>
	{
		const element = document.createElement( 'button' );
		element.click = () => { throw new Error( 'Steam changed' ); };
		document.body.append( element );
		const answers = [];

		for( const answer of [ 'done', 'unavailable', 'script-error' ] )
		{
			document.addEventListener( `hotkeys-steamdb:${answer}:press-throws`, () => answers.push( answer ) );
		}

		element.dataset[ attributes.press ] = 'press-throws';
		element.dataset[ attributes.wait ] = '50';
		element.dispatchEvent( new CustomEvent( 'hotkeys-steamdb:click', { bubbles: true } ) );
		await new Promise( ( resolve ) => setTimeout( resolve, 30 ) );
		return answers;
	}, ATTRIBUTES );

	expect( heard ).toEqual( [ 'script-error' ] );
} );

// Only content.js's own events carry a press id. Anything else on the page firing one of these names is ignored.
test( 'an event without a press id does nothing and gets no answer', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );

	const result = await page.evaluate( async() =>
	{
		let clicked = 0;
		const element = document.createElement( 'button' );
		element.addEventListener( 'click', () => clicked++ );
		document.body.append( element );
		const answers = [];

		for( const answer of [ 'done', 'unavailable' ] )
		{
			document.addEventListener( `hotkeys-steamdb:${answer}:undefined`, () => answers.push( answer ) );
			document.addEventListener( `hotkeys-steamdb:${answer}:`, () => answers.push( answer ) );
		}

		element.dispatchEvent( new CustomEvent( 'hotkeys-steamdb:click', { bubbles: true } ) );
		element.dataset.hotkeysPress = '';
		element.dispatchEvent( new CustomEvent( 'hotkeys-steamdb:click', { bubbles: true } ) );
		await new Promise( ( resolve ) => setTimeout( resolve, 30 ) );
		return { clicked, answers };
	} );

	expect( result ).toEqual( { clicked: 0, answers: [] } );
} );

/** Sends a wishlist click event as content.js would, and gives back the answers heard in a moment */
const AnswersTo = ( page ) => page.evaluate( async() =>
{
	const element = document.createElement( 'button' );
	document.body.append( element );
	const answers = [];

	for( const answer of [ 'done', 'unavailable' ] )
	{
		document.addEventListener( `hotkeys-steamdb:${answer}:press-1`, () => answers.push( answer ) );
	}

	element.dataset.hotkeysPress = 'press-1';
	element.dataset.hotkeysWait = '50';
	element.dispatchEvent( new CustomEvent( 'hotkeys-steamdb:click', { bubbles: true } ) );
	await new Promise( ( resolve ) => setTimeout( resolve, 30 ) );
	return answers;
} );

// Where you sign in or up, pay, look at your cart, add funds or change your account, nothing runs in Steam's own page
for( const where of [ 'login/', 'checkout/', 'account/', 'join/', 'cart/', 'steamaccount/addfunds' ] )
{
	test( `the part in Steam's own page doesn't run on /${where}`, async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: `https://store.steampowered.com/${where}`, html: SteamStorePage() } );

		expect( await AnswersTo( page ) ).toEqual( [] );
	} );
}

// background.js leaves those pages out when it adds the scripts to open tabs, but a tab can move to one meanwhile
test( 'added to one of those pages anyway, the part in Steam\'s own page still does nothing', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: 'https://store.steampowered.com/cart/', html: SteamStorePage() } );
	await page.addScriptTag( { path: path.join( BUILT, 'steam-page-click.js' ) } );

	expect( await AnswersTo( page ) ).toEqual( [] );
} );

// 1.11.18 and older mark the page with true and never stand aside. Firefox may add the new version's copy next to one
// of them, and both clicking would count every press twice, so the new copy leaves the page to the old one.
test( 'next to a copy from 1.11.18 or older, a new copy of the part in Steam\'s page stays out of the way', async( { page } ) =>
{
	const oldCopy = `<script>
		window.__popupHotkeysPageClick = true;
		document.addEventListener( 'hotkeys-steamdb:click', ( e ) => e.target.dispatchEvent( new CustomEvent( 'hotkeys-steamdb:done:' + e.target.dataset.hotkeysPress, { bubbles: true } ) ) );
	</script>`;
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() + oldCopy } );

	expect( await AnswersTo( page ) ).toEqual( [ 'done' ] );
} );

// Say an old tab after an update, or an event renamed on one side only. It used to flash blue and say "done".
test( 'when nothing in the page answers, the press flashes amber after a second and says so', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	await page.evaluate( () => window.addEventListener( 'hotkeys-steamdb:click', ( e ) => e.stopPropagation(), true ) );
	const button = page.locator( '#add_to_wishlist_area a' );

	// The pretend clock stands still, so the flash stays on while it's checked
	await page.clock.pauseAt( await page.evaluate( () => Date.now() + 2000 ) );
	await page.keyboard.press( 'KeyW' );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist waiting' ] );
	await expect( button ).toHaveCSS( 'outline-style', 'none' );

	await page.clock.runFor( ANSWER_MS );
	await expect( button ).toHaveCSS( 'outline-color', FLASH.nothingDone );
	expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist no-answer' ] );
} );

// Steam in another language: none of the labels are English. Text made up on purpose, so it can't match by chance.
test( 'the buttons are found by Steam ids, so W, E, R and T work whatever language Steam is in', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	await page.evaluate( () =>
	{
		for( const label of document.querySelectorAll( '.queue_actions_ctn span, .option_title, .queue_menu_option_label' ) )
		{
			label.textContent = 'Zzz';
		}
	} );

	await PressEach( page, [ 'KeyW', 'KeyE', 'KeyR', 'KeyT' ] );

	expect( await Clicks( page ) ).toMatchObject( { wishlist: 1, follow: 1, ignore: 1, ignoreElsewhere: 1 } );
	expect( await KeysSeenByPage( page ) ).toEqual( [] );
} );

test( 'pressing again undoes it: the shown button is the one pressed', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage( { wishlisted: true, following: true, ignored: true } ) } );
	await PressEach( page, [ 'KeyW', 'KeyE', 'KeyR' ] );

	expect( await Clicks( page ) ).toEqual( { wishlist: 0, unwishlist: 1, follow: 0, unfollow: 1, ignore: 0, unignore: 1, ignoreElsewhere: 0 } );
} );

test( 'T picks "Played on Another Platform" from the closed Ignore menu', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	await page.keyboard.press( 'KeyT' );

	expect( await Clicks( page ) ).toMatchObject( { ignore: 0, ignoreElsewhere: 1 } );
	expect( await KeysSeenByPage( page ) ).toEqual( [] );

	// Shares the cooldown with Wishlist, Follow and Ignore
	await page.keyboard.press( 'KeyR' );
	expect( ( await Clicks( page ) ).ignore ).toBe( 0 );
} );

test( 'T is left alone when there\'s no Ignore button', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage( { signedIn: false } ) } );
	await page.keyboard.press( 'KeyT' );

	expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyT' ] );
} );

// Signed out, or Steam changing its page: a game page with none of its buttons. The key says so in the bug report
// details, and the game's title flashes amber so it's clear the key was heard, with the layout in the record.
test( 'a game page with none of its buttons: the title flashes amber and the press says why', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage( { signedIn: false } ) } );
	await page.keyboard.press( 'KeyW' );

	await expect( page.locator( '#appHubAppName' ) ).toHaveCSS( 'outline-color', FLASH.nothingDone );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist no-game-buttons' ] );
	expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyW' ] );
} );

// The record carries where on the page it happened and the page's language, so a bug report can say which layout failed
test( 'the press\'s record has the layout and the page language', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage().replace( '<!doctype html>', '<!doctype html><html lang="pl">' ) } );
	await page.keyboard.press( 'KeyW' );

	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist done' ] );
	expect( await page.evaluate( () => window.__storage.local.recentKeys[ 0 ] ) ).toMatchObject( { layout: 'game-page', lang: 'pl' } );
} );

test( 'a game page with some buttons but not this one flashes the title and stays not-here', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage( { wishlisted: false, owned: true } ) } );
	await page.keyboard.press( 'KeyW' );

	await expect( page.locator( '#appHubAppName' ) ).toHaveCSS( 'outline-color', FLASH.nothingDone );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist not-here' ] );
} );

test( 'Q is left alone: you\'re already on the store page', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );

	// The pretend clock stands still, so a flash would still be on when it's checked
	await page.clock.pauseAt( await page.evaluate( () => Date.now() + 200 ) );
	await page.keyboard.press( 'KeyQ' );

	expect( await page.evaluate( () => window.__sentMessages ) ).toEqual( [] );
	expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyQ' ] );

	// Nothing flashes: 1.10.0 flashed the Wishlist button amber here, as if wishlisting had failed
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store not-here' ] );
	await expect( page.locator( '.queue_actions_ctn [style*="outline"], #appHubAppName[style*="outline"]' ) ).toHaveCount( 0 );
} );

test( 'keys are ignored while typing in Steam\'s search box', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	await page.locator( '#store_nav_search_term' ).focus();
	await page.keyboard.type( 'wer' );

	expect( await page.locator( '#store_nav_search_term' ).inputValue() ).toBe( 'wer' );
	expect( await Clicks( page ) ).toMatchObject( { wishlist: 0, follow: 0, ignore: 0 } );
} );

test( 'can be turned off in the settings', async( { page } ) =>
{
	const settings = SettingsWith( { steamStorePages: false } );
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage(), storage: { sync: { settings } } } );
	await page.keyboard.press( 'KeyW' );

	expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );
	expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyW' ] );
	await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist steam-off' ] );
} );
