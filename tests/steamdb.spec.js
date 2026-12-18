// @ts-check
'use strict';

const { test, expect } = require( '@playwright/test' );
const { OpenWithContentScript, Key, SettingsWith, KeyResults, FLASH, PAST_COOLDOWN_MS, POPUP_WAIT_MS, SettingsDelivered, FLASH_MS, Clicks, KeysSeenByPage, SentMessages } = require( './helpers' );
const { SteamDbPage } = require( './pages/steamdb' );

/** How many times the settings have been read and handed over so far */
const SettingsReads = ( page ) => page.evaluate( () => window.__settingsReads );

const URL = 'https://steamdb.info/charts/';

test.describe( 'steamdb.info popup with the SteamDB extension', () =>
{
	test.beforeEach( async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage() } );
	} );

	test( 'Q opens the store page in a background tab', async( { page } ) =>
	{
		await page.keyboard.press( 'KeyQ' );

		expect( await SentMessages( page ) ).toEqual( [
			{ type: 'open-store', url: 'https://store.steampowered.com/app/730/', background: true },
		] );
		expect( ( await Clicks( page ) ).navStore ).toBe( 0 );
	} );

	// A page can fire its own key events, but only a key you pressed counts
	test( 'a key event made by the page does nothing', async( { page } ) =>
	{
		await page.evaluate( () => document.dispatchEvent( new KeyboardEvent( 'keydown', { code: 'KeyQ', key: 'q', bubbles: true } ) ) );
		await page.evaluate( () => document.dispatchEvent( new KeyboardEvent( 'keydown', { code: 'KeyW', key: 'w', bubbles: true } ) ) );

		expect( await SentMessages( page ) ).toEqual( [] );
		expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );

		// The same keys pressed for real still work
		await page.keyboard.press( 'KeyW' );
		expect( ( await Clicks( page ) ).wishlist ).toBe( 1 );
	} );

	// A failed read hands back the factory defaults, which aren't yours: the Wishlist key you turned off must not come back
	test( 'when the settings can\'t be read, the keys are left alone instead of using the defaults', async( { page } ) =>
	{
		const failed = page.waitForEvent( 'console', ( message ) => message.text().includes( 'Failed to load settings' ) );

		await page.evaluate( ( settings ) =>
		{
			window.__failReads = true;
			return window.browser.storage.sync.set( { settings } );
		}, SettingsWith( { shortcuts: { wishlist: null } } ) );
		await failed;

		await page.keyboard.press( 'KeyW' );
		await page.keyboard.press( 'KeyQ' );

		expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );
		expect( await SentMessages( page ) ).toEqual( [] );

		// Once a read works again, your settings are back: Wishlist is still off, and Store works
		const reads = await SettingsReads( page );
		await page.evaluate( () => { window.__failReads = false; return window.browser.storage.sync.set( { settings: { ...window.__storage.sync.settings, storeInBackground: false } } ); } );
		await SettingsDelivered( page, reads );
		await page.keyboard.press( 'KeyW' );
		await page.keyboard.press( 'KeyQ' );

		expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );
		expect( await SentMessages( page ) ).toEqual( [ { type: 'open-store', url: 'https://store.steampowered.com/app/730/', background: false } ] );
	} );

	test( 'W, E and R press Wishlist, Follow and Ignore', async( { page } ) =>
	{
		// They share a cooldown, so skip ahead between presses (the page's clock is a pretend one)
		await page.keyboard.press( 'KeyW' );
		await page.clock.runFor( PAST_COOLDOWN_MS );
		await page.keyboard.press( 'KeyE' );
		await page.clock.runFor( PAST_COOLDOWN_MS );
		await page.keyboard.press( 'KeyR' );

		expect( await Clicks( page ) ).toMatchObject( { wishlist: 1, follow: 1, ignore: 1 } );
		expect( await KeysSeenByPage( page ) ).toEqual( [] );
	} );

	// Which actions share a cooldown is checked in key-press.node.spec.js. This checks a press in the cooldown really does nothing.
	test( 'Store has its own cooldown, so a double press opens one tab', async( { page } ) =>
	{
		await page.keyboard.press( 'KeyW' );
		await page.keyboard.press( 'KeyQ' );
		await page.keyboard.press( 'KeyQ' );

		expect( await SentMessages( page ) ).toHaveLength( 1 );
		expect( ( await Clicks( page ) ).wishlist ).toBe( 1 );
	} );

	test( 'a quick double press doesn\'t leave the highlight stuck on the button', async( { page } ) =>
	{
		const wishlist = page.locator( '.hover-buttons button', { hasText: 'Wishlist' } );

		await page.keyboard.press( 'KeyW' );
		await page.clock.runFor( 100 );
		await page.keyboard.press( 'KeyW' );

		await page.clock.runFor( FLASH_MS );
		await expect( wishlist ).toHaveCSS( 'outline-style', 'none' );
	} );

	test( 'the flash is a 3px ring inside the button with a dark edge, and the button\'s own look comes back after it', async( { page } ) =>
	{
		const wishlist = page.locator( '.hover-buttons button', { hasText: 'Wishlist' } );
		await wishlist.evaluate( ( el ) => { el.style.outline = '1px dotted rgb(1, 2, 3)'; el.style.outlineOffset = '-3px'; el.style.boxShadow = '0 0 0 5px rgb(4, 5, 6)'; } );

		// The pretend clock stands still, so the flash stays on while it's checked
		await page.clock.pauseAt( await page.evaluate( () => Date.now() + 2000 ) );
		await page.keyboard.press( 'KeyW' );
		await expect( wishlist ).toHaveCSS( 'outline-color', FLASH.done );
		await expect( wishlist ).toHaveCSS( 'outline-style', 'solid' );
		await expect( wishlist ).toHaveCSS( 'outline-width', '3px' );
		await expect( wishlist ).toHaveCSS( 'outline-offset', '-3px' );
		await expect( wishlist ).toHaveCSS( 'box-shadow', 'rgb(0, 0, 0) 0px 0px 0px 1px' );

		// A second flash before the first ends still puts back the button's own, not the first flash's
		await page.clock.runFor( 100 );
		await page.keyboard.press( 'KeyW' );
		await page.clock.runFor( FLASH_MS );
		await expect( wishlist ).toHaveCSS( 'outline-style', 'dotted' );
		await expect( wishlist ).toHaveCSS( 'outline-offset', '-3px' );
		await expect( wishlist ).toHaveCSS( 'box-shadow', 'rgb(4, 5, 6) 0px 0px 0px 5px' );
	} );

	// A site's own stylesheet can say outline: none !important on its buttons
	test( 'the flash shows even when the page\'s own stylesheet turns outlines off with !important', async( { page } ) =>
	{
		await page.addStyleTag( { content: '.hover-buttons button { outline: none !important; box-shadow: none !important; }' } );
		await page.keyboard.press( 'KeyW' );

		const wishlist = page.locator( '.hover-buttons button', { hasText: 'Wishlist' } );
		await expect( wishlist ).toHaveCSS( 'outline-style', 'solid' );
		await expect( wishlist ).toHaveCSS( 'outline-width', '3px' );

		await page.clock.runFor( FLASH_MS );
		await expect( wishlist ).toHaveCSS( 'outline-style', 'none' );
	} );

	// steamdb.info redraws its popup after Wishlist, Follow or Ignore, and for a moment there's no popup at all.
	// What the 1.11.5 bug report showed: "store: no-target" in the same second as "wishlist: done".
	const Redraw = ( page ) => page.evaluate( () =>
	{
		const popup = document.querySelector( '.hover' );
		window.__popupHtml = popup.outerHTML;
		popup.remove();
	} );
	const DrawnAgain = ( page ) => page.evaluate( () => document.body.insertAdjacentHTML( 'beforeend', window.__popupHtml ) );

	test( 'Q right after W, while SteamDB is redrawing the popup, waits for it and then opens the store page', async( { page } ) =>
	{
		await page.keyboard.press( 'KeyW' );
		await Redraw( page );
		await page.keyboard.press( 'KeyQ' );

		await page.clock.runFor( 200 );
		expect( await SentMessages( page ) ).toEqual( [] );

		await DrawnAgain( page );
		await page.clock.runFor( 100 );

		expect( await SentMessages( page ) ).toEqual( [ { type: 'open-store', url: 'https://store.steampowered.com/app/730/', background: true } ] );
		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist done', 'store done' ] );

		// The key was meant for the popup, so the page never saw it
		expect( await KeysSeenByPage( page ) ).toEqual( [] );
	} );

	test( 'a popup that doesn\'t come back within a second: the key gives up with nothing under the mouse', async( { page } ) =>
	{
		await page.keyboard.press( 'KeyW' );
		await Redraw( page );
		await page.keyboard.press( 'KeyQ' );

		// Still waiting most of the way through the second, so nothing is recorded yet. Not right up to it: the
		// pretend clock also moves on by itself.
		await page.clock.runFor( POPUP_WAIT_MS - 200 );
		expect( await KeyResults( page ) ).toEqual( [ 'wishlist done' ] );

		await page.clock.runFor( 300 );
		await DrawnAgain( page );
		await page.clock.runFor( 100 );

		expect( await SentMessages( page ) ).toEqual( [] );
		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist done', 'store no-target' ] );

		// It was kept from the page while waiting, and the page doesn't get it back
		expect( await KeysSeenByPage( page ) ).toEqual( [] );
	} );

	test( 'with no popup for over a second, keys on SteamDB go to the page again straight away', async( { page } ) =>
	{
		await page.keyboard.press( 'KeyW' );
		await Redraw( page );
		await page.clock.runFor( POPUP_WAIT_MS + 100 );
		await page.keyboard.press( 'KeyQ' );

		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist done', 'store no-target' ] );
		expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyQ' ] );
	} );

	test( 'keys are ignored while typing in a text field', async( { page } ) =>
	{
		await page.locator( '#search' ).focus();
		await page.keyboard.type( 'qwerg' );

		expect( await page.locator( '#search' ).inputValue() ).toBe( 'qwerg' );

		// Recorded, so a report shows "typing" as the reason, but a run of typing is one record (the first shortcut key),
		// written once: the letters after it don't touch storage at all. G isn't a shortcut, so it isn't recorded.
		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'store typing' ] );
		expect( await page.evaluate( () => window.__writes ) ).toBe( 1 );
		expect( await Clicks( page ) ).toMatchObject( { wishlist: 0, follow: 0, ignore: 0 } );
		expect( await SentMessages( page ) ).toEqual( [] );
	} );

	// SteamDB's filters are checkboxes, and clicking one leaves focus on it. That used to block every shortcut.
	test( 'a focused checkbox or button doesn\'t block shortcuts, only text boxes do', async( { page } ) =>
	{
		await page.evaluate( () =>
		{
			document.querySelector( 'main' ).insertAdjacentHTML( 'beforeend', '<label><input type="checkbox" id="filter"> Free to play</label><button id="apply">Apply</button>' );
		} );

		await page.locator( '#filter' ).focus();
		await page.keyboard.press( 'KeyW' );
		expect( ( await Clicks( page ) ).wishlist ).toBe( 1 );

		await page.locator( '#apply' ).focus();
		await page.clock.runFor( PAST_COOLDOWN_MS );
		await page.keyboard.press( 'KeyE' );
		expect( ( await Clicks( page ) ).follow ).toBe( 1 );
	} );

	test( 'keys are ignored in any editable area, also plaintext-only ones and the elements inside them', async( { page } ) =>
	{
		await page.evaluate( () => document.body.insertAdjacentHTML( 'beforeend',
			'<div id="plain" contenteditable="plaintext-only">x</div><div contenteditable><p id="inner" tabindex="0">y</p></div>' ) );

		for( const id of [ 'plain', 'inner' ] )
		{
			await page.locator( `#${id}` ).focus();
			await page.keyboard.press( 'KeyW' );
		}

		expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );
	} );

	// To the page's scripts a key typed in a shadow root is aimed at the host, not the box, so the box has to be found
	// through the event's real path
	test( 'typing in a text box inside a shadow root is left to the page too', async( { page } ) =>
	{
		await page.evaluate( () =>
		{
			const host = document.createElement( 'div' );
			document.body.append( host );
			host.attachShadow( { mode: 'open' } ).innerHTML = '<input id="inside">';
		} );

		await page.locator( '#inside' ).focus();
		await page.keyboard.type( 'wq' );

		expect( await page.locator( '#inside' ).inputValue() ).toBe( 'wq' );
		expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );
		expect( await SentMessages( page ) ).toEqual( [] );
	} );

	test( 'T (Steam game pages only) is left alone', async( { page } ) =>
	{
		await page.keyboard.press( 'KeyT' );

		expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyT' ] );
	} );

	test( 'other keys and key combinations are left alone', async( { page } ) =>
	{
		await page.keyboard.press( 'KeyX' );
		await page.keyboard.press( 'Shift+KeyQ' );

		// The page also sees Shift itself go down; only the letters matter here
		const letters = ( await KeysSeenByPage( page ) ).filter( ( code ) => code.startsWith( 'Key' ) );
		expect( letters ).toEqual( [ 'KeyX', 'KeyQ' ] );
		expect( await SentMessages( page ) ).toEqual( [] );
	} );
} );

