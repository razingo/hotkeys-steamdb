// @ts-check
'use strict';

// Checks on the extension's files themselves. They don't need a browser, so they run once.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { ROOT, BUILT, ExtensionFiles, LoadScripts } = require( './helpers' );

const manifest = JSON.parse( fs.readFileSync( path.join( ROOT, 'manifest.json' ), 'utf8' ) );
const Read = ( file ) => fs.readFileSync( path.join( ROOT, file ), 'utf8' );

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

/** Runs these scripts together in Node and gives back what they share, so the checks use the real lists */
const Shared = ( ...files ) => LoadScripts( files, { dir: ROOT } );

// What the ZIP should hold, written out by hand on purpose: build.ps1 works the list out from manifest.json and
// options.html, and this checks it got exactly this. A new file means adding it here too, which is the point.
const SHIPPED = [
	'LICENSE',
	'background.js',
	'content.js',
	'diagnostics.js',
	'hover-target.js',
	'icons/icon-128.png',
	'icons/icon-16.png',
	'icons/icon-32.png',
	'icons/icon-48.png',
	'key-press.js',
	'key-recorder.js',
	'manifest.json',
	'options.css',
	'options.html',
	'options.js',
	'page-bridge.js',
	'rulebook.js',
	'settings-page.js',
	'shared.js',
	'steam-page-click.js',
	'store.js',
	'tabs.js',
];

test( 'the build has exactly the files the extension needs, the same as in the repository', () =>
{
	expect( ExtensionFiles().sort() ).toEqual( SHIPPED );

	for( const file of SHIPPED )
	{
		expect( fs.readFileSync( path.join( BUILT, file ) ).equals( fs.readFileSync( path.join( ROOT, file ) ) ), `${file} is the same as in the repository` ).toBe( true );
	}
} );

test( 'every file the manifest names is in the build', () =>
{
	const named = [
		...Object.values( manifest.icons ),
		...Object.values( manifest.action.default_icon ),
		manifest.action.default_popup,
		manifest.options_ui.page,
		manifest.background.service_worker,
		...manifest.background.scripts,
		...manifest.content_scripts.flatMap( ( script ) => script.js ),
	];

	for( const file of named )
	{
		expect( SHIPPED, `${file} is in the ZIP` ).toContain( file );
	}
} );

test( 'content scripts load their helper scripts first, in order, and only run on SteamDB and the Steam store', () =>
{
	const [ script, steamPageClick ] = manifest.content_scripts;

	// Each script needs the ones before it: rulebook.js and store.js use shared.js, key-press.js uses the rulebook and
	// page-bridge.js, and content.js uses them all
	expect( script.js ).toEqual( [ 'shared.js', 'rulebook.js', 'store.js', 'hover-target.js', 'page-bridge.js', 'key-press.js', 'content.js' ] );
	expect( script.matches ).toEqual( [ 'https://steamdb.info/*', 'https://store.steampowered.com/*' ] );

	// Clicks Steam's javascript: links from the page's own context
	expect( steamPageClick ).toEqual( {
		matches: [ 'https://store.steampowered.com/*' ],
		js: [ 'steam-page-click.js' ],
		run_at: 'document_idle',
		world: 'MAIN',
	} );
	expect( manifest.content_scripts ).toHaveLength( 2 );
	// storage for the settings and the key log. scripting only so background.js can add the content scripts to tabs
	// that were already open on install (Chrome doesn't); it gives no access beyond the two sites above.
	expect( manifest.permissions ).toEqual( [ 'storage', 'scripting' ] );
	// The same two sites as host permissions, only so background.js can find tabs that were already open on install and
	// add the content scripts to them: Chrome doesn't count content script sites for that. No other site, ever.
	expect( manifest.host_permissions ).toEqual( script.matches );
} );

// steam-page-click.js runs in the page's own context ("world": "MAIN"), which needs Chrome 111. And the background
// lists scripts for Firefox next to Chrome's service worker: Chrome before 121 refuses to load a manifest like that.
test( 'the manifest asks for a Chrome version that supports everything it uses', () =>
{
	expect( Number( manifest.minimum_chrome_version ) ).toBeGreaterThanOrEqual( manifest.background.scripts ? 121 : 111 );
	expect( Read( 'README.md' ) ).toContain( `(version ${manifest.minimum_chrome_version} or newer)` );
} );

