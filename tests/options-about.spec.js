// @ts-check
'use strict';

// The settings page's About tab, tabs, messages and welcome in a real page

const { test, expect } = require( '@playwright/test' );
const { OpenOptionsPage, SettingsWith, Key, POPUP, STATUS_MS } = require( './helpers' );

// What the details say, and how they're worded, is tested in diagnostics.node.spec.js. These check the page gathers them
// from storage and that each way the clipboard can go is told to you.
const Details = ( page ) => page.getByRole( 'textbox', { name: 'Details for a bug report' } );

/** Opens the About tab and copies the details, with the clipboard doing what the test says */
const CopyDetails = async( page, clipboard ) =>
{
	const recent = [ { time: '2026-12-01T10:20:30.000Z', site: 'steamdb', action: 'wishlist', result: 'no-target' } ];
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { follow: null } } ) }, local: { recentKeys: recent } } );
	await page.evaluate( ( works ) => Object.defineProperty( navigator, 'clipboard', {
		configurable: true,
		value: { writeText: () => works ? Promise.resolve() : Promise.reject( new Error( 'blocked' ) ) },
	} ), clipboard === 'works' );

	await page.getByRole( 'tab', { name: 'About' } ).click();
	await page.getByRole( 'button', { name: 'Copy details for a bug report' } ).click();
};

test( 'the About tab shows what it gathered for a bug report, and says when it was copied', async( { page } ) =>
{
	await CopyDetails( page, 'works' );

	// Shown in the box too, from the stored settings and shortcut presses
	await expect( Details( page ) ).toBeVisible();
	await expect( Details( page ) ).toHaveValue( /^Popup Hotkeys for SteamDB test\n/ );
	await expect( Details( page ) ).toHaveValue( /\n {2}Follow: off\n/ );
	await expect( Details( page ) ).toHaveValue( /2026-12-01 10:20 steamdb wishlist: no-target/ );
	await expect( page.locator( '#status' ) ).toHaveText( 'Copied, now paste it into your bug report' );
} );

test( 'when the browser blocks the clipboard, the details stay in the box and the page says what to do', async( { page } ) =>
{
	await CopyDetails( page, 'blocked' );

	await expect( Details( page ) ).toBeVisible();
	await expect( page.locator( '#status' ) ).toHaveText( /^Copying was blocked here, but the details below are selected, so press (Ctrl|Cmd) \+ C$/ );
} );

test( 'in a window as short as the toolbar popup, blocked copying brings the details into view, above the message', async( { page } ) =>
{
	await page.setViewportSize( { width: 400, height: 320 } );
	await CopyDetails( page, 'blocked' );
	await expect( page.locator( '#status' ) ).toHaveText( /^Copying was blocked/ );

	const [ details, status ] = await Promise.all( [ Details( page ).boundingBox(), page.locator( '#status' ).boundingBox() ] );
	expect( details.y, 'the box starts in the window' ).toBeGreaterThanOrEqual( 0 );
	expect( details.y + details.height, 'and ends above the message' ).toBeLessThanOrEqual( status.y + 1 );
} );

test( 'clearing the shortcut presses empties the list and hides the details', async( { page } ) =>
{
	await CopyDetails( page, 'works' );

	await page.getByRole( 'button', { name: 'Clear the shortcut presses' } ).click();
	await expect( Details( page ) ).toBeHidden();
	await expect.poll( () => page.evaluate( () => window.__storage.local.recentKeys ) ).toBeUndefined();
} );

