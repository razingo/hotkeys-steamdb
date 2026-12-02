// @ts-check
'use strict';

const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript, SettingsWith, KeyResults, FLASH, PAST_COOLDOWN_MS, ANSWER_MS, SCRIPT_GLOBALS, Clicks, KeysSeenByPage } = require( './helpers' );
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
test( 'a handler that throws still answers "unavailable" at once', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	const { ATTRIBUTES } = SCRIPT_GLOBALS.PageBridge;

	const heard = await page.evaluate( async( attributes ) =>
	{
		const element = document.createElement( 'button' );
		element.click = () => { throw new Error( 'Steam changed' ); };
		document.body.append( element );
		const answers = [];

		for( const answer of [ 'done', 'unavailable' ] )
		{
			document.addEventListener( `hotkeys-steamdb:${answer}:press-throws`, () => answers.push( answer ) );
		}

		element.dataset[ attributes.press ] = 'press-throws';
		element.dataset[ attributes.wait ] = '50';
		element.dispatchEvent( new CustomEvent( 'hotkeys-steamdb:click', { bubbles: true } ) );
		await new Promise( ( resolve ) => setTimeout( resolve, 30 ) );
		return answers;
	}, ATTRIBUTES );

	expect( heard ).toEqual( [ 'unavailable' ] );
} );

// Say an old tab after an update, or an event renamed on one side only. It used to flash blue and say "done".
test( 'when nothing in the page answers, the press flashes amber after a second and says so', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage() } );
	await page.evaluate( () => window.addEventListener( 'hotkeys-steamdb:click', ( e ) => e.stopPropagation(), true ) );
	const button = page.locator( '#add_to_wishlist_area a' );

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
	await expect( page.locator( '.queue_actions_ctn [style*="outline"]' ) ).toHaveCount( 0 );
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