// What the stores, the About tab and the README say the extension does, checked against the shortcut list
test( 'every description names every shortcut, and the stores\' one fits their limit', () =>
{
	const { SHORTCUT_ACTIONS, DEFAULT_SETTINGS } = Shared( 'shared.js' );
	const keys = SHORTCUT_ACTIONS.map( ( { id } ) => DEFAULT_SETTINGS.shortcuts[ id ].label );
	// Each action's full name; "Ignore: played elsewhere" counts as named when the text says "played elsewhere"
	const names = SHORTCUT_ACTIONS.map( ( { name } ) => name.split( ': ' ).at( -1 ) );
	expect( names ).toHaveLength( keys.length );

	// Chrome's limit for the description
	expect( manifest.description.length ).toBeLessThanOrEqual( 132 );

	for( const key of keys )
	{
		expect( manifest.description, `the manifest's description names ${key}` ).toMatch( new RegExp( `\\b${key}\\b` ) );
	}

	const about = Read( 'options.html' ).match( /<h2 id="about-heading">About<\/h2>\s*<div class="panel">\s*<p>([^<]*)<\/p>/ )[ 1 ];
	// The README's opening, up to the screenshots
	const readme = Read( 'README.md' ).split( /^\|/m )[ 0 ];

	for( const name of names )
	{
		expect( about.toLowerCase(), `the About tab names ${name}` ).toContain( name.toLowerCase() );
		expect( readme.toLowerCase(), `the README's opening names ${name}` ).toContain( name.toLowerCase() );
	}
} );

test( 'version is a plain x.y.z number, as the stores require', () =>
{
	expect( manifest.version ).toMatch( /^\d+\.\d+\.\d+$/ );
} );

// Nothing tracked should point at someone's own computer: a leftover script once carried a Windows user folder
test( 'no file in the repository has a path from someone\'s own computer in it', () =>
{
	const { execFileSync } = require( 'node:child_process' );
	const files = execFileSync( 'git', [ 'ls-files' ], { cwd: ROOT, encoding: 'utf8' } ).split( '\n' ).filter( Boolean );
	const text = files.filter( ( file ) => /\.(js|json|md|html|css|ps1|yml|txt)$/.test( file ) );

	expect( text.length ).toBeGreaterThan( 10 );

	for( const file of text )
	{
		expect( Read( file ), file ).not.toMatch( /\b[A-Z]:[\/]+Users[\/]|\/home\/[a-z]|\/Users\/[A-Za-z]/ );
	}
} );

test( 'every script and stylesheet options.html loads is packaged, with shared.js first', () =>
{
	const html = Read( 'options.html' );
	const loaded = [ ...html.matchAll( /(?:src|href)="([\w.-]+\.(?:js|css))"/g ) ].map( ( match ) => match[ 1 ] );
	const packaged = new Set( ExtensionFiles() );

	for( const file of loaded )
	{
		expect( packaged.has( file ), `${file} is in the ZIP built by build.ps1` ).toBe( true );
	}

	// Each script comes after the ones it needs: the rulebook and the store use shared.js, settings-page.js and
	// diagnostics.js use those, and options.js uses all of them
	const scripts = loaded.filter( ( file ) => file.endsWith( '.js' ) );
	expect( scripts[ 0 ] ).toBe( 'shared.js' );

	for( const [ file, needs ] of [ [ 'rulebook.js', [ 'shared.js' ] ], [ 'store.js', [ 'shared.js' ] ], [ 'key-recorder.js', [ 'rulebook.js' ] ], [ 'settings-page.js', [ 'rulebook.js', 'key-recorder.js' ] ],
		[ 'diagnostics.js', [ 'rulebook.js', 'store.js' ] ], [ 'options.js', [ 'store.js', 'key-recorder.js', 'settings-page.js', 'diagnostics.js' ] ] ] )
	{
		expect( scripts.indexOf( file ), `${file} is loaded` ).toBeGreaterThan( 0 );

		for( const before of needs )
		{
			expect( scripts.indexOf( before ), `${before} comes before ${file}` ).toBeLessThan( scripts.indexOf( file ) );
		}
	}
} );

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

