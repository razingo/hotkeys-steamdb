// @ts-check
'use strict';

// How the scripts fit together: what each one shares, what its "Needs:" line says, and the names the page and the scripts
// agree on. Found by running the real scripts, so nothing can leak by accident.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { ROOT, LoadScripts, Shared, Read, manifest } = require( './helpers' );

// What each script needs loaded first to run in Node. The ones that need a page (content.js, options.js and so on)
// aren't here: they share nothing, and SharedNames reads them as text instead.
const LOADS_AFTER = {
	'shared.js': [],
	'rulebook.js': [ 'shared.js' ],
	'store.js': [ 'shared.js' ],
	'hover-target.js': [],
	'page-bridge.js': [],
	'key-press.js': [ 'shared.js', 'rulebook.js', 'page-bridge.js' ],
	'key-recorder.js': [ 'shared.js', 'rulebook.js' ],
	'settings-page.js': [ 'shared.js', 'rulebook.js', 'key-recorder.js' ],
	'diagnostics.js': [ 'shared.js', 'rulebook.js', 'store.js' ],
};

/**
 * The names a script shares with the others: what it adds to the global space when it's loaded, in the order it
 * defines them. Found by running the real script, so nothing it leaks by accident can hide. A script that needs a page
 * can't run in Node, so its `var`s are read from its text.
 */
const SharedNames = ( file ) =>
{
	if( file in LOADS_AFTER )
	{
		const before = new Set( Object.keys( LoadScripts( LOADS_AFTER[ file ], { dir: ROOT } ) ) );
		return Object.keys( LoadScripts( [ ...LOADS_AFTER[ file ], file ], { dir: ROOT } ) ).filter( ( name ) => !before.has( name ) );
	}

	return [ ...Read( file ).matchAll( /^var (?:(\w+)|\{ ([\w, ]+) \})/gm ) ].flatMap( ( match ) => match[ 1 ] ? [ match[ 1 ] ] : match[ 2 ].split( ', ' ) );
};

// The names page-bridge.js and steam-page-click.js agree on are checked by sending every event to the real page
// script, in tests/steam-store.spec.js. This is just the shape of an answer's name.
test( 'an answer name is the answer and the press id', () =>
{
	const { PageBridge } = Shared( 'page-bridge.js' );

	expect( PageBridge.EVENTS.length ).toBeGreaterThan( 0 );
	expect( PageBridge.AnswerEvent( 'done', 'x1' ) ).toBe( 'hotkeys-steamdb:done:x1' );
} );

// A new setting is one line in SETTINGS plus one control marked with its id, which options.js wires up by itself
test( 'every setting in SETTINGS has exactly one control on the settings page, of its kind, and every control a setting', () =>
{
	const { SETTINGS } = Shared( 'shared.js' );
	const TYPES = { switch: 'checkbox', slider: 'range' };
	const controls = [ ...Read( 'options.html' ).matchAll( /<input type="(\w+)"[^>]*data-setting="(\w+)"/g ) ].map( ( [ , type, id ] ) => `${id} ${type}` );

	expect( SETTINGS.length ).toBeGreaterThan( 0 );
	expect( controls.sort() ).toEqual( SETTINGS.map( ( { id, kind } ) => `${id} ${TYPES[ kind ]}` ).sort() );
} );

test( 'every element options.js and tabs.js look up exists in options.html', () =>
{
	const ids = new Set( [ ...Read( 'options.html' ).matchAll( /\bid="([\w-]+)"/g ) ].map( ( match ) => match[ 1 ] ) );

	for( const file of [ 'options.js', 'tabs.js' ] )
	{
		for( const [ , id ] of Read( file ).matchAll( /getElementById\( '([\w-]+)' \)/g ) )
		{
			expect( ids.has( id ), `#${id} (used by ${file}) is in options.html` ).toBe( true );
		}
	}
} );