test.describe( 'steamdb.info popup without the SteamDB extension', () =>
{
	test.beforeEach( async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage( { popup: 'store-only' } ) } );
	} );

	test( 'Q still opens the store page', async( { page } ) =>
	{
		await page.keyboard.press( 'KeyQ' );

		expect( await SentMessages( page ) ).toHaveLength( 1 );
	} );

	test( 'W, E and R are left alone for the page', async( { page } ) =>
	{
		// The pretend clock stands still, so the flash stays on while it's checked
		await page.clock.pauseAt( await page.evaluate( () => Date.now() + 200 ) );
		await page.keyboard.press( 'KeyW' );
		await page.keyboard.press( 'KeyE' );
		await page.keyboard.press( 'KeyR' );

		expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyW', 'KeyE', 'KeyR' ] );

		// The Store button flashes amber, and the bug report details say why
		await expect( page.locator( '.hover-buttons a', { hasText: 'Store' } ) ).toHaveCSS( 'outline-color', FLASH.nothingDone );
		// Dashed, so that where colours are replaced (Windows high contrast) it still differs from the solid "it worked"
		await expect( page.locator( '.hover-buttons a', { hasText: 'Store' } ) ).toHaveCSS( 'outline-style', 'dashed' );
		// One entry per key, so the bug report says which keys were tried
		await expect.poll( () => KeyResults( page ) ).toEqual( [ 'wishlist not-here', 'follow not-here', 'ignore not-here' ] );
	} );
} );

