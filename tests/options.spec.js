// @ts-check
'use strict';

const { test, expect } = require( '@playwright/test' );
const { OpenOptionsPage, Key, SettingsWith } = require( './helpers' );

const StoredSync = ( page ) => page.evaluate( () => window.__storage.sync.settings );
const StoredLocal = ( page ) => page.evaluate( () => window.__storage.local );

const Row = ( page, name ) => page.locator( '.row' )
	.filter( { has: page.locator( '.row-name', { hasText: new RegExp( `^${name}$` ) } ) } );

// The key button's accessible name changes while recording, so find it through its row
const KeyButton = ( page, name ) => Row( page, name ).locator( '.key' );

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

test( 'refuses a key that another shortcut uses', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Wishlist' ).click();
	await page.keyboard.press( 'KeyQ' );

	await expect( page.locator( '.row' ).getByText( 'Q is already used by Store.' ) ).toBeVisible();
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'W' );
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
	await expect( page.locator( '.row' ).getByText( 'Q is already used by Store. Pick another key.' ) ).toBeVisible();
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveAccessibleDescription( /Add to or remove from wishlist.*Q is already used by Store\. Pick another key\./ );

	// A key saved with a warning says so along with "Saved"
	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'ControlOrMeta+KeyF' );

	await expect( page.locator( '#status' ) ).toHaveText( /^Saved\. .+ is also the browser's shortcut to find in the page\./ );
	await expect( KeyButton( page, 'Follow' ) ).toHaveAccessibleDescription( /is also the browser's shortcut to find in the page/ );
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

test( 'refuses a key without a key code, which would be thrown away as broken when the settings load', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Follow' ).click();
	await page.evaluate( () => document.dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Unidentified', code: '', bubbles: true } ) ) );

	await expect( page.locator( '.row' ).getByText( 'This key can\'t be used for a shortcut' ) ).toBeVisible();
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'E' );

	// Nothing was saved at all
	expect( await StoredSync( page ) ).toBeUndefined();
} );

test( 'a dead key is named after its key, not "Dead"', async( { page } ) =>
{
	await OpenOptionsPage( page );

	// The ^ key on a German keyboard
	await KeyButton( page, 'Follow' ).click();
	await page.evaluate( () => document.dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Dead', code: 'Backquote', bubbles: true } ) ) );

	await expect( KeyButton( page, 'Follow' ) ).toHaveText( '`' );
	await expect.poll( async() => ( await StoredSync( page ) )?.shortcuts.follow ).toMatchObject( { code: 'Backquote', label: '`' } );
} );

test( 'refuses shortcuts the browser keeps for itself', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Follow' ).click();

	// Sent as a DOM event, so the test browser doesn't actually open a tab
	await page.evaluate( () => document.dispatchEvent( new KeyboardEvent( 'keydown', {
		key: 't', code: 'KeyT', ctrlKey: !/Mac/.test( navigator.platform ), metaKey: /Mac/.test( navigator.platform ), bubbles: true,
	} ) ) );

	await expect( page.locator( '.row' ).getByText( /is the browser's shortcut to open a new tab, and browsers don't let extensions use it/ ) ).toBeVisible();
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'E' );
} );

test( 'warns about a common browser shortcut, but keeps it', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'ControlOrMeta+KeyF' );

	await expect( page.locator( '.row' ).getByText( /is also the browser's shortcut to find in the page\. On SteamDB popups and the Steam store, it does Follow instead\./ ) ).toBeVisible();
	expect( ( await StoredSync( page ) ).shortcuts.follow.code ).toBe( 'KeyF' );

	// The warning goes away with a different key
	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'KeyG' );

	await expect( page.locator( '.row-warning:visible' ) ).toHaveCount( 0 );
} );