test( 'every shortcut action has a default key and a cooldown group with a length', () =>
{
	const { SHORTCUT_ACTIONS, DEFAULT_SETTINGS, CooldownsOf } = Shared( 'shared.js' );
	const lengths = CooldownsOf( DEFAULT_SETTINGS );

	expect( Object.keys( DEFAULT_SETTINGS.shortcuts ).sort() ).toEqual( SHORTCUT_ACTIONS.map( ( { id } ) => id ).sort() );

	// Each action starts on its own letter, which is where the defaults come from
	const letters = SHORTCUT_ACTIONS.map( ( { defaultKey } ) => defaultKey );
	expect( letters.every( ( letter ) => /^[A-Z]$/.test( letter ) ) ).toBe( true );
	expect( new Set( letters ).size ).toBe( letters.length );

	for( const { id, defaultKey } of SHORTCUT_ACTIONS )
	{
		expect( DEFAULT_SETTINGS.shortcuts[ id ], `${id} starts on ${defaultKey}` ).toMatchObject( { code: `Key${defaultKey}`, label: defaultKey } );
	}

	for( const { id, cooldown } of SHORTCUT_ACTIONS )
	{
		expect( lengths[ cooldown ], `${id}'s cooldown group ${cooldown} has a length` ).toBeGreaterThan( 0 );
	}
} );

// Firefox runs each content script file separately: a top-level const or let in a helper script
// can't be seen from content.js, which then stops working (this happened before 1.5.0)
test( 'every content script helper declares its top-level names with var, so Firefox content scripts can see them', () =>
{
	for( const file of [ 'shared.js', 'rulebook.js', 'store.js', 'hover-target.js', 'key-press.js', 'page-bridge.js' ] )
	{
		const source = fs.readFileSync( path.join( ROOT, file ), 'utf8' );
		const topLevel = source.split( '\n' ).filter( ( line ) => /^(const|let|class)\s/.test( line ) );

		expect( topLevel, file ).toEqual( [] );
	}
} );

// Everything else in hover-target.js stays inside it, so it can't clash with names in the page or other scripts
// content.js says which site it is (FindHoverTarget( site )), so the finders can be tested on any mock page
test( 'hover-target.js is told the site and never reads the address bar for it', () =>
{
	expect( Read( 'hover-target.js' ) ).not.toMatch( /location\.hostname/ );
} );

