// @ts-check
'use strict';

const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript, SettingsWith, KeyResults, FLASH, PAST_COOLDOWN_MS, ANSWER_MS } = require( './helpers' );
const { SteamStorePage } = require( './pages/steam-game' );

const URL = 'https://store.steampowered.com/app/730/CounterStrike_2/';

const Clicks = ( page ) => page.evaluate( () => window.clicks );
const KeysSeenByPage = ( page ) => page.evaluate( () => window.keysSeenByPage );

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

test( 'signed out: there are no buttons, so keys are left alone', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: URL, html: SteamStorePage( { signedIn: false } ) } );
	await page.keyboard.press( 'KeyW' );

	expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyW' ] );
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
