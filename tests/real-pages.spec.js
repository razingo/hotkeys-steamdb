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
	const target = FindHoverTarget();
	return target && { site: target.site, ...Object.fromEntries( Object.entries( target.actions ).map( ( [ action, todo ] ) => [ action, todo.how === 'open' ? `open ${todo.href}` : todo.how ] ) ) };
} );

test.describe( 'the Steam front page', () =>
{
	test.beforeEach( ( { page } ) => OpenWithContentScript( page, { url: 'https://store.steampowered.com/', html: Fixture( 'steam-front-real.html' ) } ) );

	test( 'the big carousel\'s game is one of Steam\'s older store items: Wishlist and Ignore use Steam\'s own functions', async( { page } ) =>
	{
		await page.locator( '.store_main_capsule' ).hover();

		expect( await Target( page ) ).toEqual( {
			site: 'steam',
			store: 'open https://store.steampowered.com/app/1174180/Red_Dead_Redemption_2/',
			wishlist: 'toggle',
			ignore: 'toggle',
		} );
	} );

	test( 'a Discounts & Events capsule uses its "..." menu', async( { page } ) =>
	{
		await page.locator( 'a[href*="/app/4078430/"]' ).hover();

		expect( await Target( page ) ).toEqual( {
			site: 'steam',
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
		site: 'steam',
		store: 'open https://store.steampowered.com/app/2666160/STARVEIL_PROTOCOL_AAA/',
		wishlist: 'toggle',
		ignore: 'toggle',
	} );
} );