test( 'shows the warning for stored shortcuts too', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: { code: 'Space', label: 'Space', ctrl: false, alt: false, shift: false, meta: false } } } ) } } );

	await expect( page.locator( '.row' ).getByText( 'Space is also the browser\'s shortcut to scroll down.', { exact: false } ) ).toBeVisible();

	// Its keycap shows it, and the others stay plain
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveClass( /\bwarned\b/ );
	await expect( KeyButton( page, 'Store' ) ).not.toHaveClass( /\bwarned\b/ );
} );

// Holding a key the way a real keyboard does: the first press, then repeats (Playwright marks a second
// keyboard.down of a key that's already down as a repeat), then the release. On a focused button, Space "clicks"
// it when released and Enter on each press, which used to start recording again once 500 ms had passed.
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

test( 'when the settings can\'t be read, a change isn\'t saved over them', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );

	await page.evaluate( () => window.__failReads = true );
	await page.locator( '#steam-store-pages' ).click( { force: true } );

	await expect( page.locator( '#status' ) ).toHaveText( /^Couldn't save/ );
	expect( await StoredSync( page ) ).toEqual( SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) );
} );

test( 'when a change can\'t be saved, the page shows what\'s really stored again', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );
	await expect( page.locator( '#steam-store-pages' ) ).toBeChecked();

	await page.evaluate( () => window.__failReads = true );
	await page.locator( '#steam-store-pages' ).click( { force: true } );

	await expect( page.locator( '#status' ) ).toHaveText( /^Couldn't save/ );
	await expect( page.locator( '#steam-store-pages' ) ).toBeChecked();

	// Same for a recorded key
	await KeyButton( page, 'Wishlist' ).click();
	await page.keyboard.press( 'KeyG' );
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );
} );

test( 'when the settings can\'t be read, the page says so on every tab and nothing can be changed until they can', async( { page } ) =>
{
	await page.addInitScript( () => window.__failReads = true );
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );

	const message = page.locator( '#unreadable' );
	await expect( message ).toHaveText( /^Couldn't read your settings/ );
	await expect( message ).toHaveAttribute( 'role', 'alert' );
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

test( '"Saved" isn\'t shown when nothing changed', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { ignore: null } } ) } } );

	// Turning off a shortcut that's already off: Backspace while recording it
	await KeyButton( page, 'Ignore' ).click();
	await page.keyboard.press( 'Backspace' );

	await expect( KeyButton( page, 'Ignore' ) ).toHaveText( 'Off' );
	await page.clock.runFor( 200 );

	// Checked once, not retried: a "Saved" would clear itself after 3 seconds and pass a retrying check
	expect( await page.locator( '#status' ).textContent() ).toBe( '' );
} );

// Shortcuts that come in through sync, or from an older version, skip the recorder, so the rows check them too

test( 'a stored shortcut the browser keeps for itself says it won\'t work', async( { page } ) =>
{
	// The test browser runs on this computer, so Cmd on a Mac and Ctrl elsewhere
	const mac = process.platform === 'darwin';
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { follow: Key( 'T', mac ? { meta: true } : { ctrl: true } ) } } ) } } );

	await expect( Row( page, 'Follow' ).locator( '.row-error' ) ).toHaveText( /is the browser's shortcut to open a new tab, and browsers don't let extensions use it/ );

	// Not the "it does Follow instead" warning, which isn't true for a key the page never gets
	await expect( page.locator( '.row-warning:visible' ) ).toHaveCount( 0 );
} );

test( 'a Cmd shortcut synced from a Mac gets a warning on Windows and Linux, and is kept', async( { page } ) =>
{
	test.skip( process.platform === 'darwin', 'Cmd shortcuts are fine on a Mac' );

	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { follow: Key( 'K', { meta: true } ) } } ) } } );

	await expect( Row( page, 'Follow' ).locator( '.row-warning' ) ).toHaveText( /uses the Windows key \(Cmd on a Mac\), which usually doesn't reach the browser here/ );
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'Win + K' );
	expect( await StoredSync( page ) ).toMatchObject( { shortcuts: { follow: { code: 'KeyK', meta: true } } } );
} );

