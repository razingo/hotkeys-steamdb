// @ts-check
'use strict';

// DecidePress from key-press.js: what a shortcut press does, from KeyGate's answer and what's under the mouse.
// It doesn't touch the page, so it runs here in Node with plain objects standing in for the page's elements.
// The page tests (steamdb.spec.js, steam-*.spec.js) check that content.js carries the plans out.

const { test, expect } = require( '@playwright/test' );
const { LoadScripts } = require( './helpers' );

test.skip( ( { browserName } ) => browserName !== 'chromium', 'No browser needed, runs once' );

const { DecidePress, CooldownsOf, NormalizeSettings } = LoadScripts( [ 'shared.js', 'rulebook.js', 'page-bridge.js', 'key-press.js' ] );

// Stand-ins for the elements the hover target points at
const button = { name: 'button' };
const game = { name: 'game' };
const menu = { name: 'menu button' };

const STORE_LINK = 'https://store.steampowered.com/app/730/';

/** A hover target with these actions (and the element that is the game, if any), and how many times it was looked for */
const Target = ( actions, game ) =>
{
	const target = { searched: 0, find: () => ( target.searched++, { actions, game } ) };
	return target;
};

// The popup's Store button is the game
const SteamDbPopup = () => Target( {
	store: { how: 'open', href: STORE_LINK, flash: button },
	wishlist: { how: 'click', element: button, flash: button },
}, button );

const Decide = ( gate, { site = 'steamdb', steamOn = true, target = SteamDbPopup(), now = 10000, popupSeenAt, lastUsed = {}, cooldowns = CooldownsOf( NormalizeSettings( {} ) ) } = {} ) =>
	DecidePress( gate, { site, steamOn, findTarget: target.find, now, popupSeenAt, lastUsed, cooldowns } );

const NOTHING = { find: () => null };

test( 'repeats and keys that aren\'t shortcuts aren\'t recorded or touched', () =>
{
	expect( Decide( { skip: 'repeat' } ) ).toBeNull();
	expect( Decide( { skip: 'no-shortcut' } ) ).toBeNull();

	// Typing a letter that isn't one of your shortcuts
	expect( Decide( { skip: 'typing' } ) ).toBeNull();
} );

test( 'a shortcut typed into a text box, or while composing, is recorded and left to the page', () =>
{
	const target = SteamDbPopup();

	expect( Decide( { skip: 'typing', action: 'wishlist' }, { target } ) ).toEqual( { action: 'wishlist', result: 'typing', prevent: false } );
	expect( Decide( { skip: 'composing', action: 'store' }, { target } ) ).toEqual( { action: 'store', result: 'composing', prevent: false } );
	expect( target.searched ).toBe( 0 );
} );

test( 'with Steam turned off, Steam pages aren\'t searched, and typing there isn\'t recorded', () =>
{
	const target = SteamDbPopup();

	expect( Decide( { action: 'wishlist' }, { site: 'steam', steamOn: false, target } ) ).toEqual( { action: 'wishlist', result: 'steam-off', prevent: false } );
	expect( Decide( { skip: 'typing', action: 'wishlist' }, { site: 'steam', steamOn: false, target } ) ).toBeNull();
	expect( target.searched ).toBe( 0 );

	// SteamDB doesn't care
	expect( Decide( { action: 'wishlist' }, { site: 'steamdb', steamOn: false } ) ).toMatchObject( { result: 'done', run: { click: button } } );
} );

test( 'nothing under the mouse: recorded, no flash, and the key is left to the page', () =>
{
	expect( Decide( { action: 'wishlist' }, { target: NOTHING } ) ).toEqual( { action: 'wishlist', result: 'no-target', prevent: false } );
} );

// steamdb.info redraws its popup after Wishlist, Follow or Ignore. The 1.11.5 bug report: "store: no-target" right after "wishlist: done".
test( 'on SteamDB, no popup a moment after there was one: the key is kept and waits for the popup to come back', () =>
{
	const { POPUP_WAIT_MS } = DecidePress;
	const justNow = 10000 - POPUP_WAIT_MS + 1;

	expect( Decide( { action: 'store' }, { target: NOTHING, popupSeenAt: justNow } ) ).toEqual( { action: 'store', result: 'no-target', prevent: true, wait: POPUP_WAIT_MS } );

	// Longer ago, or never: no popup at all, so the key is the page's
	expect( Decide( { action: 'store' }, { target: NOTHING, popupSeenAt: justNow - 1 } ) ).toEqual( { action: 'store', result: 'no-target', prevent: false } );
	expect( Decide( { action: 'store' }, { target: NOTHING } ) ).toEqual( { action: 'store', result: 'no-target', prevent: false } );

	// Steam has no popup to redraw
	expect( Decide( { action: 'store' }, { site: 'steam', target: NOTHING, popupSeenAt: justNow } ) ).toEqual( { action: 'store', result: 'no-target', prevent: false } );
} );

// Once the popup is back, the press is decided again. "Still nothing" keeps waiting; any other answer is carried out.
test( 'after waiting for the popup, any answer but nothing under the mouse is carried out', () =>
{
	const waiting = Decide( { action: 'store' }, { target: NOTHING, popupSeenAt: 9900 } );
	const { AfterWait } = DecidePress;

	expect( AfterWait( waiting, Decide( { action: 'store' }, { target: NOTHING, popupSeenAt: 9900 } ) ) ).toBeNull();
	expect( AfterWait( waiting, Decide( { action: 'store' }, { target: NOTHING } ) ) ).toBeNull();
	expect( AfterWait( waiting, null ) ).toBeNull();

	// The popup is back
	expect( AfterWait( waiting, Decide( { action: 'store' } ) ) ).toMatchObject( { result: null, run: { open: STORE_LINK } } );

	// Back, but it can't do this here: carried out as not-here, flashing amber, not left to time out
	expect( AfterWait( waiting, Decide( { action: 'follow' } ) ) ).toMatchObject( { result: 'not-here' } );
} );