test( 'when clearing the shortcut presses fails, the page says so, and the details stay', async( { page } ) =>
{
	await OpenOptionsPage( page, { local: { recentKeys: [ { time: '2026-12-01T10:20:30.000Z', site: 'steam', action: 'wishlist', result: 'no-target' } ] } } );
	await page.getByRole( 'tab', { name: 'About' } ).click();
	await page.getByRole( 'button', { name: 'Copy details for a bug report' } ).click();

	await page.evaluate( () => window.__failWrites = true );
	await page.getByRole( 'button', { name: 'Clear the shortcut presses' } ).click();

	await expect( page.locator( '#status' ) ).toHaveText( 'Couldn\'t clear the shortcut presses: Storage write failed' );
	await expect( page.getByRole( 'textbox', { name: 'Details for a bug report' } ) ).toBeVisible();
} );

// The message line sits below the tabs, so it shows and is read out on the About tab too
test( 'messages show on every tab, messages fade and errors stay until the next click', async( { page } ) =>
{
	await OpenOptionsPage( page );
	const status = page.locator( '#status' );

	await page.getByRole( 'tab', { name: 'About' } ).click();
	await page.getByRole( 'button', { name: 'Clear the shortcut presses' } ).click();

	await expect( status ).toBeVisible();
	await expect( status ).toHaveText( 'Cleared the shortcut presses' );

	// A message fades after 3 seconds
	await page.clock.runFor( STATUS_MS + 100 );
	await expect( status ).toHaveText( '' );

	// An error stays, however long it takes, until the next click
	await page.getByRole( 'tab', { name: 'Shortcuts' } ).click();
	await page.evaluate( () => window.__failReads = true );
	await page.locator( '#steam-store-pages' ).click( { force: true } );
	await expect( status ).toHaveText( /^Couldn't save/ );
	await page.clock.runFor( 10000 );
	await expect( status ).toHaveText( /^Couldn't save/ );

	await page.locator( '#shortcuts-heading' ).click();
	await expect( status ).toHaveText( '' );
} );

// A tab list moves with the arrow keys, Home and End, as screen reader users expect
test( 'the tabs move with the arrow keys, Home and End, and only the chosen tab\'s panel shows', async( { page } ) =>
{
	await OpenOptionsPage( page );
	const shortcuts = page.getByRole( 'tab', { name: 'Shortcuts' } );
	const about = page.getByRole( 'tab', { name: 'About' } );

	const Chosen = async( tab, panel, other ) =>
	{
		await expect( tab ).toBeFocused();
		await expect( tab ).toHaveAttribute( 'aria-selected', 'true' );
		await expect( page.locator( panel ) ).toBeVisible();
		await expect( page.locator( other ) ).toBeHidden();
	};

	await shortcuts.focus();
	await page.keyboard.press( 'ArrowRight' );
	await Chosen( about, '#panel-about', '#panel-shortcuts' );

	// Round the end back to the start, both ways
	await page.keyboard.press( 'ArrowRight' );
	await Chosen( shortcuts, '#panel-shortcuts', '#panel-about' );
	await page.keyboard.press( 'ArrowLeft' );
	await Chosen( about, '#panel-about', '#panel-shortcuts' );

	await page.keyboard.press( 'Home' );
	await Chosen( shortcuts, '#panel-shortcuts', '#panel-about' );
	await page.keyboard.press( 'End' );
	await Chosen( about, '#panel-about', '#panel-shortcuts' );

	// Only the chosen tab is in the Tab order
	await expect( shortcuts ).toHaveAttribute( 'tabindex', '-1' );
	await expect( about ).toHaveAttribute( 'tabindex', '0' );
	await expect( page.locator( '#version' ) ).toHaveText( 'test' );
} );

// The toolbar popup is at most 600 pixels tall: the message line sticks to the bottom edge, so it is in view
test( 'in a popup sized window, messages show at the bottom edge while the page is scrolled to the top', async( { page } ) =>
{
	await page.setViewportSize( POPUP );
	await OpenOptionsPage( page );

	await page.locator( '#key-wishlist' ).click();
	await expect( page.locator( '#status' ) ).toHaveText( /^Press the new shortcut for Wishlist/ );
	await expect( page.locator( '#status' ) ).toBeInViewport();
} );

// The About tab is the longest one, and the copy button sits well down it
test( 'in a popup sized window, the About tab\'s message shows at the bottom edge too', async( { page } ) =>
{
	await page.setViewportSize( POPUP );
	await CopyDetails( page, 'works' );

	await expect( page.locator( '#status' ) ).toHaveText( 'Copied, now paste it into your bug report' );
	await expect( page.locator( '#status' ) ).toBeInViewport();
} );

// The message line keeps its room while it's empty. In the toolbar popup it lies over a switch before you scroll, and
// it once took the click meant for it.
test( 'a click on a switch under the empty message line reaches the switch', async( { page } ) =>
{
	await page.setViewportSize( POPUP );
	await OpenOptionsPage( page );

	const background = page.locator( '#store-in-background' );
	await expect( background ).toBeChecked();

	// A window that ends just below the middle of the switch, so the line is sure to lie over it
	const top = await background.boundingBox();
	await page.setViewportSize( { width: POPUP.width, height: Math.round( top.y + top.height / 2 + 10 ) } );

	const [ box, status ] = await Promise.all( [ background.boundingBox(), page.locator( '#status' ).boundingBox() ] );
	const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	expect( middle.y, 'the message line lies over the middle of the switch' ).toBeGreaterThan( status.y );

	await page.mouse.click( middle.x, middle.y );
	await expect( background ).not.toBeChecked();
} );

test( 'in a popup sized window, neither tab scrolls sideways', async( { page } ) =>
{
	await page.setViewportSize( POPUP );
	await OpenOptionsPage( page );

	for( const tab of [ 'Shortcuts', 'About' ] )
	{
		await page.getByRole( 'tab', { name: tab } ).click();
		expect( await page.evaluate( () => document.documentElement.scrollWidth <= document.documentElement.clientWidth ), tab ).toBe( true );
	}
} );

test( 'opened after installing, the page welcomes you and says to reload a tab only if a key does nothing, once', async( { page } ) =>
{
	await OpenOptionsPage( page, {}, '?welcome' );
	const welcome = page.getByRole( 'region', { name: 'Thanks for installing' } );

	await expect( welcome ).toBeVisible();
	await expect( welcome.locator( 'p' ) ).toHaveText( [
		'Hover over a game on steamdb.info or the Steam store and press Q to open its store page.',
		'If a key does nothing in a tab the browser had put to sleep, reload that tab.',
		'Wishlist, Follow and Ignore need the SteamDB extension on steamdb.info, with your Steam account linked to SteamDB. On the Steam store they need you to be signed in.',
	], { useInnerText: true } );
	await expect( welcome.getByRole( 'link', { name: 'SteamDB extension' } ) ).toHaveAttribute( 'href', 'https://github.com/SteamDatabase/BrowserExtension' );

	await page.getByRole( 'button', { name: 'Close' } ).click();
	await expect( welcome ).toBeHidden();
	await expect( page.getByRole( 'tab', { name: 'Shortcuts' } ) ).toBeFocused();

	// ?welcome is gone from the address, so reloading doesn't bring it back
	await expect( page ).toHaveURL( 'https://extension.test/options.html' );
} );

test( 'the welcome names your own Store key, and says so when the Store shortcut is off', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { store: Key( 'Z' ) } } ) } }, '?welcome' );
	const first = page.locator( '#welcome p' ).first();

	await expect( first ).toHaveText( 'Hover over a game on steamdb.info or the Steam store and press Z to open its store page.', { useInnerText: true } );

	// Changed while the welcome is showing: the sentence follows
	await page.getByRole( 'button', { name: 'Turn off the Store shortcut' } ).click();
	await expect( first ).toHaveText( 'The Store shortcut is turned off. Click it below and press a key to turn it on.', { useInnerText: true } );
} );

test( 'opened any other way, there is no welcome', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await expect( page.locator( '#welcome' ) ).toBeHidden();
} );
