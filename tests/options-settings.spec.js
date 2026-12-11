// @ts-check
'use strict';

// The settings page's switches, cooldown slider, sync and Reset in a real page. What each one decides is tested in Node
// (settings-page.node.spec.js, settings-store.node.spec.js); these check the page wires it up and storage ends up right.

const { test, expect } = require( '@playwright/test' );
const { OpenOptionsPage, Key, SettingsWith, NARROW, SLIDER_SAVE_MS } = require( './helpers' );
const { StoredSync, StoredLocal, Row, KeyButton } = require( './options-page' );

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

	// The slider saves once it's been still for a moment: skip ahead instead of waiting for it
	await page.clock.runFor( SLIDER_SAVE_MS );
	await expect.poll( () => StoredSync( page ) ).toMatchObject( { customCooldown: true, steamCooldownMs: 1000 } );

	await toggle.uncheck();
	await expect( slider ).toBeHidden();
	await expect.poll( () => StoredSync( page ) ).toMatchObject( { customCooldown: false, steamCooldownMs: 1000 } );
} );

test( 'a run of arrow presses on the slider is saved once, a moment after the last one, with one "Saved", and moving away saves it at once', async( { page } ) =>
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

	await page.clock.runFor( SLIDER_SAVE_MS );
	await expect.poll( () => StoredSync( page ) ).toMatchObject( { steamCooldownMs: 650 } );
	await expect( page.locator( '#status' ) ).toHaveText( 'Saved' );
	expect( await page.evaluate( () => window.__writes ) ).toBe( writes + 1 );

	// Moving away from the slider saves straight away, without waiting for the timer
	await page.keyboard.press( 'ArrowLeft' );
	await page.keyboard.press( 'Tab' );
	await expect.poll( () => StoredSync( page ) ).toMatchObject( { steamCooldownMs: 600 } );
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
	await expect( page.locator( '#status' ) ).toHaveText( /^Sync turned off/ );

	// Changes now go to local storage, and the synced copy stays as it was for other browsers
	await KeyButton( page, 'Follow' ).click();
	await page.keyboard.press( 'KeyG' );

	await expect.poll( async() => ( await StoredLocal( page ) ).settings.shortcuts.follow.code ).toBe( 'KeyG' );
	expect( ( await StoredSync( page ) ).shortcuts.follow.code ).toBe( 'KeyE' );
} );

test.describe( 'turning sync back on when the synced settings differ (the store and the page model have the rest of the cases)', () =>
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

		await expect( page.locator( '#sync-choice' ) ).toBeVisible();
		await expect( page.locator( '#sync-choice-text' ) ).toHaveText( /^Your synced settings are different from this browser's/ );
		await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );
		expect( ( await StoredLocal( page ) ).syncSettings ).toBe( false );
		expect( ( await StoredSync( page ) ).shortcuts.wishlist.code ).toBe( 'KeyX' );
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

	test( 'a double click on an answer is one change', async( { page } ) =>
	{
		await OpenOptionsPage( page, storage );
		await page.locator( '#sync-settings' ).check();
		await page.getByRole( 'button', { name: 'Use synced' } ).dblclick();

		await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'X' );
		await expect( page.locator( '#status' ) ).toHaveText( 'Sync turned on, using the synced settings' );
	} );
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