// hover-target.js loads before page-bridge.js, so it writes the names of the ways itself. They have to be in HOW.
test( 'every way hover-target.js says an action is done is one page-bridge.js knows', () =>
{
	const source = Read( 'hover-target.js' );
	const used = new Set( [ ...source.matchAll( /how: '([\w-]+)'/g ), ...source.matchAll( /PressButtons\( '([\w-]+)'/g ) ].map( ( match ) => match[ 1 ] ) );
	const { PageBridge } = Shared( 'page-bridge.js' );

	expect( used.size, 'it found some' ).toBeGreaterThan( 2 );

	for( const how of used )
	{
		expect( PageBridge.HOWS, how ).toContain( how );
	}
} );

// The helper scripts keep their top-level names to a few each (everything else is inside the script, because in
// Firefox all content scripts share one global space). shared.js is the exception, it's the common vocabulary.
test( 'each script shares exactly these names, and nothing leaks', () =>
{
	const SHARES = {
		'rulebook.js': [ 'DetectPlatform', 'PLATFORM', 'ModifierNames', 'FormatShortcut', 'BROWSER_SHORTCUTS', 'BrowserShortcutFor', 'JudgeShortcut', 'JudgeSettings', 'JudgeNewKey', 'ActionForKey' ],
		'hover-target.js': [ 'FindHoverTarget' ],
		'page-bridge.js': [ 'PageBridge' ],
		'key-press.js': [ 'KeyGate', 'DecidePress', 'PressSession' ],
		'key-recorder.js': [ 'RecordKey', 'RECORDER_START' ],
		'settings-page.js': [ 'SETTINGS_PAGE_START', 'SettingsPage', 'RowView', 'SecondsText', 'ApplyChange', 'PageView', 'SettingsView' ],
		'store.js': [ 'KeyLog', 'SettingsStore' ],
		'diagnostics.js': [ 'KEY_RESULTS', 'BrowserName', 'BugReportDetails', 'BugReportText' ],
	};

	for( const [ file, names ] of Object.entries( SHARES ) )
	{
		expect( SharedNames( file ), file ).toEqual( names );
	}

	// Scripts that run in a page add nothing at all
	for( const file of [ 'content.js', 'steam-page-click.js', 'tabs.js', 'options.js' ] )
	{
		expect( SharedNames( file ), file ).toEqual( [] );
	}
} );

// KEY_RESULT_KINDS (shared.js) says who makes each result and which ones collapse into a run in the key log. The
// bug report explains each in words (KEY_RESULTS), and the modules that make results list theirs, so all of these
// are checked against each other: no result without a maker or a sentence, no maker without a result.
test( 'every result a key press can be recorded with is in KEY_RESULT_KINDS, made by who it says, and has a sentence in KEY_RESULTS', () =>
{
	const sandbox = Shared( 'shared.js', 'rulebook.js', 'page-bridge.js', 'key-press.js', 'diagnostics.js' );
	const kinds = sandbox.KEY_RESULT_KINDS;
	const MadeBy = ( who ) => Object.keys( kinds ).filter( ( result ) => kinds[ result ].by.includes( who ) ).sort();

	expect( Object.keys( kinds ).sort() ).toEqual( Object.keys( sandbox.KEY_RESULTS ).sort() );
	expect( [ ...sandbox.DecidePress.RESULTS ].sort(), 'key-press.js' ).toEqual( [ ...MadeBy( 'press' ), ...MadeBy( 'gate' ) ].sort() );
	expect( [ ...sandbox.PageBridge.RESULTS ].sort(), 'page-bridge.js' ).toEqual( MadeBy( 'bridge' ) );
} );

test( 'the results that collapse into a run are real results, and say how', () =>
{
	const { KEY_RESULT_KINDS } = Shared( 'shared.js' );
	const collapsing = Object.entries( KEY_RESULT_KINDS ).filter( ( [ , kind ] ) => 'run' in kind );

	expect( collapsing.map( ( [ result ] ) => result ).sort() ).toEqual( [ 'not-here', 'steam-off', 'typing' ] );

	for( const [ result, kind ] of collapsing )
	{
		expect( [ 'site', 'site-and-key' ], result ).toContain( kind.run );
	}
} );

// SettingsPage says what it wants done as effects, and options.js looks for each by name. One that options.js doesn't
// know throws, and this keeps the two lists the same, so a new effect can't be added on one side only.
test( 'options.js handles every effect SettingsPage can ask for, and no other', () =>
{
	const typedef = Read( 'settings-page.js' ).replace( /\n\s*\*\s*/g, ' ' );
	const asked = [ ...typedef.slice( typedef.indexOf( '@typedef {{change:' ), typedef.indexOf( '} SettingsPageEffect' ) ).matchAll( /(?:@typedef \{|\| )\{(\w+):/g ) ].map( ( match ) => match[ 1 ] );
	const dispatch = Read( 'options.js' );
	const handled = [ ...dispatch.slice( dispatch.indexOf( 'const Dispatch =' ) ).matchAll( /'(\w+)' in effect/g ) ].map( ( match ) => match[ 1 ] );

	expect( asked.length, 'it found the list' ).toBeGreaterThan( 8 );
	expect( handled.sort() ).toEqual( asked.sort() );
} );

// The scripts share names without imports, so each one's "Needs:" line is the map of what it takes from the others.
// This keeps every map exact: every shared name a file uses is listed, and nothing it doesn't use.
test( 'every script\'s "Needs:" line lists exactly the shared names it uses', () =>
{
	const files = [ 'shared.js', 'rulebook.js', 'store.js', 'hover-target.js', 'key-press.js', 'page-bridge.js', 'content.js', 'steam-page-click.js',
		'background.js', 'key-recorder.js', 'settings-page.js', 'diagnostics.js', 'tabs.js', 'options.js' ];
	const Code = ( file ) => Read( file ).replace( /\/\*[\s\S]*?\*\//g, '' ).replace( /^\s*\/\/.*$/gm, '' );
	const sharedBy = Object.fromEntries( files.map( ( file ) => [ file, SharedNames( file ) ] ) );

	for( const file of files )
	{
		const needsLine = Read( file ).match( /^\/\/ Needs: ([\s\S]*?)\n\/\/\n/m );
		expect( needsLine, `${file} has a "Needs:" line` ).not.toBeNull();

		const listed = new Set( needsLine[ 1 ].replace( /\n\/\/ /g, ' ' ).match( /\b[A-Za-z_]\w*\b/g ) );
		const code = Code( file );

		for( const [ other, names ] of Object.entries( sharedBy ) )
		{
			if( other === file )
			{
				continue;
			}

			for( const name of names )
			{
				expect( listed.has( name ), `${file} ${listed.has( name ) ? 'lists' : 'uses'} ${name} from ${other}` ).toBe( new RegExp( `\\b${name}\\b` ).test( code ) );
			}
		}
	}
} );

// key-press.js reads the settings by name, and a renamed setting would quietly read undefined there (the cooldown or
// the Steam switch just stops working), so every name it reads has to be one SETTINGS has
test( 'every setting key-press.js reads off the settings is one SETTINGS has, or the shortcuts', () =>
{
	const { SETTINGS } = Shared( 'shared.js' );
	const known = new Set( [ ...SETTINGS.map( ( { id } ) => id ), 'shortcuts' ] );
	const code = Read( 'key-press.js' ).replace( /\/\*[\s\S]*?\*\//g, '' ).replace( /\/\/.*$/gm, '' );
	const read = new Set( [ ...code.matchAll( /\b(?:settings|latest|current)\.(\w+)/g ) ].map( ( match ) => match[ 1 ] ) );

	expect( read.size, 'it found some' ).toBeGreaterThan( 2 );

	for( const name of read )
	{
		expect( known.has( name ), `settings.${name}` ).toBe( true );
	}
} );

// The extension only reads keys and clicks buttons that are already on the page. None of it fetches anything, talks to
// other frames or pages, or turns text into HTML or code, so a page can't slip anything in through it.
test( 'no extension script talks to the network or other frames, or turns text into HTML or code', () =>
{
	const BANNED = {
		'network': /\bfetch\(|\bXMLHttpRequest\b|\bWebSocket\b/,
		'other frames and pages': /\biframe\b|\bpostMessage\b/,
		'text into HTML': /\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/,
		'text into code': /\beval\(|\bnew Function\b/,
	};

	// options.js makes one span, for the part of a status message only screen readers hear
	const MAKES_ELEMENTS = { 'options.js': 1 };

	const scripts = new Set( [
		...manifest.background.scripts,
		manifest.background.service_worker,
		...manifest.content_scripts.flatMap( ( entry ) => entry.js ),
		...[ ...Read( 'options.html' ).matchAll( /<script src="([\w.-]+)"/g ) ].map( ( match ) => match[ 1 ] ),
	] );
	const Code = ( file ) => Read( file ).replace( /\/\*[\s\S]*?\*\//g, '' ).replace( /^\s*\/\/.*$/gm, '' );

	expect( scripts.size, 'it found them' ).toBeGreaterThan( 10 );

	for( const file of scripts )
	{
		const code = Code( file );

		for( const [ why, pattern ] of Object.entries( BANNED ) )
		{
			expect( code.match( pattern )?.[ 0 ], `${file}: ${why}` ).toBeUndefined();
		}

		expect( code.match( /document\.createElement\(/g )?.length ?? 0, `${file} makes elements` ).toBe( MAKES_ELEMENTS[ file ] ?? 0 );
	}

	// And nothing in the extension can be loaded or messaged by a web page
	expect( manifest ).not.toHaveProperty( 'web_accessible_resources' );
	expect( manifest ).not.toHaveProperty( 'externally_connectable' );
} );
