// @ts-check
'use strict';

// shared.js: the shortcut rulebook and the browser-shortcut list, DetectPlatform and KeyLog's record rules, plus
// KeyGate from key-press.js, which puts the rulebook to work on each key press.
// Most rulebook tests pass the OS and browser in, so all six get checked on any machine.

const { test, expect } = require( '@playwright/test' );
const { NodePage, InstallFakeExtensionApi } = require( './helpers' );

/**
 * A full shortcut from a short one. `mod: true` means Cmd on a Mac and Ctrl elsewhere, like the browsers do.
 * It's needed inside the page, so it's added there as a script.
 */
const BUILD = `window.Build = ( s, platform ) =>
{
	const full = { label: s.code.replace( /^Key/, '' ), ctrl: false, alt: false, shift: false, meta: false, ...s };

	if( s.mod )
	{
		full[ platform.mac ? 'meta' : 'ctrl' ] = true;
	}

	delete full.mod;
	return full;
};`;

test.skip( ( { browserName } ) => browserName !== 'chromium', 'No browser needed, runs once' );

// The rulebook doesn't touch a page, so it runs in Node with a page-like evaluate (helpers.js), fresh for each test
const SCRIPTS = [ 'shared.js', 'page-bridge.js', 'key-press.js' ];
let page;
test.beforeEach( () =>
{
	page = NodePage( SCRIPTS, { code: [ BUILD ] } );
} );

const PLATFORMS = {
	'Chrome on Windows': { mac: false, windows: true, linux: false, firefox: false },
	'Firefox on Windows': { mac: false, windows: true, linux: false, firefox: true },
	'Chrome on a Mac': { mac: true, windows: false, linux: false, firefox: false },
	'Firefox on a Mac': { mac: true, windows: false, linux: false, firefox: true },
	'Chrome on Linux': { mac: false, windows: false, linux: true, firefox: false },
	'Firefox on Linux': { mac: false, windows: false, linux: true, firefox: true },
};

/** The rulebook's verdict for one shortcut on one platform */
const Judge = ( page, shortcut, platform, others = [] ) => page.evaluate( ( { shortcut, platform, others } ) => JudgeShortcut( Build( shortcut, platform ), {
	action: 'Wishlist',
	others: others.map( ( other ) => ( { name: other.name, shortcut: Build( other.shortcut, platform ) } ) ),
	platform,
} ), { shortcut, platform, others } );

/** The browser shortcut it clashes with on one platform */
const Clash = ( page, shortcut, platform ) => page.evaluate( ( { shortcut, platform } ) =>
	BrowserShortcutFor( Build( shortcut, platform ), platform ), { shortcut, platform } );

// One row per key that's treated differently somewhere. The reasons are in the order of PLATFORMS:
// Chrome and Firefox on Windows, on a Mac, then on Linux. An empty string means the key is fine there.
const TABLE = [
	// Cmd + Q on a Mac, Ctrl + Q in Firefox on Linux, Ctrl + Shift + Q in Firefox on Windows.
	// Chrome on Windows and Linux has no quit key at all.
	[ 'Ctrl or Cmd + Q', { code: 'KeyQ', mod: true }, [ '', '', 'reserved', 'reserved', '', 'reserved' ] ],
	[ 'Ctrl or Cmd + Shift + Q', { code: 'KeyQ', mod: true, shift: true }, [ '', 'reserved', '', '', '', '' ] ],

	// The Mac hides the app with Cmd + H and minimizes it with Cmd + M before the page sees either.
	// Elsewhere Ctrl + H opens the history, and Ctrl + M is free.
	[ 'Ctrl or Cmd + H', { code: 'KeyH', mod: true }, [ 'browser-clash', 'browser-clash', 'reserved', 'reserved', 'browser-clash', 'browser-clash' ] ],
	[ 'Ctrl or Cmd + M', { code: 'KeyM', mod: true }, [ '', '', 'reserved', 'reserved', '', '' ] ],

	// Taken everywhere, but for something else in each browser (the messages are checked below)
	[ 'Ctrl or Cmd + Shift + N', { code: 'KeyN', mod: true, shift: true }, [ 'reserved', 'reserved', 'reserved', 'reserved', 'reserved', 'reserved' ] ],
	[ 'Ctrl or Cmd + Shift + M', { code: 'KeyM', mod: true, shift: true }, [ 'browser-clash', 'browser-clash', 'browser-clash', 'browser-clash', 'browser-clash', 'browser-clash' ] ],

	// Firefox only
	[ 'Ctrl or Cmd + Shift + P', { code: 'KeyP', mod: true, shift: true }, [ '', 'reserved', '', 'reserved', '', 'reserved' ] ],
	[ '/', { code: 'Slash' }, [ '', 'browser-clash', '', 'browser-clash', '', 'browser-clash' ] ],

	// Chrome's Mac list only has F7, the other function keys are Windows and Linux ones
	[ 'F5', { code: 'F5' }, [ 'browser-clash', 'browser-clash', '', '', 'browser-clash', 'browser-clash' ] ],
	[ 'F7', { code: 'F7' }, [ 'browser-clash', 'browser-clash', 'browser-clash', 'browser-clash', 'browser-clash', 'browser-clash' ] ],
	[ 'Alt + Left', { code: 'ArrowLeft', alt: true }, [ 'browser-clash', 'browser-clash', '', '', 'browser-clash', 'browser-clash' ] ],
	[ 'Ctrl or Cmd + Comma', { code: 'Comma', mod: true }, [ '', '', 'browser-clash', 'browser-clash', '', '' ] ],

	// The Windows key (Cmd on a Mac) usually doesn't reach the browser outside a Mac. Mostly synced from one.
	[ 'Cmd or Windows key + K', { code: 'KeyK', meta: true }, [ 'other-os', 'other-os', '', '', 'other-os', 'other-os' ] ],
	[ 'Cmd or Windows key + F', { code: 'KeyF', meta: true }, [ 'other-os', 'other-os', 'browser-clash', 'browser-clash', 'other-os', 'other-os' ] ],

	[ 'Q', { code: 'KeyQ' }, [ '', '', '', '', '', '' ] ],
];