test( 'two actions on one key: only the one that loses gets a note, naming the one that wins', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { ignore: Key( 'W' ) } } ) } } );

	await expect( Row( page, 'Ignore' ).locator( '.row-error' ) ).toHaveText( 'W is already used by Wishlist. Pick another key.' );
	await expect( Row( page, 'Wishlist' ).locator( '.row-error' ) ).toBeHidden();

	// Fixing it clears the note
	await KeyButton( page, 'Ignore' ).click();
	await page.keyboard.press( 'KeyR' );

	await expect( page.locator( '.row-error:visible' ) ).toHaveCount( 0 );
} );

// Escape, Delete and the rest of the recorder's keys are checked in key-recorder.spec.js; this checks the page saves
test( 'Backspace while recording turns a shortcut off, and that is saved', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'Backspace' );
	await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'Off' );
	expect( ( await StoredSync( page ) ).shortcuts.follow ).toBeNull();
} );

test( 'the switches are saved', async( { page } ) =>
{
	await OpenOptionsPage( page );

	await page.locator( '#store-in-background' ).uncheck();
	await page.locator( '#steam-store-pages' ).uncheck();

	await expect.poll( () => StoredSync( page ) ).toMatchObject( { storeInBackground: false, steamStorePages: false } );
} );

test( '"Change the cooldown" shows a slider whose number follows it, and turning it off hides it but keeps your pick', async( { page } ) =>
{
	await OpenOptionsPage( page );

	const toggle = page.getByRole( 'switch', { name: /Change the cooldown/ } );
	const slider = page.getByRole( 'slider', { name: 'Cooldown' } );
	const shown = page.locator( '#cooldown-value' );

	await expect( toggle ).not.toBeChecked();
	await expect( slider ).toBeHidden();

	// The notes' numbers come from shared.js
	await expect( toggle ).toHaveAccessibleDescription( /While this is off, it's 0\.5 seconds\./ );

	await toggle.check();
	await expect( slider ).toBeVisible();
	await expect( slider ).toHaveValue( '500' );
	await expect( shown ).toHaveText( '0.5 seconds' );
	await expect( slider ).toHaveAttribute( 'min', '250' );
	await expect( slider ).toHaveAttribute( 'max', '2000' );
	await expect( slider ).toHaveAccessibleDescription( /own 1-second cooldown/ );

	// Screen readers hear the slider's own value text, so the number next to it is hidden from them
	await expect( shown ).toHaveAttribute( 'aria-hidden', 'true' );

	await slider.fill( '1000' );
	await expect( shown ).toHaveText( '1 second' );
	await expect.poll( () => StoredSync( page ) ).toMatchObject( { customCooldown: true, steamCooldownMs: 1000 } );

	await toggle.uncheck();
	await expect( slider ).toBeHidden();
	await expect.poll( () => StoredSync( page ) ).toMatchObject( { customCooldown: false, steamCooldownMs: 1000 } );
} );

test( 'a run of arrow presses on the slider is saved once, a moment after the last one, with one "Saved"', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { customCooldown: true } ) } } );

	const slider = page.getByRole( 'slider' );
	const writes = await page.evaluate( () => window.__writes );
	await slider.focus();
	await page.keyboard.press( 'ArrowRight' );
	await page.keyboard.press( 'ArrowRight' );
	await page.keyboard.press( 'ArrowRight' );

	await expect( page.locator( '#cooldown-value' ) ).toHaveText( '0.65 seconds' );
	await expect( slider ).toHaveAttribute( 'aria-valuetext', '0.65 seconds' );
	expect( ( await StoredSync( page ) ).steamCooldownMs ).toBe( 500 );

	await page.clock.runFor( 500 );
	await expect.poll( () => StoredSync( page ) ).toMatchObject( { steamCooldownMs: 650 } );
	await expect( page.locator( '#status' ) ).toHaveText( 'Saved' );
	expect( await page.evaluate( () => window.__writes ) ).toBe( writes + 1 );
} );