// Only the settings page records keys and has a sync switch, so Steam and SteamDB pages don't load those files
test( 'key-recorder.js, settings-page.js and diagnostics.js aren\'t content scripts', () =>
{
	const contentScripts = manifest.content_scripts.flatMap( ( entry ) => entry.js );

	expect( contentScripts ).not.toContain( 'key-recorder.js' );
	expect( contentScripts ).not.toContain( 'settings-page.js' );
	expect( contentScripts ).not.toContain( 'diagnostics.js' );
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

test( 'the README and the bug report form list the same default keys as shared.js', () =>
{
	const { SHORTCUT_ACTIONS, DEFAULT_SETTINGS } = Shared( 'shared.js' );
	const readme = Read( 'README.md' );
	const defaults = SHORTCUT_ACTIONS.map( ( { id } ) => DEFAULT_SETTINGS.shortcuts[ id ].label );

	// The shortcut table, one row per key, in the same order as the settings page
	const table = [ ...readme.matchAll( /^\| <kbd>(\w)<\/kbd> \|/gm ) ].map( ( match ) => match[ 1 ] );
	expect( table ).toEqual( defaults );

	// "Reset to defaults restores Q / W / E / R / T"
	expect( readme ).toContain( `restores ${defaults.join( ' / ' )}` );

	// The bug report form's shortcut choices, such as "Store (Q)", in the same order
	const form = [ ...Read( '.github/ISSUE_TEMPLATE/bug_report.yml' ).matchAll( /^\s+- "?[^\n(]+\((\w)\)"?$/gm ) ].map( ( match ) => match[ 1 ] );
	expect( form ).toEqual( defaults );

	// The settings page names the shortcuts instead of keys, so it stays right after you change them.
	// Its notes shouldn't mention any default key as a word of its own, like the "W, E, R and T" it once had.
	const notes = [ ...Read( 'options.html' ).matchAll( /class="toggle-note[^"]*">([^<]*)</g ) ].map( ( match ) => match[ 1 ] );
	expect( notes.length ).toBeGreaterThan( 0 );

	for( const note of notes )
	{
		for( const key of defaults )
		{
			expect( note, `the note "${note}" names the key ${key}` ).not.toMatch( new RegExp( `\\b${key}\\b` ) );
		}
	}
} );

// The code guide lists every script in the extension, so a new file gets described there
test( 'docs/ARCHITECTURE.md has a row for every script the extension ships', () =>
{
	const guide = Read( 'docs/ARCHITECTURE.md' );

	for( const file of SHIPPED.filter( ( name ) => name.endsWith( '.js' ) || name.endsWith( '.html' ) ) )
	{
		expect( guide, `docs/ARCHITECTURE.md mentions ${file}` ).toContain( `\`${file}\`` );
	}
} );

// The README's Settings list calls each switch by the name it has on the settings page
test( 'the README names every switch on the settings page the way the page does', () =>
{
	const titles = [ ...Read( 'options.html' ).matchAll( /<span class="toggle-title">([^<]+)<\/span>/g ) ].map( ( match ) => match[ 1 ] );
	const readme = Read( 'README.md' );

	expect( titles.length ).toBeGreaterThan( 0 );

	for( const title of titles )
	{
		expect( readme, `the README's Settings list has "${title}"` ).toContain( `- **${title}:**` );
	}
} );

// The README and the settings page give the cooldowns in seconds. These are the numbers the code uses, written the
// way the settings page writes them (SecondsText), so changing a number in shared.js means changing the docs too.
test( 'the README gives the same cooldown and wait lengths as the code', () =>
{
	const { STEAM_COOLDOWN, STORE_COOLDOWN_MS, SecondsText, DecidePress } = Shared( 'shared.js', 'rulebook.js', 'page-bridge.js', 'key-press.js', 'key-recorder.js', 'settings-page.js' );
	const readme = Read( 'README.md' );

	for( const phrase of [
		`share a ${SecondsText( STEAM_COOLDOWN.default, true )} cooldown`,
		`from ${STEAM_COOLDOWN.min / 1000} to ${SecondsText( STEAM_COOLDOWN.max )}`,
		`wait ${SecondsText( STEAM_COOLDOWN.default )} before they work again`,
		`goes back to ${SecondsText( STEAM_COOLDOWN.default )}`,
		`own ${SecondsText( STORE_COOLDOWN_MS, true )} cooldown`,
		`waits up to ${SecondsText( DecidePress.POPUP_WAIT_MS )} for the popup`,
	] )
	{
		expect( readme, `the README says "${phrase}"` ).toContain( phrase );
	}

	// And nothing in words that would go stale without anyone noticing
	expect( readme ).not.toMatch( /half a second|half-second|one-second/ );
} );

test( 'the changelog and the bug report form have the manifest\'s version', () =>
{
	expect( Read( 'CHANGELOG.md' ).match( /^## (\d+\.\d+\.\d+)/m )[ 1 ] ).toBe( manifest.version );
	expect( Read( '.github/ISSUE_TEMPLATE/bug_report.yml' ).match( /placeholder: (\d+\.\d+\.\d+)/ )[ 1 ] ).toBe( manifest.version );
} );

// bump.ps1 adds an empty section to fill in. A release shouldn't go out with it still empty.
test( 'the newest changelog section is filled in', () =>
{
	const newest = Read( 'CHANGELOG.md' ).split( /^## /m )[ 1 ];
	const bullets = newest.split( '\n' ).filter( ( line ) => line.startsWith( '-' ) );

	expect( newest.trim().split( '\n' ).length, 'it says something' ).toBeGreaterThan( 1 );
	expect( bullets.filter( ( line ) => line.trim() === '-' ), 'no empty "- " lines left from bump.ps1' ).toEqual( [] );
	expect( newest, 'no empty parts left from bump.ps1' ).not.toMatch( /^### .+\n\n(?=###|$)/m );
} );

test( 'the README sections the issue forms link to exist', () =>
{
	const headings = new Set( [ ...Read( 'README.md' ).matchAll( /^#+ (.+)$/gm ) ]
		.map( ( match ) => match[ 1 ].toLowerCase().replace( /[^\w\s-]/g, '' ).trim().replace( /\s+/g, '-' ) ) );

	for( const form of [ 'bug_report.yml', 'idea.yml' ] )
	{
		for( const [ , anchor ] of Read( `.github/ISSUE_TEMPLATE/${form}` ).matchAll( /hotkeys-steamdb#([\w-]+)/g ) )
		{
			expect( headings.has( anchor ), `#${anchor} (linked from ${form}) is a README heading` ).toBe( true );
		}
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
		'rulebook.js': [ 'DetectPlatform', 'PLATFORM', 'ModifierNames', 'FormatShortcut', 'BrowserShortcutFor', 'JudgeShortcut', 'JudgeSettings', 'JudgeNewKey', 'ActionForKey' ],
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

// The bug report details explain each result in words. Every module that makes results lists them, so the lists
// can be checked against KEY_RESULTS both ways: no result without a sentence, no sentence for a result nobody makes.
test( 'every result a key press can be recorded with has a sentence in KEY_RESULTS, and every sentence a result', () =>
{
	const sandbox = Shared( 'shared.js', 'rulebook.js', 'page-bridge.js', 'key-press.js', 'diagnostics.js' );
	const made = new Set( [ ...sandbox.DecidePress.RESULTS, ...sandbox.PageBridge.RESULTS ] );
	expect( [ ...made ].sort() ).toEqual( Object.keys( sandbox.KEY_RESULTS ).sort() );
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

// White on Steam's lightest blues and greens came out around 2:1. Every text colour on a coloured button or key must
// be readable: 4.5:1, the accessibility guideline for normal text, at both ends of each gradient.
test( 'text on the coloured buttons and keys is readable: at least 4.5:1 on every colour behind it', () =>
{
	const css = Read( 'options.css' );
	const Colour = ( name ) => css.match( new RegExp( `--${name}: (#[0-9a-f]{6});` ) )[ 1 ];
	const Luminance = ( hex ) =>
	{
		const [ r, g, b ] = [ 1, 3, 5 ].map( ( i ) => parseInt( hex.slice( i, i + 2 ), 16 ) / 255 ).map( ( v ) => v <= 0.03928 ? v / 12.92 : ( ( v + 0.055 ) / 1.055 ) ** 2.4 );
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const Contrast = ( a, b ) =>
	{
		const [ light, dark ] = [ Luminance( a ), Luminance( b ) ].sort( ( x, y ) => y - x );
		return ( light + 0.05 ) / ( dark + 0.05 );
	};

	const pairs = [
		[ 'text-strong', 'hover-from' ], [ 'text-strong', 'hover-to' ],
		[ 'text-strong', 'recording-from' ], [ 'text-strong', 'recording-to' ],
		[ 'green-text', 'green-from' ], [ 'green-text', 'green-to' ],
		[ 'text-strong', 'green-hover-from' ], [ 'text-strong', 'green-hover-to' ],
	];

	for( const [ text, background ] of pairs )
	{
		expect( Contrast( Colour( text ), Colour( background ) ), `--${text} on --${background}` ).toBeGreaterThanOrEqual( 4.5 );
	}
} );