for( const [ name, shortcut, reasons ] of TABLE )
{
	test( `${name} on every OS and browser`, async() =>
	{
		const got = [];

		for( const platform of Object.values( PLATFORMS ) )
		{
			got.push( ( await Judge( page, shortcut, platform ) ).reason );
		}

		expect( got ).toEqual( reasons );
	} );
}

test( 'keys that are taken everywhere say what they do in each browser', async() =>
{
	for( const [ name, platform ] of Object.entries( PLATFORMS ) )
	{
		const shiftN = await Judge( page, { code: 'KeyN', mod: true, shift: true }, platform );
		const shiftM = await Judge( page, { code: 'KeyM', mod: true, shift: true }, platform );

		expect( shiftN.message, name ).toContain( platform.firefox ? 'reopen a closed window' : 'open a private window' );
		expect( shiftM.message, name ).toContain( platform.firefox ? 'open Responsive Design Mode' : 'switch to another profile' );
	}
} );

test( 'warnings use the Mac\'s own meanings on a Mac, and the Windows ones elsewhere', async() =>
{
	const mac = PLATFORMS[ 'Chrome on a Mac' ];
	const windows = PLATFORMS[ 'Chrome on Windows' ];

	expect( await Clash( page, { code: 'KeyY', mod: true }, mac ) ).toMatchObject( { does: 'open your history' } );
	expect( await Clash( page, { code: 'KeyY', mod: true }, windows ) ).toMatchObject( { does: 'redo' } );
	expect( await Clash( page, { code: 'KeyJ', mod: true, shift: true }, mac ) ).toMatchObject( { does: 'open your downloads' } );
	expect( await Clash( page, { code: 'KeyJ', mod: true, shift: true }, windows ) ).toMatchObject( { does: 'open the console' } );
	expect( await Clash( page, { code: 'KeyI', mod: true, alt: true }, mac ) ).toMatchObject( { does: 'open the developer tools' } );
	expect( await Clash( page, { code: 'BracketLeft', mod: true }, mac ) ).toMatchObject( { does: 'go back' } );
	expect( await Clash( page, { code: 'KeyJ', mod: true }, mac ) ).toBeNull();
} );

test( 'refuses Tab and Shift + Tab, which are needed to move around pages', async() =>
{
	for( const platform of Object.values( PLATFORMS ) )
	{
		expect( await Judge( page, { code: 'Tab' }, platform ) ).toMatchObject( { verdict: 'refused', reason: 'tab', message: expect.stringMatching( /^Tab is needed/ ) } );
		expect( await Judge( page, { code: 'Tab', shift: true }, platform ) ).toMatchObject( { verdict: 'refused', reason: 'tab', message: expect.stringMatching( /^Shift \+ Tab is needed/ ) } );

		// Ctrl + Tab is the browser's, so it's refused for that reason instead
		expect( await Judge( page, { code: 'Tab', ctrl: true }, platform ) ).toMatchObject( { verdict: 'refused', reason: 'reserved' } );
	}
} );