test( 'moving away from the slider saves it straight away', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { customCooldown: true } ) } } );

	await page.getByRole( 'slider' ).focus();
	await page.keyboard.press( 'ArrowLeft' );
	await page.keyboard.press( 'Tab' );

	await expect.poll( () => StoredSync( page ) ).toMatchObject( { steamCooldownMs: 450 } );
} );

test( 'a stored cooldown shows on the slider, and the bug report details say whether it\'s used', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { customCooldown: true, steamCooldownMs: 1500 } ) } } );

	await expect( page.getByRole( 'slider' ) ).toHaveValue( '1500' );
	await expect( page.locator( '#cooldown-value' ) ).toHaveText( '1.5 seconds' );

	await page.getByRole( 'tab', { name: 'About' } ).click();
	await page.getByRole( 'button', { name: 'Copy details for a bug report' } ).click();
	await expect( page.getByRole( 'textbox', { name: 'Details for a bug report' } ) ).toHaveValue( /\n {2}customCooldown: on\n {2}steamCooldownMs: 1500\n/ );
} );

test( 'turning sync off keeps the settings, in this browser only', async( { page } ) =>
{
	const settings = SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } );
	await OpenOptionsPage( page, { sync: { settings } } );

	await page.locator( '#sync-settings' ).uncheck();

	await expect.poll( () => StoredLocal( page ) ).toMatchObject( { syncSettings: false, settings: { shortcuts: { wishlist: { code: 'KeyZ' } } } } );
	await expect( page.getByText( 'Sync turned off' ) ).toBeVisible();

	// Changes now go to local storage, and the synced copy stays as it was for other browsers
	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'KeyG' );

	await expect.poll( async() => ( await StoredLocal( page ) ).settings.shortcuts.follow.code ).toBe( 'KeyG' );
	expect( ( await StoredSync( page ) ).shortcuts.follow.code ).toBe( 'KeyE' );
} );

test.describe( 'turning sync back on when the synced settings differ', () =>
{
	// This browser has Z for Wishlist, the synced settings have X
	const storage = {
		local: { syncSettings: false, settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) },
		sync: { settings: SettingsWith( { shortcuts: { wishlist: Key( 'X' ) } } ) },
	};

	test( 'asks first, and changes nothing until you choose', async( { page } ) =>
	{
		await OpenOptionsPage( page, storage );
		await page.locator( '#sync-settings' ).check();

		await expect( page.getByText( 'Your synced settings are different from this browser\'s' ) ).toBeVisible();
		await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );
		expect( ( await StoredLocal( page ) ).syncSettings ).toBe( false );
		expect( ( await StoredSync( page ) ).shortcuts.wishlist.code ).toBe( 'KeyX' );
	} );

	test( '"Use this browser\'s" uploads this browser\'s settings', async( { page } ) =>
	{
		await OpenOptionsPage( page, storage );
		await page.locator( '#sync-settings' ).check();
		await page.getByRole( 'button', { name: 'Use this browser\'s' } ).click();

		await expect( page.locator( '#sync-choice' ) ).toBeHidden();
		await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );
		await expect.poll( async() => ( await StoredSync( page ) ).shortcuts.wishlist.code ).toBe( 'KeyZ' );
		expect( ( await StoredLocal( page ) ).syncSettings ).toBe( true );
	} );

	test( '"Use synced" switches this browser to the synced settings', async( { page } ) =>
	{
		await OpenOptionsPage( page, storage );
		await page.locator( '#sync-settings' ).check();
		await page.getByRole( 'button', { name: 'Use synced' } ).click();

		await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'X' );
		await expect( page.locator( '#sync-settings' ) ).toBeChecked();

		// The question is gone, so keyboard focus goes back to the switch
		await expect( page.locator( '#sync-settings' ) ).toBeFocused();
		expect( ( await StoredSync( page ) ).shortcuts.wishlist.code ).toBe( 'KeyX' );
		expect( ( await StoredLocal( page ) ).syncSettings ).toBe( true );
	} );

	test( 'switching it off again while it asks leaves sync off', async( { page } ) =>
	{
		await OpenOptionsPage( page, storage );
		await page.locator( '#sync-settings' ).check();
		await page.locator( '#sync-settings' ).uncheck();

		await expect( page.locator( '#sync-choice' ) ).toBeHidden();
		expect( ( await StoredLocal( page ) ).syncSettings ).toBe( false );
		expect( ( await StoredSync( page ) ).shortcuts.wishlist.code ).toBe( 'KeyX' );
	} );
} );

