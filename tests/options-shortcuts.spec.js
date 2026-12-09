// @ts-check
'use strict';

// The settings page's shortcut rows in a real page: recording, refusals, warnings and what a screen reader hears. The rules
// themselves are tested in Node (key-recorder.node.spec.js, rulebook.node.spec.js, settings-page.node.spec.js); these check the page
// carries them out, with keys and focus that only a browser has.

const { test, expect } = require( '@playwright/test' );
const { OpenOptionsPage, Key, SettingsWith } = require( './helpers' );
const { StoredSync, Row, KeyButton } = require( './options-page' );

test( 'shows the default shortcuts and switches', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await expect( KeyButton( page, 'Store' ) ).toHaveText( 'Q' );
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'W' );
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'E' );
	await expect( KeyButton( page, 'Ignore' ) ).toHaveText( 'R' );
	await expect( KeyButton( page, 'Ignore: played elsewhere' ) ).toHaveText( 'T' );
	await expect( page.locator( '#store-in-background' ) ).toBeChecked();
	await expect( page.locator( '#steam-store-pages' ) ).toBeChecked();
	await expect( page.locator( '#sync-settings' ) ).toBeChecked();
} );

test( 'shows stored shortcuts', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Q', { ctrl: true } ), ignore: null } } ) } } );

	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Ctrl + Q' );
	await expect( KeyButton( page, 'Ignore' ) ).toHaveText( 'Off' );
} );

test( 'records a new shortcut, with modifiers', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Wishlist' ).click();
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Press a key…' );
	await page.keyboard.press( 'Alt+KeyQ' );

	await expect( KeyButton( page, 'Wishlist' ) ).toContainText( 'Q' );
	expect( ( await StoredSync( page ) ).shortcuts.wishlist ).toMatchObject( { code: 'KeyQ', label: 'Q', alt: true, ctrl: false } );
} );

// The prompt says how to get out again, on the status line and as the key's own name, so a screen reader hears it either way
test( 'while a key is being recorded, the page says to press the new shortcut, or Esc or Tab to cancel', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Wishlist' ).click();

	await expect( page.locator( '#status' ) ).toHaveText( 'Press the new shortcut for Wishlist, or Esc or Tab to cancel' );
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveAccessibleName( 'Press the new shortcut for Wishlist, or Esc or Tab to cancel' );
} );

// A screen reader hears a refusal or warning when it happens, through the status line (a polite live region),
// and again when moving to the key, which is described by its own message
test( 'refusals and warnings are read out, and each key is described by its own message', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Wishlist' ).click();
	await page.keyboard.press( 'KeyQ' );

	await expect( page.locator( '#status' ) ).toHaveText( 'Q is already used by Store. Pick another key.' );
	await expect( page.locator( '#status' ) ).toHaveAttribute( 'aria-live', 'polite' );

	// Read out, but not drawn a second time: the row already shows it in red
	expect( ( await page.locator( '#status' ).boundingBox() ).height ).toBeLessThanOrEqual( 1 );
	await expect( Row( page, 'Wishlist' ).locator( '.row-error' ) ).toBeVisible();
	await expect( Row( page, 'Wishlist' ).locator( '.row-error' ) ).toHaveText( 'Q is already used by Store. Pick another key.' );
	await expect( KeyButton( page, 'Wishlist' ), 'the refused key isn\'t saved' ).toHaveText( 'W' );
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveAccessibleDescription( /Add to or remove from wishlist.*Q is already used by Store\. Pick another key\./ );

	// A key saved with a warning says so along with "Saved"
	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'ControlOrMeta+KeyF' );

	await expect( page.locator( '#status' ) ).toHaveText( /^Saved\. .+ is also the browser's shortcut to find in the page\./ );
	await expect( KeyButton( page, 'Follow' ) ).toHaveAccessibleDescription( /is also the browser's shortcut to find in the page/ );
	expect( ( await StoredSync( page ) ).shortcuts.follow.code ).toBe( 'KeyF' );
} );

// Tab can't be a shortcut, but while a row waits it simply leaves, as it does everywhere, so keyboard users aren't stuck
test( 'Tab and Shift + Tab leave a row that is waiting for a key, and move focus on', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'Tab' );

	await expect( page.locator( '.key.recording' ) ).toHaveCount( 0 );
	await expect( KeyButton( page, 'Follow' ) ).not.toBeFocused();
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'E' );
	await expect( page.locator( '.row-error:not([hidden])' ) ).toHaveCount( 0 );
	await expect( page.locator( '#status' ) ).toHaveText( '' );

	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'Shift+Tab' );

	await expect( page.locator( '.key.recording' ) ).toHaveCount( 0 );
	await expect( KeyButton( page, 'Follow' ) ).not.toBeFocused();
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'E' );
} );

