// @ts-check
'use strict';

// DecidePress from key-press.js: what a shortcut press does, from KeyGate's answer and what's under the mouse.
// It doesn't touch the page, so it runs here in Node with plain objects standing in for the page's elements.
// The page tests (steamdb.spec.js, steam-*.spec.js) check that content.js carries the plans out.

const { test, expect } = require( '@playwright/test' );
const { LoadScripts } = require( './helpers' );

const { DecidePress, PressSession, PageBridge, CooldownsOf, NormalizeSettings, IsInUse, SHORTCUT_ACTIONS, SETTINGS: SETTING_LIST } =LoadScripts( [ 'shared.js', 'rulebook.js', 'page-bridge.js', 'key-press.js' ] );

// Stand-ins for the elements the hover target points at
const button = { name: 'button' };
const game = { name: 'game' };
const menu = { name: 'menu button' };

const STORE_LINK = 'https://store.steampowered.com/app/730/';

/** A hover target with these actions (and the element that is the game, if any), and how many times it was looked for */
const Target = ( actions, game, layout ) =>
{
	const target = { searched: 0, find: () => ( target.searched++, { actions, game, layout } ) };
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

// Only typing and composing are worth a record. A key the gate skipped for any other reason isn't, even with an action.
test( 'a skipped key that isn\'t typing or composing gives no plan, even when it names a shortcut', () =>
{
	const target = SteamDbPopup();

	expect( Decide( { skip: 'repeat', action: 'store' }, { target } ) ).toBeNull();
	expect( Decide( { skip: 'no-shortcut', action: 'wishlist' }, { target } ) ).toBeNull();
	expect( target.searched ).toBe( 0 );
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

// A game page names its title as the game. Q there stays silent (Store has nothing to do on its own page), any other key
// with no button flashes the title, and a page with none of its buttons found says so with its own result
test.describe( 'on a game page', () =>
{
	const title = { name: 'title' };
	const GamePage = ( actions ) => Target( actions, title, 'game-page' );
	const wishlist = { how: 'page-click', element: button, flash: button };

	test( 'a key with no button here flashes the title amber', () =>
	{
		expect( Decide( { action: 'follow' }, { site: 'steam', target: GamePage( { wishlist } ) } ) ).toEqual( { action: 'follow', result: 'not-here', prevent: false, flash: { element: title, ok: false }, layout: 'game-page' } );
	} );

	test( 'Q stays silent, with or without buttons', () =>
	{
		expect( Decide( { action: 'store' }, { site: 'steam', target: GamePage( { wishlist } ) } ) ).toEqual( { action: 'store', result: 'not-here', prevent: false, layout: 'game-page' } );
		expect( Decide( { action: 'store' }, { site: 'steam', target: GamePage( {} ) } ) ).toEqual( { action: 'store', result: 'not-here', prevent: false, layout: 'game-page' } );
	} );

	test( 'none of its buttons found: no-game-buttons, and the title flashes', () =>
	{
		expect( Decide( { action: 'wishlist' }, { site: 'steam', target: GamePage( {} ) } ) ).toEqual( { action: 'wishlist', result: 'no-game-buttons', prevent: false, flash: { element: title, ok: false }, layout: 'game-page' } );
	} );

	test( 'the layout goes on every plan that found a target', () =>
	{
		expect( Decide( { action: 'wishlist' }, { site: 'steam', target: GamePage( { wishlist } ) } ) ).toMatchObject( { layout: 'game-page', run: { send: 'hotkeys-steamdb:click' } } );
		expect( Decide( { action: 'wishlist' }, { target: NOTHING } ) ).not.toHaveProperty( 'layout' );
	} );
} );

// It flashes once background.js answers (page-bridge.js), so blue always means a tab opened
test( 'Store opens the link, starting its own cooldown, and doesn\'t flash until it knows how that went', () =>
{
	expect( Decide( { action: 'store' } ) ).toEqual( {
		action: 'store',
		result: null,
		prevent: true,
		cooldown: 'store',
		run: { open: STORE_LINK, background: true, flash: button },
	} );
} );

// Where the tab opens is part of the plan, so the page glue only carries it out
test( 'the plan for Store says whether the tab opens in the background, from the setting', () =>
{
	const Plan = ( storeInBackground ) => Session().session.Decide( { action: 'store' }, NormalizeSettings( { storeInBackground } ) ).plan;

	expect( Plan( true ) ).toMatchObject( { run: { open: STORE_LINK, background: true } } );
	expect( Plan( false ) ).toMatchObject( { run: { open: STORE_LINK, background: false } } );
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

	expect( Sent( 'wishlist' ) ).toEqual( { action: 'wishlist', result: null, prevent: true, cooldown: 'steam-request', run: { send: 'hotkeys-steamdb:click', element: button, flash: button, answerMs: PageBridge.ANSWER_MS } } );
	expect( Sent( 'ignore' ) ).toMatchObject( { run: { send: 'hotkeys-steamdb:toggle-ignore', element: game, flash: game, answerMs: PageBridge.STEAM_ANSWER_MS } } );
	expect( Sent( 'ignore' ) ).not.toHaveProperty( 'flash' );

	// A capsule's menu has no "Played elsewhere", so nothing in the page would answer
	expect( Sent( 'ignoreElsewhere' ) ).toEqual( { action: 'ignoreElsewhere', result: 'no-listener', prevent: true, warn: true, flash: { element: game, ok: false } } );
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

// The groups are named on each shortcut and their lengths are written out in CooldownsOf, so a group added to a
// shortcut without a length would have no cooldown at all (a missing number makes "too soon" quietly false)
test( 'every cooldown group a shortcut names has a length', () =>
{
	const lengths = CooldownsOf( NormalizeSettings( {} ) );
	const groups = [ ...new Set( SHORTCUT_ACTIONS.map( ( { cooldown } ) => cooldown ) ) ];

	expect( groups.length ).toBeGreaterThan( 1 );

	for( const group of groups )
	{
		expect( lengths[ group ], group ).toBeGreaterThan( 0 );
	}

	expect( Object.keys( lengths ).sort(), 'no length for a group nothing uses' ).toEqual( [ ...groups ].sort() );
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

// One rule for "does this setting do anything", used by the cooldown, the sync check, the bug report and the settings page
test( 'a setting with an onlyWith switch is in use only while that switch is on, and the cooldown follows it', () =>
{
	const slider = SETTING_LIST.find( ( { id } ) => id === 'steamCooldownMs' );
	const everyOther = SETTING_LIST.filter( ( setting ) => !setting.onlyWith );

	expect( slider.onlyWith ).toBe( 'customCooldown' );
	expect( IsInUse( slider, NormalizeSettings( { customCooldown: true } ) ) ).toBe( true );
	expect( IsInUse( slider, NormalizeSettings( { customCooldown: false } ) ) ).toBe( false );
	expect( everyOther.every( ( setting ) => IsInUse( setting, NormalizeSettings( { customCooldown: false } ) ) ) ).toBe( true );
} );

test( 'a press that can\'t work before anything is sent flashes amber and leaves the cooldown alone', () =>
{
	const target = Target( { store: { how: 'open', href: 'https://example.com/', flash: button } } );

	expect( Decide( { action: 'store' }, { target } ) ).toEqual( { action: 'store', result: 'not-a-store-link', prevent: true, flash: { element: button, ok: false } } );

	// Even in the middle of a cooldown, the reason given is the real one
	expect( Decide( { action: 'store' }, { target, lastUsed: { store: 9900 } } ) ).toMatchObject( { result: 'not-a-store-link' } );
} );

// PressSession: the cooldowns and the popup remembered between presses, and the wait for a redrawn popup, with a
// pretend clock and a page that changes when the test says so. Make is PressSession, or one from a separate load of the
// scripts when a test swaps something out in there.
const Session = ( { site = 'steamdb', target = SteamDbPopup(), Make = PressSession } = {} ) =>
{
	const clock = { time: 10000, timers: [] };
	const page = WaitingPage( clock );
	const { watch, setTimer, clearTimer } = page.how;
	const session = Make( { site, findTarget: () => target.find(), now: () => clock.time, watch, setTimer, clearTimer } );
	return { clock, target, session, page };
};

const SETTINGS = NormalizeSettings( {} );

test( 'a session starts a cooldown with Started, and the next press inside it is ignored', () =>
{
	const { clock, session } = Session();
	const first = session.Decide( { action: 'wishlist' }, SETTINGS );

	expect( first.plan ).toMatchObject( { result: 'done', cooldown: 'steam-request' } );
	session.Started( first.plan, first.at );

	clock.time += 100;
	expect( session.Decide( { action: 'wishlist' }, SETTINGS ).plan ).toMatchObject( { result: 'cooldown' } );

	clock.time += 500;
	expect( session.Decide( { action: 'wishlist' }, SETTINGS ).plan ).toMatchObject( { result: 'done' } );
} );

// Steam can take up to 0.8 s to answer a press that opens a menu, longer than the cooldown, and a second press on the
// same capsule would close that menu again
const SteamSession = () =>
{
	const target = Target( { wishlist: { how: 'page-click', element: button, flash: button } } );
	return Session( { site: 'steam', target } );
};

test( 'on Steam, a request that has no answer yet keeps its group shut past the cooldown, until it is answered', () =>
{
	const { clock, session } = SteamSession();
	const first = session.Decide( { action: 'wishlist' }, SETTINGS );
	session.Started( first.plan, first.at, true );

	clock.time += 700;
	expect( session.Decide( { action: 'wishlist' }, SETTINGS ).plan ).toMatchObject( { result: 'steam-busy' } );

	session.Finished( first.plan, first.at );
	expect( session.Decide( { action: 'wishlist' }, SETTINGS ).plan ).toMatchObject( { result: null } );
} );

// Steam's own functions get the longest wait, so the fallback has to outlast it, or a press still waiting would free its group
const STALE_MS = 2 * PageBridge.STEAM_ANSWER_MS;

test( 'a request nobody reports finished stops holding its group after twice the longest answer time', () =>
{
	const { clock, session } = SteamSession();
	const first = session.Decide( { action: 'wishlist' }, SETTINGS );
	session.Started( first.plan, first.at, true );

	clock.time += STALE_MS - 1;
	expect( session.Decide( { action: 'wishlist' }, SETTINGS ).plan ).toMatchObject( { result: 'steam-busy' } );

	clock.time += 2;
	expect( session.Decide( { action: 'wishlist' }, SETTINGS ).plan ).toMatchObject( { result: null } );
} );

test( 'finishing an old press does not free the group of a newer one', () =>
{
	const { clock, session } = SteamSession();
	const first = session.Decide( { action: 'wishlist' }, SETTINGS );
	session.Started( first.plan, first.at, true );

	clock.time += STALE_MS + 100;
	const second = session.Decide( { action: 'wishlist' }, SETTINGS );
	session.Started( second.plan, second.at, true );
	session.Finished( first.plan, first.at );

	clock.time += 600;
	expect( session.Decide( { action: 'wishlist' }, SETTINGS ).plan ).toMatchObject( { result: 'steam-busy' } );
} );
test( 'a plan that is decided but not started leaves the cooldown alone', () =>
{
	const { session } = Session();
	session.Decide( { action: 'wishlist' }, SETTINGS );

	expect( session.Decide( { action: 'wishlist' }, SETTINGS ).plan ).toMatchObject( { result: 'done' } );
} );

test( 'on SteamDB a session remembers the popup, so a key just after it vanishes waits for it', () =>
{
	const popup = SteamDbPopup();
	const { clock, session } = Session( { target: popup } );

	session.Decide( { action: 'store' }, SETTINGS );
	popup.find = () => null;
	clock.time += 300;

	expect( session.Decide( { action: 'store' }, SETTINGS ).plan ).toMatchObject( { result: 'no-target', wait: 1000 } );

	clock.time += 2000;
	expect( session.Decide( { action: 'store' }, SETTINGS ).plan ).toEqual( { action: 'store', result: 'no-target', prevent: false } );
} );

test( 'on the Steam store, finding something doesn\'t start a popup wait', () =>
{
	const target = SteamDbPopup();
	const { clock, session } = Session( { site: 'steam', target } );
	session.Decide( { action: 'store' }, SETTINGS );
	target.find = () => null;
	clock.time += 100;

	expect( session.Decide( { action: 'store' }, SETTINGS ).plan ).toMatchObject( { prevent: false } );
} );

/** A page that can be told it changed, and timers that run when the test says so */
const WaitingPage = ( clock ) =>
{
	const page = { changed: null, stopped: 0, carried: [], timer: null, cleared: 0 };
	page.how = {
		watch: ( changed ) => ( page.changed = changed, () => page.stopped++ ),
		setTimer: ( run, ms ) => ( page.timer = { run, ms } ),
		clearTimer: () => page.cleared++,
		carry: ( plan, at ) => page.carried.push( { plan, at } ),
	};
	return page;
};

const StartWaiting = () =>
{
	const popup = SteamDbPopup();
	const { clock, session, page } = Session( { target: popup } );
	session.Decide( { action: 'store' }, SETTINGS );
	popup.find = () => null;
	clock.time += 200;

	const { plan: waiting } = session.Decide( { action: 'store' }, SETTINGS );
	session.Wait( () => ( { action: 'store' } ), () => SETTINGS, waiting, { carry: page.how.carry } );
	return { popup, clock, session, page, waiting };
};

test( 'waiting: the press is carried out once the popup is back, and the wait stops', () =>
{
	const { popup, clock, page } = StartWaiting();
	const real = SteamDbPopup();

	expect( page.timer.ms ).toBe( 1000 );

	// Changes that still show no popup change nothing
	clock.time += 50;
	page.changed();
	expect( page.carried ).toEqual( [] );

	popup.find = real.find;
	clock.time += 50;
	page.changed();

	expect( page.carried ).toHaveLength( 1 );
	expect( page.carried[ 0 ].plan ).toMatchObject( { result: null, run: { open: STORE_LINK } } );
	expect( page.carried[ 0 ].at ).toBe( clock.time );
	expect( page.stopped ).toBe( 1 );
	expect( page.cleared ).toBe( 1 );

	// A late timer or change does nothing more
	page.timer.run();
	page.changed();
	expect( page.carried ).toHaveLength( 1 );
} );

test( 'waiting: when the popup never comes back, the plan as it was is carried out when the time is up', () =>
{
	const { clock, page, waiting } = StartWaiting();

	clock.time += 1000;
	page.timer.run();

	expect( page.carried ).toEqual( [ { plan: waiting, at: clock.time } ] );
	expect( page.stopped ).toBe( 1 );
} );

test( 'waiting: settings gone when the time is up means the press is dropped, not carried out', () =>
{
	const popup = SteamDbPopup();
	const { clock, session, page } = Session( { target: popup } );
	session.Decide( { action: 'store' }, SETTINGS );
	popup.find = () => null;
	clock.time += 200;

	const { plan: waiting } = session.Decide( { action: 'store' }, SETTINGS );
	let settings = SETTINGS;
	let dropped = 0;
	session.Wait( () => ( { action: 'store' } ), () => settings, waiting, { carry: page.how.carry, dropped: () => dropped++ } );

	settings = null;
	page.timer.run();

	expect( page.carried ).toEqual( [] );
	expect( dropped ).toBe( 1 );
	expect( page.stopped ).toBe( 1 );
} );

test( 'waiting: a popup that\'s back but can\'t do the action is carried out as not here', () =>
{
	const { popup, page } = StartWaiting();
	popup.find = Target( { wishlist: { how: 'click', element: button, flash: button } }, button ).find;
	page.changed();

	expect( page.carried[ 0 ].plan ).toMatchObject( { result: 'not-here' } );
} );

// Press: one key from the key to carrying it out. The key is a plain object, the page is the same stand-ins as above.
const Key = ( code ) => ( { code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false } );

/**
 * A page for Press, with pretend parts for PageBridge.Perform: what it was told to hold, record, send and flash, the
 * settings it's given as a function, and a way for Steam's page to answer (answers) or for the extension to (storeAnswer)
 */
const Pressing = ( { settings = SETTINGS, target = SteamDbPopup(), site = 'steamdb', pageAnswers = true, Make } = {} ) =>
{
	const { clock, session, page } = Session( { target, site, Make } );
	const seen = { held: 0, records: [], sent: [], flashes: [], dispatched: [], settings, listeners: {} };

	const edges = {
		flash: ( element, ok ) => seen.flashes.push( ok ),
		warn: () => {},
		start: ( plan ) => ( { id: `press-${seen.records.length}`, record: ( result ) => seen.records.push( { action: plan.action, result } ), settle: () => {} } ),
		follow: () => ( { flash: ( ok ) => seen.flashes.push( ok ), settle: () => {}, setTimer: () => 0, clearTimer: () => {} } ),
		page: () => ( {
			listen: ( type, handler ) => ( seen.listeners[ type ] = handler, () => delete seen.listeners[ type ] ),

			// Steam's page answers while it is being sent, like a button does, when the test says so
			dispatch: ( name, attributes ) =>
			{
				seen.dispatched.push( name );

				if( pageAnswers )
				{
					seen.listeners[ PageBridge.AnswerEvent( 'done', attributes[ PageBridge.ATTRIBUTES.press ] ) ]?.();
				}
			},
		} ),
		sendStore: ( url, background ) => ( seen.sent.push( { url, background } ), new Promise( () => {} ) ),
		openDirect: () => {},
		click: () => {},
	};

	const press = ( code ) => session.Press( Key( code ), {
		focus: { tag: 'body' },
		settings: () => seen.settings,
		hold: () => seen.held++,
		edges,
	} );

	return { clock, target, session, page, seen, press };
};

test( 'a press is carried out at once, and holds the key', () =>
{
	const { seen, press } = Pressing();

	press( 'KeyQ' );

	expect( seen.sent ).toEqual( [ { url: STORE_LINK, background: true } ] );
	expect( seen.records, 'recorded as waiting for the answer' ).toEqual( [ { action: 'store', result: 'waiting' } ] );
	expect( seen.held ).toBe( 1 );
} );

test( 'nothing happens before the settings have loaded, or for a key that isn\'t a shortcut', () =>
{
	const { target, seen, press } = Pressing( { settings: null } );

	press( 'KeyQ' );
	seen.settings = SETTINGS;
	press( 'KeyZ' );

	expect( seen.sent ).toEqual( [] );
	expect( seen.records ).toEqual( [] );
	expect( seen.held ).toBe( 0 );
	expect( target.searched, 'the page wasn\'t searched' ).toBe( 0 );
} );

test( 'a redrawn SteamDB popup: the key is held once, waited for, and carried out without holding it again', () =>
{
	const popup = SteamDbPopup();
	const { clock, seen, page, press, session } = Pressing( { target: popup } );

	// The popup is seen once (deciding starts nothing, so no cooldown)
	session.Decide( { action: 'store' }, SETTINGS );

	popup.find = () => null;
	clock.time += 200;
	press( 'KeyQ' );

	expect( seen.held ).toBe( 1 );
	expect( seen.sent ).toEqual( [] );
	expect( page.timer.ms ).toBe( 1000 );

	popup.find = SteamDbPopup().find;
	page.changed();

	expect( seen.sent ).toEqual( [ { url: STORE_LINK, background: true } ] );
	expect( seen.held, 'it was held already' ).toBe( 1 );
} );

// content.js passes only the page's parts. Joining them to the session (the cooldown starts, and the group is freed when
// the page answers) happens in Press, so it is checked here, through the real Perform
test.describe( 'a Steam press, joined to the session', () =>
{
	const Wishlisting = ( options ) => Pressing( { site: 'steam', target: Target( { wishlist: { how: 'page-click', element: button, flash: button } } ), ...options } );

	test( 'the page answers, the group is freed, and the next press goes through once its cooldown is over', () =>
	{
		const { clock, seen, press } = Wishlisting();

		press( 'KeyW' );
		expect( seen.records ).toEqual( [ { action: 'wishlist', result: 'done' } ] );

		// Still inside the cooldown: refused. After it: allowed, although less than the time the group would stay busy
		clock.time += 100;
		press( 'KeyW' );
		expect( seen.records.at( -1 ) ).toEqual( { action: 'wishlist', result: 'cooldown' } );

		clock.time += 500;
		press( 'KeyW' );
		expect( seen.records.at( -1 ) ).toEqual( { action: 'wishlist', result: 'done' } );
	} );

	test( 'while the page hasn\'t answered, the group stays shut past the cooldown', () =>
	{
		const { clock, seen, press } = Wishlisting( { pageAnswers: false } );

		press( 'KeyW' );
		expect( seen.records ).toEqual( [ { action: 'wishlist', result: 'waiting' } ] );

		clock.time += 700;
		press( 'KeyW' );
		expect( seen.records.at( -1 ) ).toEqual( { action: 'wishlist', result: 'steam-busy' } );
		expect( seen.dispatched ).toHaveLength( 1 );
	} );
} );

// While a key waits for SteamDB's popup, settings can go missing (a failed read) or the shortcut can be turned off
// (in another tab). Either way the press is dropped, and nothing throws.
test.describe( 'a key waiting for a redrawn popup, when the settings change under it', () =>
{
	const Waiting = () =>
	{
		const popup = SteamDbPopup();
		const pressing = Pressing( { target: popup } );

		pressing.session.Decide( { action: 'store' }, SETTINGS );
		popup.find = () => null;
		pressing.clock.time += 200;
		pressing.press( 'KeyQ' );

		return { ...pressing, popup };
	};

	test( 'settings that can\'t be read any more: the press is dropped, the watching stops, and nothing throws', () =>
	{
		const { popup, seen, page } = Waiting();

		seen.settings = null;
		popup.find = SteamDbPopup().find;

		expect( () => page.changed() ).not.toThrow();
		expect( seen.sent ).toEqual( [] );
		expect( page.stopped ).toBe( 1 );

		// The key was kept from the page, so the report says what became of it: once
		expect( seen.records ).toEqual( [ { action: 'store', result: 'dropped' } ] );

		// The timer running out later doesn't carry it out, or record it again
		page.timer.run();
		expect( seen.sent ).toEqual( [] );
		expect( seen.records ).toHaveLength( 1 );
	} );

	test( 'settings missing when the time runs out: the press is dropped', () =>
	{
		const { seen, page } = Waiting();

		seen.settings = null;
		page.timer.run();

		expect( seen.sent ).toEqual( [] );
		expect( seen.records ).toEqual( [ { action: 'store', result: 'dropped' } ] );
	} );

	test( 'the shortcut turned off meanwhile: the press is dropped, not carried out', () =>
	{
		const { popup, seen, page } = Waiting();

		seen.settings = NormalizeSettings( { shortcuts: { store: null } } );
		popup.find = SteamDbPopup().find;
		page.changed();

		expect( seen.sent ).toEqual( [] );
		expect( seen.records ).toEqual( [ { action: 'store', result: 'dropped' } ] );
		expect( page.stopped ).toBe( 1 );
	} );
} );

test( 'a new settings object means the shortcuts are judged again', () =>
{
	const { clock, seen, press } = Pressing();

	press( 'KeyQ' );
	expect( seen.sent ).toHaveLength( 1 );

	// Past the cooldown and the wait for an answer, so only the settings decide
	clock.time += STALE_MS + 100;
	seen.settings = NormalizeSettings( { shortcuts: { store: null } } );
	press( 'KeyQ' );
	expect( seen.sent, 'Store is off now' ).toHaveLength( 1 );

	seen.settings = SETTINGS;
	press( 'KeyQ' );
	expect( seen.sent ).toHaveLength( 2 );
} );

// The settings store hands out a new object for each change, so the shortcuts are judged once per object, not per key
test( 'the shortcuts are judged once per settings object, however many keys are pressed', () =>
{
	const scripts = LoadScripts( [ 'shared.js', 'rulebook.js', 'page-bridge.js', 'key-press.js' ] );
	const judge = scripts.JudgeSettings;
	let judged = 0;
	scripts.JudgeSettings = ( shortcuts ) => ( judged++, judge( shortcuts ) );

	const { clock, seen, press } = Pressing( { Make: scripts.PressSession } );

	press( 'KeyQ' );
	clock.time += STALE_MS + 100;
	press( 'KeyQ' );
	press( 'KeyZ' );
	expect( judged ).toBe( 1 );

	seen.settings = NormalizeSettings( {} );
	press( 'KeyQ' );
	expect( judged ).toBe( 2 );
} );