test( 'refuses a key without a key code', async() =>
{
	expect( await Judge( page, { code: '' }, PLATFORMS[ 'Chrome on Windows' ] ) ).toMatchObject( { verdict: 'refused', reason: 'no-code' } );
} );

test( 'refuses a key that wins for another action, and names that action', async() =>
{
	const others = [ { name: 'Store', shortcut: { code: 'KeyQ' } }, { name: 'Follow', shortcut: { code: 'KeyE' } } ];
	const judged = await Judge( page, { code: 'KeyQ' }, PLATFORMS[ 'Chrome on Linux' ], others );

	expect( judged ).toEqual( { verdict: 'refused', reason: 'duplicate', message: 'Q is already used by Store. Pick another key.' } );

	// Same key with a modifier is a different shortcut
	expect( await Judge( page, { code: 'KeyQ', shift: true }, PLATFORMS[ 'Chrome on Linux' ], others ) ).toMatchObject( { verdict: 'ok' } );
} );

test( 'a browser-clash warning says which action takes over', async() =>
{
	const judged = await Judge( page, { code: 'KeyF', mod: true }, PLATFORMS[ 'Chrome on Windows' ] );

	expect( judged ).toEqual( {
		verdict: 'warned',
		reason: 'browser-clash',
		message: 'Ctrl + F is also the browser\'s shortcut to find in the page. On SteamDB popups and the Steam store, it will do Wishlist instead.',
	} );
} );

test( 'a turned-off shortcut and the default keys are fine everywhere', async() =>
{
	for( const [ name, platform ] of Object.entries( PLATFORMS ) )
	{
		const verdicts = await page.evaluate( ( platform ) => [ null, ...Object.values( DEFAULT_SETTINGS.shortcuts ) ]
			.map( ( s ) => JudgeShortcut( s, { action: 'Store', platform } ).verdict ), platform );

		expect( verdicts, name ).toEqual( [ 'ok', 'ok', 'ok', 'ok', 'ok', 'ok' ] );
	}
} );

test( 'works out the OS and browser from what the browser reports', async() =>
{
	const Detect = ( nav ) => page.evaluate( ( nav ) => DetectPlatform( nav ), nav );
	const firefox = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0';
	const chrome = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

	expect( await Detect( { platform: 'Win32', userAgent: firefox } ) ).toEqual( PLATFORMS[ 'Firefox on Windows' ] );
	expect( await Detect( { platform: 'Linux x86_64', userAgent: chrome } ) ).toEqual( PLATFORMS[ 'Chrome on Linux' ] );
	expect( await Detect( { platform: 'MacIntel', userAgent: chrome } ) ).toEqual( PLATFORMS[ 'Chrome on a Mac' ] );

	// Some browsers leave platform empty, then the user agent decides
	expect( await Detect( { platform: '', userAgent: firefox } ) ).toEqual( PLATFORMS[ 'Firefox on Windows' ] );
} );