test( 'shows the warning for stored shortcuts too', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: { code: 'Space', label: 'Space', ctrl: false, alt: false, shift: false, meta: false } } } ) } } );

	await expect( Row( page, 'Wishlist' ).locator( '.row-warning' ) ).toBeVisible();
	await expect( Row( page, 'Wishlist' ).locator( '.row-warning' ) ).toContainText( 'Space is also the browser\'s shortcut to scroll down.' );

	// Its keycap shows it, and the others stay plain
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveClass( /\bwarned\b/ );
	await expect( KeyButton( page, 'Store' ) ).not.toHaveClass( /\bwarned\b/ );
} );

// Holding a key the way a real keyboard does: the first press, then repeats (Playwright marks a second
// keyboard.down of a key that's already down as a repeat), then the release. On a focused button, Space "clicks"
// it when released and Enter on each press. The 600 ms wait is past the usual key repeat delay, when repeats start; none may start recording again.
for( const [ name, key, shown ] of [ [ 'Space', 'Space', 'Space' ], [ 'Enter', 'Enter', 'Enter' ] ] )
{
	test( `holding ${name} records it once, and doesn't start recording again`, async( { page } ) =>
	{
		await OpenOptionsPage( page );

		await KeyButton( page, 'Follow' ).click();
		await page.keyboard.down( key );
		await page.clock.runFor( 600 );
		await page.keyboard.down( key );
		await page.keyboard.down( key );
		await page.keyboard.up( key );
		await page.clock.runFor( 100 );

		await expect( KeyButton( page, 'Follow' ) ).toHaveText( shown );
		await expect( page.locator( '.key.recording' ) ).toHaveCount( 0 );
	} );
}

// This used to undo the other computer's change: the page skipped changes while recording and then saved its old copy
test( 'a change from another computer while a key is being recorded isn\'t lost', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith() } } );

	await KeyButton( page, 'Store' ).click();
	await expect( KeyButton( page, 'Store' ) ).toHaveText( 'Press a key…' );

	// Follow changes to G on another computer, and sync brings it here while Store waits for its key
	await page.evaluate( ( settings ) => browser.storage.sync.set( { settings } ), SettingsWith( { shortcuts: { follow: Key( 'G' ) } } ) );
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'G' );

	await page.keyboard.press( 'KeyZ' );

	await expect( KeyButton( page, 'Store' ) ).toHaveText( 'Z' );
	await expect.poll( async() => ( await StoredSync( page ) ).shortcuts ).toMatchObject( { store: { code: 'KeyZ' }, follow: { code: 'KeyG' } } );
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'G' );
} );

test( 'when a change can\'t be saved, the page shows what\'s really stored again', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );
	await expect( page.locator( '#steam-store-pages' ) ).toBeChecked();

	await page.evaluate( () => window.__failReads = true );
	await page.locator( '#steam-store-pages' ).click( { force: true } );

	await expect( page.locator( '#status' ) ).toHaveText( /^Couldn't save/ );
	await expect( page.locator( '#steam-store-pages' ) ).toBeChecked();
	expect( await StoredSync( page ) ).toEqual( SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) );

	// Same for a recorded key
	await KeyButton( page, 'Wishlist' ).click();
	await page.keyboard.press( 'KeyG' );
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );
} );

test( 'when only the synced settings can\'t be read, "Turn sync off in this browser" unlocks the page with sync off', async( { page } ) =>
{
	await page.addInitScript( () => window.__failReads = 'sync' );
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );

	await page.getByRole( 'button', { name: 'Turn sync off in this browser' } ).click();

	await expect( page.locator( '#unreadable' ) ).toBeHidden();
	await expect( page.locator( '#status' ) ).toHaveText( /^Sync turned off\./ );
	await expect( page.locator( '#sync-settings' ) ).not.toBeChecked();
	await expect( page.locator( '#sync-settings' ) ).toBeEnabled();
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'W' );
	await expect( page.getByRole( 'tab', { name: 'Shortcuts' } ) ).toBeFocused();
	expect( await page.evaluate( () => window.__storage.sync.settings.shortcuts.wishlist.label ) ).toBe( 'Z' );
} );

