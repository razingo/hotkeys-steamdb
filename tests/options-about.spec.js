// @ts-check
'use strict';

// The settings page's About tab, tabs, messages and welcome in a real page

const { test, expect } = require( '@playwright/test' );
const { OpenOptionsPage, SettingsWith } = require( './helpers' );

test( 'About tab shows the links', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await page.getByRole( 'tab', { name: 'About' } ).click();

	await expect( page.getByRole( 'link', { name: 'github.com/razingo/hotkeys-steamdb' } ) ).toHaveAttribute( 'href', 'https://github.com/razingo/hotkeys-steamdb' );
	await expect( page.getByRole( 'link', { name: /Buy me a coffee/ } ) ).toHaveAttribute( 'href', 'https://buymeacoffee.com/razingo' );
	await expect( page.getByRole( 'link', { name: /GitHub/ } ).last() ).toHaveAttribute( 'href', 'https://github.com/razingo/hotkeys-steamdb' );
} );

test( 'the About tab copies details for a bug report, and can clear the shortcut presses', async( { page } ) =>
{
	const recent = [ { time: '2026-12-01T10:20:30.000Z', site: 'steamdb', action: 'wishlist', result: 'no-target' } ];
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { follow: null } } ) }, local: { recentKeys: recent } } );

	await page.getByRole( 'tab', { name: 'About' } ).click();
	await page.getByRole( 'button', { name: 'Copy details for a bug report' } ).click();

	// Shown in the box too, whether or not the browser let it go to the clipboard
	const details = page.getByRole( 'textbox', { name: 'Details for a bug report' } );
	await expect( details ).toBeVisible();
	await expect( details ).toHaveValue( /^Popup Hotkeys for SteamDB test\nBrowser: .+ on .+\nSync: on\nShortcuts:\n {2}Store: Q\n/ );
	await expect( details ).toHaveValue( /\n {2}Follow: off\n/ );
	await expect( details ).toHaveValue( /Last shortcut presses \(times in UTC\):\n {2}2026-12-01 10:20:30 steamdb wishlist: no-target \(nothing under the mouse\)$/ );
	await expect( page.locator( '#status' ) ).toHaveText( /Copied|Copying was blocked here/ );

	await page.getByRole( 'button', { name: 'Clear the shortcut presses' } ).click();
	await expect( details ).toBeHidden();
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
	await page.clock.runFor( 3100 );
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

// The toolbar popup is at most 600 pixels tall, and the message line used to sit far below that
test( 'in a popup sized window, messages show at the bottom edge while the page is scrolled to the top', async( { page } ) =>
{
	await page.setViewportSize( { width: 400, height: 600 } );
	await OpenOptionsPage( page );

	await page.locator( '#key-wishlist' ).click();
	await expect( page.locator( '#status' ) ).toHaveText( /^Press the new shortcut for Wishlist/ );
	await expect( page.locator( '#status' ) ).toBeInViewport();
} );

test( 'opened after installing, the page welcomes you and says to reload a tab only if a key does nothing, once', async( { page } ) =>
{
	await OpenOptionsPage( page, {}, '?welcome' );
	const welcome = page.getByRole( 'region', { name: 'Thanks for installing' } );

	await expect( welcome ).toBeVisible();
	await expect( welcome ).toContainText( 'Hover over a game on steamdb.info or the Steam store and press Q' );
	await expect( welcome ).toContainText( 'If a key does nothing in a tab that was open before installing, reload that tab' );
	await expect( welcome.getByRole( 'link', { name: 'SteamDB extension' } ) ).toHaveAttribute( 'href', 'https://github.com/SteamDatabase/BrowserExtension' );

	await page.getByRole( 'button', { name: 'Close the welcome' } ).click();
	await expect( welcome ).toBeHidden();
	await expect( page.getByRole( 'tab', { name: 'Shortcuts' } ) ).toBeFocused();

	// Reloading doesn't bring it back
	expect( new URL( page.url() ).search ).toBe( '' );
} );

test( 'opened any other way, there is no welcome', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await expect( page.locator( '#welcome' ) ).toBeHidden();
} );