test( 'turning sync back on doesn\'t ask when only the key labels differ (another keyboard layout)', async( { page } ) =>
{
	// The same physical key, labelled by a German layout here and an English one in the synced settings
	const Quote = ( label ) => ( { code: 'Quote', label, ctrl: false, alt: false, shift: false, meta: false } );
	const local = { syncSettings: false, settings: SettingsWith( { shortcuts: { wishlist: Quote( 'Ä' ) } } ) };
	const sync = { settings: SettingsWith( { shortcuts: { wishlist: Quote( '\'' ) } } ) };
	await OpenOptionsPage( page, { local, sync } );

	await page.locator( '#sync-settings' ).check();

	await expect( page.getByText( 'Sync turned on' ) ).toBeVisible();
	await expect( page.locator( '#sync-choice' ) ).toBeHidden();
} );

test( 'turning sync back on doesn\'t ask when the synced settings are the same', async( { page } ) =>
{
	const settings = SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } );
	await OpenOptionsPage( page, { local: { syncSettings: false, settings }, sync: { settings } } );

	await page.locator( '#sync-settings' ).check();

	await expect( page.getByText( 'Sync turned on' ) ).toBeVisible();
	await expect( page.locator( '#sync-choice' ) ).toBeHidden();
	expect( ( await StoredLocal( page ) ).syncSettings ).toBe( true );
} );

test( 'turning sync back on uploads this browser\'s settings when nothing is synced yet', async( { page } ) =>
{
	const local = { syncSettings: false, settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) };
	await OpenOptionsPage( page, { local } );

	await expect( page.locator( '#sync-settings' ) ).not.toBeChecked();
	await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );

	await page.locator( '#sync-settings' ).check();

	await expect.poll( async() => ( await StoredSync( page ) )?.shortcuts.wishlist.code ).toBe( 'KeyZ' );
} );

test( 'reset asks for a second click, then restores the defaults', async( { page } ) =>
{
	await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { store: Key( 'Z' ) }, steamStorePages: false } ) } } );

	const reset = page.locator( '#reset' );
	await reset.click();

	// The first click only asks
	await expect( reset ).toHaveText( 'Click again to reset' );
	await expect( KeyButton( page, 'Store' ) ).toHaveText( 'Z' );

	await reset.click();

	await expect( reset ).toHaveText( 'Reset to defaults' );
	await expect( KeyButton( page, 'Store' ) ).toHaveText( 'Q' );
	await expect( page.locator( '#steam-store-pages' ) ).toBeChecked();
	await expect.poll( async() => ( await StoredSync( page ) ).shortcuts.store.code ).toBe( 'KeyQ' );
} );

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

	await expect( key ).toHaveClass( /recording/ );
	expect( await key.evaluate( ( el ) => getComputedStyle( el ).backgroundImage ) ).toMatch( /linear-gradient\(to right/ );
	expect( await key.evaluate( ( el ) => getComputedStyle( el ).fontFamily ) ).toMatch( /monospace/ );
} );