// Held Enter on a focused button clicks it once per repeat. Playwright marks a second keyboard.down of a key that's
// already down as a repeat, the way a real keyboard sends them.
test.describe( 'holding Enter', () =>
{
	test( 'on Reset, the repeats aren\'t the second click; letting go and pressing again is', async( { page } ) =>
	{
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { store: Key( 'Z' ) } } ) } } );

		const reset = page.locator( '#reset' );
		await reset.focus();
		await page.keyboard.down( 'Enter' );
		await page.keyboard.down( 'Enter' );
		await page.keyboard.down( 'Enter' );
		await page.keyboard.up( 'Enter' );

		await expect( reset ).toHaveText( 'Click again to reset' );
		await expect( KeyButton( page, 'Store' ) ).toHaveText( 'Z' );
		expect( ( await StoredSync( page ) ).shortcuts.store.code ).toBe( 'KeyZ' );

		await page.keyboard.press( 'Enter' );
		await expect( KeyButton( page, 'Store' ) ).toHaveText( 'Q' );
		await expect.poll( async() => ( await StoredSync( page ) ).shortcuts.store.code ).toBe( 'KeyQ' );
	} );

	test( 'on a key, it starts recording but the repeats aren\'t recorded', async( { page } ) =>
	{
		await OpenOptionsPage( page );

		await KeyButton( page, 'Follow' ).focus();
		await page.keyboard.down( 'Enter' );
		await page.clock.runFor( 600 );
		await page.keyboard.down( 'Enter' );
		await page.keyboard.down( 'Enter' );
		await page.keyboard.up( 'Enter' );

		// Still waiting for the key you meant, with its prompt still on the status line
		await expect( KeyButton( page, 'Follow' ) ).toHaveClass( /recording/ );
		await page.clock.runFor( 5000 );
		await expect( page.locator( '#status' ) ).toHaveText( 'Press the new shortcut for Follow, or Esc or Tab to cancel' );

		await page.keyboard.press( 'KeyG' );
		await expect( KeyButton( page, 'Follow' ) ).toHaveText( 'G' );
		expect( ( await StoredSync( page ) ).shortcuts.follow.code ).toBe( 'KeyG' );
	} );
} );

// Written again on every key press, the alert may be read out again each time
test( 'the unreadable alert and Reset\'s text are only written when they change', async( { page } ) =>
{
	await page.addInitScript( () => window.__failReads = true );
	await OpenOptionsPage( page );
	await expect( page.locator( '#unreadable-text' ) ).toHaveText( /^Couldn't read your settings/ );

	await page.evaluate( () =>
	{
		window.rewrites = 0;
		const observer = new MutationObserver( ( records ) => window.rewrites += records.length );
		observer.observe( document.getElementById( 'unreadable-text' ), { childList: true, characterData: true, subtree: true } );
		observer.observe( document.getElementById( 'reset' ), { childList: true, characterData: true, subtree: true } );
	} );

	await page.keyboard.press( 'KeyA' );
	await page.keyboard.press( 'Tab' );
	await page.mouse.click( 5, 5 );
	expect( await page.evaluate( () => window.rewrites ) ).toBe( 0 );
} );

test.describe( 'a new install waiting for its synced settings', () =>
{
	test( 'the switch is on with a note, a change stays in this browser, and the note goes once the synced settings arrive', async( { page } ) =>
	{
		await OpenOptionsPage( page, { local: { syncWaitSince: Date.now() } } );

		const note = page.locator( '#sync-waiting-note' );
		await expect( page.locator( '#sync-settings' ) ).toBeChecked();
		await expect( note ).toBeVisible();
		await expect( note ).toHaveText( 'Waiting for your synced settings to arrive. Until they do, changes you make stay in this browser.' );
		await expect( page.locator( '#sync-settings' ) ).toHaveAccessibleDescription( /Waiting for your synced settings to arrive/ );

		await page.locator( '#steam-store-pages' ).uncheck();
		await expect.poll( async() => ( await StoredLocal( page ) ).settings?.steamStorePages ).toBe( false );
		expect( await StoredSync( page ) ).toBeUndefined();

		// Arriving the same as this browser's: no question, the note goes
		await page.evaluate( ( synced ) => browser.storage.sync.set( { settings: synced } ), SettingsWith( { steamStorePages: false } ) );
		await expect( note ).toBeHidden();
		await expect( page.locator( '#sync-choice' ) ).toBeHidden();
	} );

	test( 'synced settings that arrive different bring up the question, and "Use synced" takes them', async( { page } ) =>
	{
		await OpenOptionsPage( page, { local: { syncWaitSince: Date.now(), settings: SettingsWith( { shortcuts: { wishlist: Key( 'Z' ) } } ) } } );
		await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );

		await page.evaluate( ( synced ) => browser.storage.sync.set( { settings: synced } ), SettingsWith( { shortcuts: { wishlist: Key( 'X' ) } } ) );
		await expect( page.locator( '#sync-choice' ) ).toBeVisible();
		await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'Z' );

		await page.getByRole( 'button', { name: 'Use synced' } ).click();
		await expect( KeyButton( page, 'Wishlist' ) ).toHaveText( 'X' );
		await expect( page.locator( '#sync-choice' ) ).toBeHidden();
		await expect( page.locator( '#sync-waiting-note' ) ).toBeHidden();
		await expect( page.locator( '#sync-settings' ) ).toBeChecked();
	} );
} );