// Neither this PC nor GitHub runs a Mac, so the scripts are told they're on one. shared.js reads the platform as it loads,
// and this checks that the rulebook uses that by default when nothing is passed in.
test( 'by default the rulebook judges for the computer it runs on', async() =>
{
	page = NodePage( SCRIPTS, { navigator: { platform: 'MacIntel', userAgent: '' } } );

	const result = await page.evaluate( () => ( {
		mac: PLATFORM.mac,
		cmdH: JudgeShortcut( { code: 'KeyH', label: 'H', ctrl: false, alt: false, shift: false, meta: true }, { action: 'Store' } ),
	} ) );

	expect( result.mac ).toBe( true );
	expect( result.cmdH ).toMatchObject( { verdict: 'refused', reason: 'reserved', message: expect.stringMatching( /^Cmd \+ H is the browser's shortcut to hide the browser/ ) } );
} );

// Messages name the keys for the OS they were judged for, not the machine running this, so the table above
// can check wording for every OS too
test( 'messages name keys the way the judged OS does: Cmd and Option on a Mac, Win and Alt elsewhere', async() =>
{
	const cmdH = await Judge( page, { code: 'KeyH', mod: true }, PLATFORMS[ 'Chrome on a Mac' ] );
	const optionLeft = await Judge( page, { code: 'ArrowLeft', alt: true, mod: true }, PLATFORMS[ 'Chrome on a Mac' ] );
	const winK = await Judge( page, { code: 'KeyK', meta: true }, PLATFORMS[ 'Chrome on Windows' ] );

	expect( cmdH.message ).toMatch( /^Cmd \+ H is the browser's shortcut to hide the browser/ );
	expect( optionLeft.message ).toMatch( /^Option \+ Cmd \+ ArrowLeft is also the browser's shortcut to switch to the previous tab/ );
	expect( winK.message ).toMatch( /^Win \+ K uses the Windows key/ );
} );

// Who wins a shared key, decided only in shared.js. The shortcuts here are the defaults (Q W E R T) with changes.
const WithKeys = ( changes ) => `( () =>
{
	const shortcuts = JSON.parse( JSON.stringify( DEFAULT_SETTINGS.shortcuts ) );
	Object.assign( shortcuts, ${JSON.stringify( changes )} );
	return shortcuts;
} )()`;

test( 'JudgeSettings: with two actions on one key, only the later one is refused, naming the one that wins', async() =>
{
	// Ignore moved to W, which Wishlist (earlier in the list) already has
	const verdicts = await page.evaluate( `JudgeSettings( ${WithKeys( { ignore: { code: 'KeyW', label: 'W', ctrl: false, alt: false, shift: false, meta: false } } )}, ${JSON.stringify( PLATFORMS[ 'Chrome on Windows' ] )} )` );

	expect( verdicts.wishlist ).toMatchObject( { verdict: 'ok' } );
	expect( verdicts.ignore ).toEqual( { verdict: 'refused', reason: 'duplicate', message: 'W is already used by Wishlist. Pick another key.' } );
	expect( Object.keys( verdicts ) ).toEqual( [ 'store', 'wishlist', 'follow', 'ignore', 'ignoreElsewhere' ] );
} );

test( 'JudgeSettings: the defaults are fine on every OS and browser', async() =>
{
	for( const [ name, platform ] of Object.entries( PLATFORMS ) )
	{
		const verdicts = await page.evaluate( ( platform ) => JudgeSettings( DEFAULT_SETTINGS.shortcuts, platform ), platform );
		expect( Object.values( verdicts ).map( ( v ) => v.verdict ), name ).toEqual( [ 'ok', 'ok', 'ok', 'ok', 'ok' ] );
	}
} );

test( 'JudgeNewKey: a new key is refused if any other action has it, earlier or later in the list', async() =>
{
	const Judge = ( id, code ) => page.evaluate( `JudgeNewKey( '${id}', { code: '${code}', label: '${code.slice( 3 )}', ctrl: false, alt: false, shift: false, meta: false }, DEFAULT_SETTINGS.shortcuts )` );

	// Q is Store's (earlier), R is Ignore's (later)
	expect( await Judge( 'wishlist', 'KeyQ' ) ).toMatchObject( { verdict: 'refused', message: 'Q is already used by Store. Pick another key.' } );
	expect( await Judge( 'wishlist', 'KeyR' ) ).toMatchObject( { verdict: 'refused', message: 'R is already used by Ignore. Pick another key.' } );

	// Its own current key is fine, and so is a free one
	expect( await Judge( 'wishlist', 'KeyW' ) ).toMatchObject( { verdict: 'ok' } );
	expect( await Judge( 'wishlist', 'KeyG' ) ).toMatchObject( { verdict: 'ok' } );
} );

test( 'ActionForKey: a shortcut the rulebook refuses does nothing, a warned one still works', async() =>
{
	const Press = ( shortcuts, event, platform ) => page.evaluate( `ActionForKey( ${JSON.stringify( event )}, ${shortcuts}, JudgeSettings( ${shortcuts}, ${JSON.stringify( platform )} ) )` );
	const shiftTab = { code: 'Tab', label: 'Tab', ctrl: false, alt: false, shift: true, meta: false };
	const winK = { code: 'KeyK', label: 'K', ctrl: false, alt: false, shift: false, meta: true };
	const Event = ( s ) => ( { code: s.code, ctrlKey: s.ctrl, altKey: s.alt, shiftKey: s.shift, metaKey: s.meta } );

	expect( await Press( WithKeys( { store: shiftTab } ), Event( shiftTab ), PLATFORMS[ 'Chrome on Windows' ] ) ).toBeUndefined();

	// A Cmd shortcut synced from a Mac only gets a warning on Windows, so it stays active
	expect( await Press( WithKeys( { store: winK } ), Event( winK ), PLATFORMS[ 'Chrome on Windows' ] ) ).toBe( 'store' );
} );

test( 'ActionForKey: the first action in the list wins a shared key, and a turned-off one matches nothing', async() =>
{
	const Press = ( shortcuts, code ) => page.evaluate( `ActionForKey( { code: '${code}', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, ${shortcuts} )` );
	const w = { code: 'KeyW', label: 'W', ctrl: false, alt: false, shift: false, meta: false };

	expect( await Press( 'DEFAULT_SETTINGS.shortcuts', 'KeyR' ) ).toBe( 'ignore' );
	expect( await Press( WithKeys( { ignore: w } ), 'KeyW' ) ).toBe( 'wishlist' );
	expect( await Press( WithKeys( { wishlist: null } ), 'KeyW' ) ).toBeUndefined();
	expect( await Press( 'DEFAULT_SETTINGS.shortcuts', 'KeyG' ) ).toBeUndefined();
} );

// The key gate: should a key press count, and as which action
test( 'KeyGate: only text boxes count as typing, so a focused checkbox or button doesn\'t block shortcuts', async() =>
{
	const Gate = ( focus, key = {} ) => page.evaluate( ( [ focus, key ] ) => KeyGate(
		{ code: 'KeyW', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...key },
		{ focus, shortcuts: DEFAULT_SETTINGS.shortcuts, verdicts: JudgeSettings( DEFAULT_SETTINGS.shortcuts ) } ), [ focus, key ] );

	const typing = [
		{ tag: 'textarea' },
		{ tag: 'select' },
		{ tag: 'div', editable: true },
		...[ 'text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week' ].map( ( type ) => ( { tag: 'input', type } ) ),
		// An input with no type is a text box
		{ tag: 'input', type: '' },
	];

	const notTyping = [
		{ tag: '' },
		{ tag: 'body' },
		{ tag: 'a' },
		{ tag: 'button' },
		...[ 'checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image' ].map( ( type ) => ( { tag: 'input', type } ) ),
	];

	for( const focus of typing )
	{
		expect( await Gate( focus ), JSON.stringify( focus ) ).toEqual( { skip: 'typing', action: 'wishlist' } );
	}

	for( const focus of notTyping )
	{
		expect( await Gate( focus ), JSON.stringify( focus ) ).toEqual( { action: 'wishlist' } );
	}
} );

test( 'KeyGate: repeats, composing and keys that aren\'t shortcuts are skipped, each with its reason', async() =>
{
	const Gate = ( key, shortcuts = 'DEFAULT_SETTINGS.shortcuts' ) => page.evaluate( `KeyGate(
		${JSON.stringify( { code: 'KeyW', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...key } )},
		{ focus: { tag: 'body' }, shortcuts: ${shortcuts}, verdicts: JudgeSettings( ${shortcuts} ) } )` );

	expect( await Gate( { repeat: true } ) ).toEqual( { skip: 'repeat' } );
	expect( await Gate( { isComposing: true } ) ).toEqual( { skip: 'composing', action: 'wishlist' } );
	expect( await Gate( { isComposing: true, code: 'KeyG' } ) ).toEqual( { skip: 'composing' } );
	expect( await Gate( { code: 'KeyG' } ) ).toEqual( { skip: 'no-shortcut' } );
	expect( await Gate( { code: 'KeyQ' } ) ).toEqual( { action: 'store' } );

	// A refused shortcut is no shortcut at all: Shift + Tab, saved before 1.5.4
	const shiftTab = { code: 'Tab', label: 'Tab', ctrl: false, alt: false, shift: true, meta: false };
	expect( await Gate( { code: 'Tab', shiftKey: true }, WithKeys( { store: shiftTab } ) ) ).toEqual( { skip: 'no-shortcut' } );
} );

// KeyLog's rules for the bug report records, through Start and read, on the pretend extension storage
test.describe( 'KeyLog records', () =>
{
	test.beforeEach( () =>
	{
		page = NodePage( SCRIPTS, { before: [ [ InstallFakeExtensionApi, {} ] ] } );
	} );

	/**
	 * Records each press in turn, [ action, result, site ], and gives back what's stored as "action result",
	 * plus how many times storage was written
	 */
	const Recorded = ( presses ) => page.evaluate( async( presses ) =>
	{
		for( const [ action, result, site = 'steam' ] of presses )
		{
			await KeyLog.Start( { action, site } ).record( result );
		}

		return { list: ( await KeyLog.read() ).map( ( r ) => `${r.action} ${r.result}${r.site === 'steamdb' ? ' (steamdb)' : ''}` ), writes: window.__writes };
	}, presses );

	test( 'a record has when, which site, which action and the result', async() =>
	{
		const [ record ] = await page.evaluate( async() =>
		{
			await KeyLog.Start( { action: 'store', site: 'steamdb' } ).record( 'done' );
			return KeyLog.read();
		} );

		expect( record ).toMatchObject( { site: 'steamdb', action: 'store', result: 'done' } );
		expect( record.id ).toEqual( expect.any( String ) );
		expect( new Date( record.time ).toISOString() ).toBe( record.time );
	} );

	test( 'a run of typing is one record, so typing a search can\'t push a failed press out', async() =>
	{
		const { list } = await Recorded( [
			[ 'wishlist', 'no-target' ],
			...[ 'store', 'wishlist', 'follow', 'ignore', 'store', 'wishlist', 'follow', 'ignore', 'store', 'wishlist', 'follow', 'ignore' ].map( ( action ) => [ action, 'typing' ] ),
		] );

		// The run's first record, saying when it started
		expect( list ).toEqual( [ 'wishlist no-target', 'store typing' ] );
	} );

	test( 'a run of steam-off presses is one record too, and continuing a run writes nothing', async() =>
	{
		const { list, writes } = await Recorded( [ [ 'wishlist', 'steam-off' ], [ 'ignore', 'steam-off' ] ] );
		expect( list ).toEqual( [ 'wishlist steam-off' ] );

		const more = await Recorded( [ [ 'store', 'steam-off' ] ] );
		expect( more.writes ).toBe( writes );
	} );

	test( 'typing on another site, or after another press, starts a new record', async() =>
	{
		const { list } = await Recorded( [
			[ 'store', 'typing' ],
			[ 'store', 'typing', 'steamdb' ],
			[ 'wishlist', 'done' ],
			[ 'store', 'typing' ],
		] );

		expect( list ).toEqual( [ 'store typing', 'store typing (steamdb)', 'wishlist done', 'store typing' ] );
	} );

	test( 'only the last 10 are kept', async() =>
	{
		const { list } = await Recorded( Array.from( { length: 14 }, ( _, i ) => [ i % 2 ? 'store' : 'wishlist', 'done' ] ) );

		expect( list ).toHaveLength( 10 );
	} );

	test( 'a press that fails later is settled in its own record, and a record that\'s gone stays gone', async() =>
	{
		const result = await page.evaluate( async() =>
		{
			const first = KeyLog.Start( { action: 'store', site: 'steam' } );
			const second = KeyLog.Start( { action: 'wishlist', site: 'steam' } );
			await first.record( 'done' );
			await second.record( 'done' );
			await second.settle( 'page-unavailable' );
			const settled = ( await KeyLog.read() ).map( ( r ) => `${r.action} ${r.result}` );

			// Pushed out of the list by ten more, then settled: nothing to settle, nothing written
			for( let i = 0; i < 10; i++ )
			{
				await KeyLog.Start( { action: 'follow', site: 'steam' } ).record( i % 2 ? 'done' : 'no-target' );
			}

			const writes = window.__writes;
			await first.settle( 'no-answer' );
			return { settled, nothingWritten: window.__writes === writes, gone: ( await KeyLog.read() ).every( ( r ) => r.action === 'follow' ) };
		} );

		expect( result.settled ).toEqual( [ 'store done', 'wishlist page-unavailable' ] );
		expect( result.nothingWritten ).toBe( true );
		expect( result.gone ).toBe( true );
	} );

	// W, E and R on a SteamDB popup without the SteamDB extension are three different questions; R five times is one
	test( 'a run of not-here presses is one record per key', async() =>
	{
		const { list } = await Recorded( [
			...[ 1, 2, 3, 4, 5 ].map( () => [ 'ignore', 'not-here', 'steamdb' ] ),
			[ 'wishlist', 'not-here', 'steamdb' ], [ 'follow', 'not-here', 'steamdb' ], [ 'ignore', 'not-here', 'steamdb' ],
		] );

		expect( list ).toEqual( [ 'ignore not-here (steamdb)', 'wishlist not-here (steamdb)', 'follow not-here (steamdb)', 'ignore not-here (steamdb)' ] );
	} );

	test( 'Clear removes them all', async() =>
	{
		const after = await page.evaluate( async() =>
		{
			await KeyLog.Start( { action: 'store', site: 'steam' } ).record( 'done' );
			await KeyLog.clear();
			return KeyLog.read();
		} );

		expect( after ).toEqual( [] );
	} );
} );