test.describe( 'when no popup is open', () =>
{
	for( const [ name, options ] of /** @type {const} */ ( [
		[ 'no popup on the page', { popup: 'none' } ],
		[ 'popup is hidden', { hidden: true } ],
		[ 'popup without the screenshot hint or other buttons', { popup: 'store-only', hint: false } ],
	] ) )
	{
		test( `nothing happens: ${name}`, async( { page } ) =>
		{
			await OpenWithContentScript( page, { url: URL, html: SteamDbPage( options ) } );
			await page.keyboard.press( 'KeyQ' );
			await page.keyboard.press( 'KeyW' );

			expect( await SentMessages( page ) ).toEqual( [] );
			expect( await Clicks( page ) ).toMatchObject( { wishlist: 0, navStore: 0 } );
			expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyQ', 'KeyW' ] );
		} );
	}
} );

test.describe( 'settings', () =>
{
	// Shift + J, since no browser or system keeps it for itself (Ctrl + Shift + Q quits Firefox on Windows, say)
	test( 'custom shortcuts replace the defaults', async( { page } ) =>
	{
		const settings = SettingsWith( { shortcuts: { wishlist: Key( 'J', { shift: true } ) } } );
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage(), storage: { sync: { settings } } } );

		await page.keyboard.press( 'KeyW' );
		expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );

		await page.keyboard.press( 'Shift+KeyJ' );
		expect( ( await Clicks( page ) ).wishlist ).toBe( 1 );
	} );

	test( 'a shortcut can be turned off', async( { page } ) =>
	{
		const settings = SettingsWith( { shortcuts: { follow: null } } );
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage(), storage: { sync: { settings } } } );

		await page.keyboard.press( 'KeyE' );

		expect( ( await Clicks( page ) ).follow ).toBe( 0 );
		expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyE' ] );
	} );

	// Versions before 1.5.4 let you save Shift + Tab. It's still stored, but the rulebook refuses it, so it does nothing
	test( 'a refused shortcut does nothing: a stored Shift + Tab still moves focus back', async( { page } ) =>
	{
		const settings = SettingsWith( { shortcuts: { store: { code: 'Tab', label: 'Tab', ctrl: false, alt: false, shift: true, meta: false } } } );
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage(), storage: { sync: { settings } } } );

		await page.keyboard.press( 'Shift+Tab' );

		expect( await SentMessages( page ) ).toEqual( [] );
		expect( await KeysSeenByPage( page ) ).toEqual( [ 'ShiftLeft', 'Tab' ] );
	} );

	test( 'the store page can open in the foreground', async( { page } ) =>
	{
		const settings = SettingsWith( { storeInBackground: false } );
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage(), storage: { sync: { settings } } } );

		await page.keyboard.press( 'KeyQ' );

		expect( ( await SentMessages( page ) )[ 0 ].background ).toBe( false );
	} );

	test( 'settings are read from local storage when sync is off', async( { page } ) =>
	{
		const local = { syncSettings: false, settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) };
		const sync = { settings: SettingsWith( { shortcuts: { wishlist: Key( 'X' ) } } ) };
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage(), storage: { sync, local } } );

		await page.keyboard.press( 'KeyZ' );

		expect( ( await Clicks( page ) ).wishlist ).toBe( 1 );
	} );

	test( 'changed settings apply without reloading the page', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage() } );

		const settings = SettingsWith( { shortcuts: { ignore: Key( 'G' ) } } );
		const before = await SettingsReads( page );
		await page.evaluate( ( value ) => window.browser.storage.sync.set( { settings: value } ), settings );
		await SettingsDelivered( page, before );
		await page.keyboard.press( 'KeyG' );

		expect( ( await Clicks( page ) ).ignore ).toBe( 1 );
	} );

	// The old copy in a tab that was open while the extension updated can't reach the extension any more. background.js
	// adds the new copy, which takes over, so the old one leaves every key alone (tests/extension.spec.js has both).
	test( 'after the extension updates, the old copy in an open tab leaves the keys alone', async( { page } ) =>
	{
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage(), storage: { contextInvalidated: true } } );
		await page.evaluate( () => window.open = ( url ) => { window.__opened = url; } );

		await page.keyboard.press( 'KeyQ' );
		await page.keyboard.press( 'KeyW' );

		expect( await page.evaluate( () => window.__opened ) ).toBeUndefined();
		expect( ( await Clicks( page ) ).wishlist ).toBe( 0 );
		expect( await KeysSeenByPage( page ) ).toEqual( [ 'KeyQ', 'KeyW' ] );
	} );

	// What a broken stored value becomes is tested in settings-store.node.spec.js. This checks the page still works on it.
	test( 'a broken stored shortcut keeps its default', async( { page } ) =>
	{
		const settings = SettingsWith( { shortcuts: { wishlist: { code: 'KeyZ' } } } );
		await OpenWithContentScript( page, { url: URL, html: SteamDbPage(), storage: { sync: { settings } } } );

		await page.keyboard.press( 'KeyW' );

		expect( ( await Clicks( page ) ).wishlist ).toBe( 1 );
	} );
} );