// Say SteamDB without the SteamDB extension: its popup only has Store
test( 'a game without a button for this action: not-here, the game flashes amber, and the key is still left to the page', () =>
{
	expect( Decide( { action: 'follow' } ) ).toEqual( { action: 'follow', result: 'not-here', prevent: false, flash: { element: button, ok: false } } );
} );

// The bug 1.10.0 had: Q on a game page flashed the Wishlist button, the first one it found
test( 'on a game page, which names no game element, not-here flashes nothing', () =>
{
	const gamePage = Target( { wishlist: { how: 'page-click', element: button, flash: button } } );

	expect( Decide( { action: 'store' }, { site: 'steam', target: gamePage } ) ).toEqual( { action: 'store', result: 'not-here', prevent: false } );
} );

// It flashes once background.js answers (page-bridge.js), so blue always means a tab opened
test( 'Store opens the link, starting its own cooldown, and doesn\'t flash until it knows how that went', () =>
{
	expect( Decide( { action: 'store' } ) ).toEqual( {
		action: 'store',
		result: null,
		prevent: true,
		cooldown: 'store',
		run: { open: STORE_LINK, flash: button },
	} );
} );

test( 'on SteamDB a button is clicked right here, and flashes blue right away', () =>
{
	expect( Decide( { action: 'wishlist' } ) ).toEqual( {
		action: 'wishlist',
		result: 'done',
		prevent: true,
		cooldown: 'steam-request',
		flash: { element: button, ok: true },
		run: { click: button },
	} );
} );

test( 'on Steam each way of doing it is sent as its own event, and flashes only once the page answers', () =>
{
	const target = Target( {
		wishlist: { how: 'page-click', element: button, flash: button },
		ignore: { how: 'toggle', element: game, flash: game },
		ignoreElsewhere: { how: 'capsule', element: menu, flash: game },
	} );
	const Sent = ( action ) => Decide( { action }, { site: 'steam', target } );

	expect( Sent( 'wishlist' ) ).toEqual( { action: 'wishlist', result: null, prevent: true, cooldown: 'steam-request', run: { send: 'hotkeys-steamdb:click', element: button, flash: button } } );
	expect( Sent( 'ignore' ) ).toMatchObject( { run: { send: 'hotkeys-steamdb:toggle-ignore', element: game, flash: game } } );
	expect( Sent( 'ignore' ) ).not.toHaveProperty( 'flash' );

	// A capsule's menu has no "Played elsewhere", so nothing in the page would answer
	expect( Sent( 'ignoreElsewhere' ) ).toEqual( { action: 'ignoreElsewhere', result: 'no-listener', prevent: true, flash: { element: game, ok: false } } );
} );

test( 'Wishlist, Follow and both Ignores share a cooldown, Store has its own', () =>
{
	const target = Target( {
		store: { how: 'open', href: STORE_LINK, flash: button },
		wishlist: { how: 'click', element: button, flash: button },
		follow: { how: 'click', element: button, flash: button },
	} );
	const lastUsed = { 'steam-request': 9600 };

	for( const action of [ 'wishlist', 'follow' ] )
	{
		// Amber, and the key is still kept from the page, but the cooldown doesn't start over
		expect( Decide( { action }, { target, lastUsed } ) ).toEqual( { action, result: 'cooldown', prevent: true, flash: { element: button, ok: false } } );
	}

	expect( Decide( { action: 'store' }, { target, lastUsed } ) ).toMatchObject( { result: null, cooldown: 'store' } );
	expect( Decide( { action: 'wishlist' }, { target, lastUsed, now: 10100 } ) ).toMatchObject( { result: 'done', cooldown: 'steam-request' } );
} );

test( 'the Steam cooldown is your own only while "Change the cooldown" is on; Store keeps its own', () =>
{
	const yours = NormalizeSettings( { customCooldown: true, steamCooldownMs: 1500 } );
	const off = NormalizeSettings( { customCooldown: false, steamCooldownMs: 1500 } );

	expect( { ...CooldownsOf( yours ) } ).toEqual( { 'store': 1000, 'steam-request': 1500 } );
	expect( { ...CooldownsOf( off ) } ).toEqual( { 'store': 1000, 'steam-request': 500 } );

	const lastUsed = { 'steam-request': 9000 };
	expect( Decide( { action: 'wishlist' }, { lastUsed, cooldowns: CooldownsOf( yours ) } ) ).toMatchObject( { result: 'cooldown' } );
	expect( Decide( { action: 'wishlist' }, { lastUsed, cooldowns: CooldownsOf( off ) } ) ).toMatchObject( { result: 'done' } );
} );

test( 'a press that can\'t work before anything is sent flashes amber and leaves the cooldown alone', () =>
{
	const target = Target( { store: { how: 'open', href: 'https://example.com/', flash: button } } );

	expect( Decide( { action: 'store' }, { target } ) ).toEqual( { action: 'store', result: 'not-a-store-link', prevent: true, flash: { element: button, ok: false } } );

	// Even in the middle of a cooldown, the reason given is the real one
	expect( Decide( { action: 'store' }, { target, lastUsed: { store: 9900 } } ) ).toMatchObject( { result: 'not-a-store-link' } );
} );
