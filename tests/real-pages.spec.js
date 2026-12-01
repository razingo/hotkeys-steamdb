// @ts-check
'use strict';

// FindHoverTarget on markup saved from the real Steam store while signed in (tests/fixtures/), not hand-written
// samples. The pages were trimmed to the parts the extension looks at and stripped of anything personal, so they
// check the finders against what Steam really sends. Saved without Steam's stylesheets, so hidden things like a
// capsule's "..." button count as shown here; these tests are about the markup, not about hovering.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript } = require( './helpers' );

const Fixture = ( name ) => fs.readFileSync( path.join( __dirname, 'fixtures', name ), 'utf8' );

/** The hover target's actions, by how each is done */
const Target = ( page ) => page.evaluate( () =>
{
	const target = FindHoverTarget( 'steam' );
	return target && { ...Object.fromEntries( Object.entries( target.actions ).map( ( [ action, todo ] ) => [ action, todo.how === 'open' ? `open ${todo.href}` : todo.how ] ) ) };
} );

test.describe( 'the Steam front page', () =>
{
	test.beforeEach( ( { page } ) => OpenWithContentScript( page, { url: 'https://store.steampowered.com/', html: Fixture( 'steam-front-real.html' ) } ) );

	test( 'the big carousel\'s game is one of Steam\'s older store items: Wishlist and Ignore use Steam\'s own functions', async( { page } ) =>
	{
		await page.locator( '.store_main_capsule' ).hover();

		expect( await Target( page ) ).toEqual( {
			store: 'open https://store.steampowered.com/app/1174180/Red_Dead_Redemption_2/',
			wishlist: 'toggle',
			ignore: 'toggle',
		} );
	} );

	test( 'a Discounts & Events capsule uses its "..." menu', async( { page } ) =>
	{
		await page.locator( 'a[href*="/app/4078430/"]' ).hover();

		expect( await Target( page ) ).toEqual( {
			store: 'open https://store.steampowered.com/app/4078430/STAR_WARS_Galactic_Racer/',
			wishlist: 'capsule',
			ignore: 'capsule',
		} );
	} );

	test( 'a capsule\'s link without a game name in it still counts', async( { page } ) =>
	{
		await page.locator( 'a[href="https://store.steampowered.com/app/3784030"]' ).hover();

		expect( await Target( page ) ).toMatchObject( { store: 'open https://store.steampowered.com/app/3784030', wishlist: 'capsule' } );
	} );
} );

test( 'a row in Steam\'s search results: Store opens it, Wishlist and Ignore use Steam\'s own functions', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: 'https://store.steampowered.com/search/?term=AAA', html: Fixture( 'steam-search-real.html' ) } );
	await page.locator( '[data-ds-appid="2666160"]' ).hover();

	expect( await Target( page ) ).toEqual( {
		store: 'open https://store.steampowered.com/app/2666160/STARVEIL_PROTOCOL_AAA/',
		wishlist: 'toggle',
		ignore: 'toggle',
	} );
} );

// An owned game, so there's no Wishlist button. Steam's ids and classes find the buttons, not their English labels.
test( 'a game page: Follow, Ignore and "Played on Another Platform" are its own buttons', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: 'https://store.steampowered.com/app/730/CounterStrike_2/', html: Fixture( 'steam-game-real.html' ) } );

	expect( await Target( page ) ).toEqual( { follow: 'page-click', ignore: 'page-click', ignoreElsewhere: 'page-click' } );

	const pressed = await page.evaluate( () => Object.fromEntries( Object.entries( FindHoverTarget( 'steam' ).actions ).map( ( [ action, todo ] ) => [ action, todo.element.id || todo.element.textContent.trim() ] ) ) );
	expect( pressed ).toEqual( { follow: 'Follow', ignore: 'Ignore', ignoreElsewhere: 'queue_ignore_menu_option_owned_elsewhere' } );
} );

test( 'the same game page with Steam in Polish: the same buttons, found by the same ids', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: 'https://store.steampowered.com/app/730/CounterStrike_2/', html: Fixture( 'steam-game-polish-real.html' ) } );

	const pressed = await page.evaluate( () => Object.fromEntries( Object.entries( FindHoverTarget( 'steam' ).actions ).map( ( [ action, todo ] ) => [ action, `${todo.how} ${todo.element.id || todo.element.textContent.trim()}` ] ) ) );
	expect( pressed ).toEqual( { follow: 'page-click Obserwuj', ignore: 'page-click Ignoruj', ignoreElsewhere: 'page-click queue_ignore_menu_option_owned_elsewhere' } );
} );

test( 'a sale page tile: Store opens it, and Wishlist is its own button, found by Steam\'s class whatever it says', async( { page } ) =>
{
	await OpenWithContentScript( page, { url: 'https://store.steampowered.com/specials', html: Fixture( 'steam-sale-real.html' ) } );
	await page.locator( '.StoreSaleWidgetTitle' ).hover();

	expect( await Target( page ) ).toEqual( {
		store: 'open https://store.steampowered.com/app/1259420/Days_Gone?snr=1_2300_4__100726',
		wishlist: 'page-click',
	} );

	// In another language the button says something else, but it's still the button
	await page.evaluate( () => document.querySelector( '.WishlistButtonText' ).textContent = '★' );
	expect( await page.evaluate( () => FindHoverTarget( 'steam' ).actions.wishlist.element.classList.contains( 'WishlistButton' ) ) ).toBe( true );
} );