test( 'turning sync off here uses this browser\'s own earlier settings when it has them, and focus goes to the tab you\'re on', async( { page } ) =>
{
	await page.addInitScript( () => window.__failReads = 'sync' );
	await OpenOptionsPage( page, { local: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Y' ) } } ) }, sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );

	await page.getByRole( 'tab', { name: 'About' } ).click();
	await page.getByRole( 'button', { name: 'Turn sync off in this browser' } ).click();

	await expect( page.locator( '#status' ) ).toHaveText( /^Sync turned off\. This browser uses its own earlier settings now/ );
	await expect( page.getByRole( 'tab', { name: 'About' } ) ).toBeFocused();
	await page.getByRole( 'tab', { name: 'Shortcuts' } ).click();
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Y' );
} );

// The button would only fail: these settings are this browser's own already
test( 'when the settings can\'t be read with sync off, there\'s no button to turn it off, and locked keys don\'t offer a click', async( { page } ) =>
{
	await page.addInitScript( () => window.__failKeys = [ 'settings' ] );
	await OpenOptionsPage( page, { local: { syncSettings: false, settings: SettingsWith() } } );

	await expect( page.locator( '#unreadable-text' ) ).toHaveText( 'Couldn\'t read your settings, so nothing here can be changed right now. Your settings weren\'t lost. Reopen this page to try again.' );
	await expect( page.locator( '#use-defaults' ) ).toBeHidden();
	await expect( KeyButton( page, 'Store' ) ).toHaveAccessibleName( 'Store shortcut: Q' );
	await expect( KeyButton( page, 'Store' ) ).toHaveAttribute( 'title', 'Store shortcut: Q' );
} );

test( 'when the settings can\'t be read, the page says so on every tab and nothing can be changed until they can', async( { page } ) =>
{
	await page.addInitScript( () => window.__failReads = true );
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );

	const message = page.locator( '#unreadable' );
	await expect( page.locator( '#unreadable-text' ) ).toHaveText( /^Couldn't read your settings/ );
	await expect( page.locator( '#unreadable-text' ) ).toHaveAttribute( 'role', 'alert' );
	await expect( KeyButton( page, 'Wishlist' ) ).toBeDisabled();
	await expect( page.locator( '#reset' ) ).toBeDisabled();
	await expect( page.locator( '#sync-settings' ) ).toBeDisabled();
	await expect( page.locator( '#steam-store-pages' ) ).toBeDisabled();

	await page.getByRole( 'tab', { name: 'About' } ).click();
	await expect( message ).toBeVisible();

	// A later read that works, after a change in storage (from another computer, say), shows your settings and
	// unlocks the page. It has to be a real change: like the browser, writing the same value announces nothing.
	await page.evaluate( ( changed ) =>
	{
		window.__failReads = false;
		browser.storage.sync.set( { settings: changed } );
	}, SettingsWith( { shortcuts: { wishlist: Key( 'Y' ) } } ) );

	await expect( message ).toBeHidden();
	await page.getByRole( 'tab', { name: 'Shortcuts' } ).click();
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Y' );
	await expect( KeyButton( page, 'Wishlist' ) ).toBeEnabled();
} );

test( 'the × turns a shortcut off, says which in its tooltip, and keeps keyboard focus on that row', async( { page } ) =>
{
	await OpenOptionsPage( page );
	const clear = page.getByRole( 'button', { name: 'Turn off the Follow shortcut' } );

	await expect( clear ).toHaveAttribute( 'title', 'Turn off the Follow shortcut' );
	await clear.focus();
	await page.keyboard.press( 'Enter' );

	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'Off' );
	await expect( KeyButton( page, 'Follow' ) ).toBeFocused();
	await expect.poll( async() => ( await StoredSync( page ) ).shortcuts.follow ).toBeNull();
} );

// An "Off" shortcut and a locked one (settings couldn't be read) used to look almost the same: a greyed keycap
test( 'an Off shortcut looks like an empty slot, not like a locked keycap', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { follow: null } } ) } } );

	await expect( KeyButton( page, 'Follow' ) ).toHaveCSS( 'border-top-style', 'dashed' );
	await expect( KeyButton( page, 'Follow' ) ).toHaveCSS( 'font-style', 'normal' );
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveCSS( 'border-top-style', 'solid' );
} );

// A hover rule once outranked it, so the key being recorded lost its blue while the mouse was still on it
test( 'the key being recorded stays blue with the mouse over it, in the keycap font', async( { page } ) =>
{
	await OpenOptionsPage( page );
	const key = KeyButton( page, 'Wishlist' );

	await key.click();
	await key.hover();

	await expect( key ).toHaveClass( 'key recording' );
	await expect( key ).toHaveCSS( 'background-image', 'linear-gradient(to right, rgb(37, 111, 191) 0%, rgb(26, 68, 194) 100%)' );
	// Chromium quotes the name with a space in it and Firefox doesn't
	await expect( key ).toHaveCSS( 'font-family', /^ui-monospace, "?Cascadia Mono"?, Consolas, monospace$/ );
} );