// What the eye sees, which only a real page can show: the computed styles of the rough edges fixed in 1.11.11
test.describe( 'how the rows and switches look', () =>
{
	test( 'the cooldown switch and its slider light up as one block, with the group painting it and not the switch twice', async( { page } ) =>
	{
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { customCooldown: true } ) } } );

		await page.locator( '.toggle-group .toggle' ).hover();

		const Background = ( selector ) => page.locator( selector ).evaluate( ( element ) => getComputedStyle( element ).backgroundColor );

		expect( await Background( '.toggle-group' ) ).not.toBe( 'rgba(0, 0, 0, 0)' );
		expect( await Background( '.toggle-group .toggle' ) ).toBe( 'rgba(0, 0, 0, 0)' );

		// A plain switch still lights up under the mouse
		await page.locator( '#store-in-background' ).locator( 'xpath=ancestor::label' ).hover();
		expect( await Background( 'label.toggle:hover:not(.toggle-group *)' ) ).not.toBe( 'rgba(0, 0, 0, 0)' );
	} );

	test( 'a refusal and a warning sit the same distance under their row, and each starts with a sign, so colour isn\'t the only cue', async( { page } ) =>
	{
		await OpenOptionsPage( page );

		const looks = await page.evaluate( () =>
		{
			const row = document.querySelector( '#shortcuts .row' );
			const [ error, warning ] = [ '.row-error', '.row-warning' ].map( ( selector ) =>
			{
				const element = row.querySelector( selector );
				element.hidden = false;
				element.textContent = 'x';
				return element;
			} );
			const Look = ( element ) => ( { margin: getComputedStyle( element ).marginTop, sign: getComputedStyle( element, '::before' ).content } );

			return { error: Look( error ), warning: Look( warning ) };
		} );

		expect( looks.error.margin ).toBe( '0px' );
		expect( looks.warning.margin ).toBe( '0px' );
		expect( looks.error.sign ).toContain( '✕' );
		expect( looks.warning.sign ).toContain( '⚠' );
	} );

	test( 'a locked switch doesn\'t show a hand', async( { page } ) =>
	{
		await page.addInitScript( () => window.__failReads = true );
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( {} ) } } );
		await expect( page.locator( '#store-in-background' ) ).toBeDisabled();

		const cursor = await page.locator( '#store-in-background' ).evaluate( ( element ) => getComputedStyle( element ).cursor );
		expect( cursor ).toBe( 'default' );
	} );
} );
// Sizes and widths, which only a real page can show
test.describe( 'the page keeps its shape', () =>
{
	test( 'at 320 px wide nothing sticks out, with the cooldown on, a warning showing and the welcome open', async( { page } ) =>
	{
		await page.setViewportSize( NARROW );
		const space = { code: 'Space', label: 'Space', ctrl: false, alt: false, shift: false, meta: false };
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { customCooldown: true, shortcuts: { wishlist: space } } ) } }, '?welcome' );

		await expect( page.getByRole( 'slider', { name: 'Cooldown' } ) ).toBeVisible();
		await expect( Row( page, 'Wishlist' ).locator( '.row-warning' ) ).toBeVisible();
		await expect( Row( page, 'Wishlist' ).locator( '.row-warning' ) ).toContainText( 'also the browser\'s shortcut' );

		const { scroll, client, outside } = await page.evaluate( () => ( {
			scroll: document.documentElement.scrollWidth,
			client: document.documentElement.clientWidth,
			outside: [ ...document.querySelectorAll( 'button, label, .row, .btn-steam, .btn-footer, input' ) ]
				.filter( ( el ) => el.getClientRects().length && el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5 )
				.map( ( el ) => el.className || el.tagName ),
		} ) );

		expect( scroll, 'no sideways scrolling' ).toBeLessThanOrEqual( client );
		expect( outside, 'nothing runs past the right edge' ).toEqual( [] );
	} );

	test( 'a long message in the status line, a switch label or the unreadable notice wraps at 320 px, with the sync question and a recording key showing', async( { page } ) =>
	{
		await page.setViewportSize( NARROW );
		await OpenOptionsPage( page );

		const { scroll, client, outside } = await page.evaluate( () =>
		{
			const long = 'Something_went_wrong_'.repeat( 8 );
			document.querySelector( '.status' ).textContent = long;
			document.querySelector( '.toggle > span' ).textContent = long;

			// The states that only show some of the time
			const notice = document.getElementById( 'unreadable' );
			notice.hidden = false;
			notice.textContent = long;
			document.getElementById( 'sync-choice' ).hidden = false;
			document.querySelector( '.key' ).classList.add( 'recording' );

			return {
				scroll: document.documentElement.scrollWidth,
				client: document.documentElement.clientWidth,
				outside: [ ...document.querySelectorAll( 'button, label, .row, .btn-steam, .notice, .unreadable, #sync-choice' ) ]
					.filter( ( el ) => el.getClientRects().length && el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5 )
					.map( ( el ) => el.id || el.className || el.tagName ),
			};
		} );

		expect( outside, 'nothing runs past the right edge' ).toEqual( [] );
		expect( scroll, 'no sideways scrolling' ).toBeLessThanOrEqual( client );
	} );
	// Where the key sits must not depend on the width: next to the name when there is room, and still on the right
	// edge when it wraps under the name
	test( 'a row\'s key and button keep the right edge of the row at 320 px, and the panels clip their rows to the corners', async( { page } ) =>
	{
		await page.setViewportSize( NARROW );
		await OpenOptionsPage( page );

		const found = await page.evaluate( () => ( {
			gaps: [ ...document.querySelectorAll( '.shortcuts .row' ) ].map( ( row ) =>
				Math.round( row.getBoundingClientRect().right - parseFloat( getComputedStyle( row ).paddingRight ) - row.querySelector( '.row-controls' ).getBoundingClientRect().right ) ),
			overflow: [ '.shortcuts', '.toggles' ].map( ( selector ) => getComputedStyle( document.querySelector( selector ) ).overflow ),
		} ) );

		expect( found.gaps.length, 'rows found' ).toBeGreaterThan( 3 );
		expect( found.gaps, 'every row\'s controls end at its right padding' ).toEqual( found.gaps.map( () => 0 ) );
		expect( found.overflow, 'clipped to the rounded corners' ).toEqual( [ 'hidden', 'hidden' ] );
	} );
	test( 'the two notices share a shape, the footer buttons share a raised edge, and a key being recorded is blue even with a warning', async( { page } ) =>
	{
		await OpenOptionsPage( page );

		const found = await page.evaluate( () =>
		{
			const welcome = document.getElementById( 'welcome' );
			const notice = document.getElementById( 'unreadable' );
			welcome.hidden = false;
			notice.hidden = false;
			notice.textContent = 'x';

			const shape = ( el ) => { const s = getComputedStyle( el ); return [ s.paddingTop, s.paddingLeft, s.borderTopWidth, s.borderLeftWidth ]; };
			const key = document.querySelector( '.key' );
			const base = getComputedStyle( key ).borderTopColor;
			key.classList.add( 'warned' );
			const warned = getComputedStyle( key ).borderTopColor;
			key.classList.add( 'recording' );

			return {
				welcome: shape( welcome ).slice( 0, 4 ),
				unreadable: shape( notice ),
				shadows: [ ...document.querySelectorAll( '.btn-footer' ) ].map( ( el ) => getComputedStyle( el ).boxShadow ),
				colours: { base, warned, recording: getComputedStyle( key ).borderTopColor },
			};
		} );

		expect( found.unreadable ).toEqual( found.welcome );
		expect( found.shadows ).toHaveLength( 2 );
		expect( found.shadows.every( ( shadow ) => shadow !== 'none' ) ).toBe( true );
		expect( found.colours.warned, 'warned looks different from a plain key' ).not.toBe( found.colours.base );
		expect( found.colours.recording, 'recording wins over warned' ).not.toBe( found.colours.warned );
	} );
	// Anyone using the keyboard needs to see where they are: a key, a switch, a tab, the slider and a footer link each
	// show a ring when reached with Tab
	test( 'every kind of control shows a focus ring when reached with the keyboard', async( { page } ) =>
	{
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { customCooldown: true } ) } } );

		const wanted = [ '.key', '.toggle input[role="switch"]', '.tabs [role="tab"]', '.slider-setting input[type="range"]', '.btn-footer' ];
		const seen = new Set();

		for( let press = 0; press < 40 && seen.size < wanted.length; press++ )
		{
			await page.keyboard.press( 'Tab' );

			const found = await page.evaluate( ( selectors ) =>
			{
				const el = document.activeElement;
				const selector = selectors.find( ( s ) => el?.matches( s ) );
				const style = el ? getComputedStyle( el ) : null;
				const ring = style && style.outlineStyle !== 'none' && parseFloat( style.outlineWidth ) >= 2;

				// The slider shows its ring on the knob instead, which a test can't read
				return { selector, ring: ring || selector === '.slider-setting input[type="range"]' };
			}, wanted );

			if( found.selector )
			{
				expect( found.ring, `${found.selector} shows a focus ring` ).toBe( true );
				seen.add( found.selector );
			}
		}

		expect( [ ...seen ].sort() ).toEqual( [ ...wanted ].sort() );
	} );
	test( 'a long key combination wraps inside its key and nothing sticks out, even at 320 px', async( { page } ) =>
	{
		await page.setViewportSize( NARROW );
		const long = { code: 'ArrowRight', label: 'Ctrl + Shift + Alt + ArrowRight', ctrl: true, alt: true, shift: true, meta: false };
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: long } } ) } } );

		const key = page.locator( '#key-wishlist' );
		await expect( key ).toContainText( 'ArrowRight' );

		const { lines, scroll, client } = await key.evaluate( ( el ) => ( {
			lines: Math.round( el.getBoundingClientRect().height / parseFloat( getComputedStyle( el ).lineHeight || '16' ) ),
			scroll: document.documentElement.scrollWidth,
			client: document.documentElement.clientWidth,
		} ) );

		expect( lines, 'a few lines at most' ).toBeLessThanOrEqual( 3 );
		expect( scroll, 'no sideways scrolling' ).toBeLessThanOrEqual( client );
	} );

	// The thumb is a pseudo-element, which a test can't measure, so this checks the nudge that centres it: the track's 4px
	// inside less the knob, halved, written from the knob token so one number resizes the slider
	test( 'the slider\'s knob nudge is worked out from the knob size', async( { page } ) =>
	{
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { customCooldown: true } ) } } );

		const { knob, nudge } = await page.evaluate( () => ( {
			knob: parseFloat( getComputedStyle( document.documentElement ).getPropertyValue( '--knob' ) ),
			nudge: [ ...document.styleSheets ].flatMap( ( sheet ) => [ ...sheet.cssRules ] ).find( ( rule ) => rule.selectorText?.includes( '::-webkit-slider-thumb' ) )?.style.marginTop,
		} ) );

		expect( knob ).toBeGreaterThan( 4 );
		expect( nudge ).toMatch( /4px - var\(--knob\)/ );
		expect( nudge ).toMatch( /\/ 2/ );
	} );

	test( 'the switch is sized from the knob, so its knob ends inside the track', async( { page } ) =>
	{
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { storeInBackground: true } ) } } );

		// A bigger knob than the real one (14px), to show the track and the slide follow it. No transitions, so the knob is
		// measured where it ends up and not part way along.
		const KNOB = 20;
		await page.addStyleTag( { content: `:root { --knob: ${KNOB}px } *, *::before { transition: none !important }` } );

		const sizes = await page.locator( '#store-in-background' ).evaluate( ( el ) =>
		{
			const track = getComputedStyle( el );
			const knob = new DOMMatrix( getComputedStyle( el, '::before' ).transform );
			return { width: parseFloat( track.width ), height: parseFloat( track.height ), slide: knob.m41 };
		} );

		// The sizes are border-box: the knob with 2px round it and the 1px border outside that, so the track is 2 * knob + 8px
		// wide and knob + 6px tall, and the knob slides knob + 2px
		expect( sizes ).toEqual( { width: 2 * KNOB + 8, height: KNOB + 6, slide: KNOB + 2 } );
		// 2px gap + knob + the slide + 2px gap + 2 borders = the width
		expect( 2 + KNOB + sizes.slide + 2 + 2 ).toBe( sizes.width );
	} );

	test( 'in forced colours the footer buttons still have an edge', async( { page } ) =>
	{
		await page.emulateMedia( { forcedColors: 'active' } );
		await OpenOptionsPage( page );

		for( const link of await page.locator( '.btn-footer' ).all() )
		{
			expect( await link.evaluate( ( el ) => getComputedStyle( el ).borderTopWidth ) ).toBe( '1px' );
			expect( await link.evaluate( ( el ) => getComputedStyle( el ).borderTopStyle ) ).toBe( 'solid' );
		}

		await expect( page.locator( '.btn-footer' ) ).toHaveCount( 2 );
	} );

	test( 'with reduced motion nothing on the page animates or moves when pressed', async( { page } ) =>
	{
		await page.emulateMedia( { reducedMotion: 'reduce' } );
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: null } } ) } } );

		const found = await page.evaluate( () =>
		{
			const durations = ( selector ) => [ ...document.querySelectorAll( selector ) ].map( ( el ) => getComputedStyle( el ).transitionDuration );
			const knob = getComputedStyle( document.querySelector( '.toggle input[role="switch"]' ), '::before' ).transitionDuration;
			return { switches: durations( '.toggle input[role="switch"]' ), knob, tabs: durations( '.tabs [role="tab"]' ), buttons: durations( '.btn-steam, .btn-footer, .icon-button' ), off: durations( '.key.off' ) };
		} );

		for( const [ name, list ] of Object.entries( { ...found, knob: [ found.knob ] } ) )
		{
			expect( list.length, `${name} found` ).toBeGreaterThan( 0 );
			expect( list.every( ( value ) => parseFloat( value ) === 0 ), `${name} has no transition` ).toBe( true );
		}

		// Pressed down is the other kind of motion: a key and a button stay where they are
		const key = page.locator( '#key-wishlist' );
		await key.hover();
		await page.mouse.down();
		expect( await key.evaluate( ( el ) => getComputedStyle( el ).transform ) ).toBe( 'none' );
		await page.mouse.up();
	} );

	test( 'in forced colours the recording key and the selected tab use the system colours', async( { page } ) =>
	{
		await page.emulateMedia( { forcedColors: 'active' } );
		await OpenOptionsPage( page );

		const found = await page.evaluate( () =>
		{
			const colourOf = ( value, property ) =>
			{
				const probe = document.createElement( 'span' );
				probe.style[ property ] = value;
				document.body.append( probe );
				const computed = getComputedStyle( probe )[ property ];
				probe.remove();
				return computed;
			};

			const key = document.querySelector( '.key' );
			key.classList.add( 'recording' );
			const tab = document.querySelector( '.tabs [role="tab"][aria-selected="true"]' );

			return {
				recording: { background: getComputedStyle( key ).backgroundColor, text: getComputedStyle( key ).color },
				tab: { text: getComputedStyle( tab ).color, edge: getComputedStyle( tab ).borderBottomColor },
				highlight: colourOf( 'Highlight', 'color' ),
				highlightText: colourOf( 'HighlightText', 'color' ),
			};
		} );

		expect( found.recording ).toEqual( { background: found.highlight, text: found.highlightText } );
		expect( found.tab ).toEqual( { text: found.highlight, edge: found.highlight } );
	} );
} );
// The tabs, the keys, the buttons and the slider have tooltips, so the switches do too
test( 'every switch row has a tooltip, and the cooldown notes name both Ignore keys', async( { page } ) =>
{
	await OpenOptionsPage( page );

	const rows = page.locator( 'label.toggle' );
	expect( await rows.count() ).toBeGreaterThanOrEqual( 4 );

	for( const row of await rows.all() )
	{
		expect( await row.getAttribute( 'title' ), await row.innerText() ).toMatch( /\S{3}/ );
	}

	await expect( page.locator( '#custom-cooldown-note' ) ).toContainText( 'Ignore: played elsewhere' );
} );
// Edges that moved or faded under the mouse: the message bar, Reset, the × when locked, and the buttons on a notice
test.describe( 'the page holds still and stays readable', () =>
{
	test( 'the message bar keeps its height whether it shows a message or not', async( { page } ) =>
	{
		await OpenOptionsPage( page );
		const height = () => page.locator( '#status' ).evaluate( ( el ) => Math.round( el.getBoundingClientRect().height + parseFloat( getComputedStyle( el ).marginTop ) ) );

		const empty = await height();
		await page.locator( '#store-in-background' ).click();
		await expect( page.locator( '#status' ) ).toHaveText( /Saved/ );

		expect( await height() ).toBe( empty );
	} );

	test( 'Reset is as wide asked once as before', async( { page } ) =>
	{
		await OpenOptionsPage( page );
		const width = () => page.locator( '#reset' ).evaluate( ( el ) => Math.round( el.getBoundingClientRect().width ) );

		const before = await width();
		await page.locator( '#reset' ).click();
		await expect( page.locator( '#reset' ) ).toHaveText( 'Click again to reset' );

		expect( await width() ).toBe( before );
	} );

	test( 'the × is dimmed, not gone, while the settings are locked, and gone only for a shortcut that is already off', async( { page } ) =>
	{
		await page.addInitScript( () => window.__failReads = true );
		await OpenOptionsPage( page );

		const clear = page.locator( '#shortcuts .row' ).first().locator( '.clear' );
		await expect( clear ).toBeDisabled();
		await expect( clear ).toHaveCSS( 'visibility', 'visible' );
		await expect( clear ).toHaveCSS( 'opacity', '0.5' );
	} );

	test( 'the × is hidden for a shortcut that is already off', async( { page } ) =>
	{
		await OpenOptionsPage( page, { sync: { settings: SettingsWith( { shortcuts: { wishlist: null } } ) } } );

		await expect( Row( page, 'Wishlist' ).locator( '.clear' ) ).toHaveCSS( 'visibility', 'hidden' );
		await expect( Row( page, 'Follow' ).locator( '.clear' ) ).toHaveCSS( 'visibility', 'visible' );
	} );

	// The tint of a resting blue button is painted over a solid copy of the page colour, so it reads the same on the
	// page, in the welcome notice and in the unreadable notice (4.2:1 and 4.4:1 over their own tints)
	test( 'a blue button has a solid base of the page colour', async( { page } ) =>
	{
		await page.addInitScript( () => window.__failReads = true );
		await OpenOptionsPage( page );

		await expect( page.locator( '#use-defaults' ) ).toHaveCSS( 'background-color', 'rgb(27, 40, 56)' );
		await expect( page.locator( '#reset' ) ).toHaveCSS( 'background-color', 'rgb(27, 40, 56)' );
	} );
} );
