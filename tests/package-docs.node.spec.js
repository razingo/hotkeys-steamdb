// @ts-check
'use strict';

// The README, the bug report form and docs/ARCHITECTURE.md checked against the code, so a change to a shortcut, a cooldown
// or a script can't leave the docs saying the old thing.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { ROOT, Shared, Read, SHIPPED, manifest } = require( './helpers' );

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

// The list of Node specs in docs/ARCHITECTURE.md: the names before ".node.spec.js", with "package-" standing for the three
// package checks. Found in the folder, so a new Node spec has to be added to the document too.
test( 'docs/ARCHITECTURE.md lists every Node spec in tests/', () =>
{
	const onDisk = fs.readdirSync( path.join( ROOT, 'tests' ) ).filter( ( file ) => file.endsWith( '.node.spec.js' ) ).map( ( file ) => file.replace( '.node.spec.js', '' ) );
	const names = [ ...new Set( onDisk.map( ( name ) => name.startsWith( 'package-' ) ? 'package-' : name ) ) ];
	const doc = Read( 'docs/ARCHITECTURE.md' );
	const section = doc.slice( doc.indexOf( '## Tests' ) );

	for( const name of names )
	{
		expect( section, `${name} is in the Tests section` ).toMatch( new RegExp( `\`${name}\`|\`tests/${name}` ) );
	}

	// And nothing in the doc points at a spec that isn't there
	for( const [ , name ] of doc.matchAll( /`tests\/([\w-]+)\.node\.spec\.js`/g ) )
	{
		expect( onDisk, `${name} exists` ).toContain( name );
	}
} );
// A "\t" in a doc that was meant as text once became a real tab and ate the next letter of a path
test( 'the docs hold no stray control characters', () =>
{
	for( const file of [ 'README.md', 'CHANGELOG.md', 'docs/ARCHITECTURE.md' ] )
	{
		const found = [ ...Read( file ).matchAll( /[\x00-\x09\x0b-\x1f\x7f]/g ) ].map( ( match ) => `0x${match[ 0 ].charCodeAt( 0 ).toString( 16 )} at ${match.index}` );
		expect( found, `${file} has only letters, symbols and line ends` ).toEqual( [] );
	}
} );
// The settings page says "the same options Steam's own menus use", so the README says it that way too
test( 'the README describes the Steam menu shortcuts the way the settings page does', () =>
{
	expect( Read( 'README.md' ).replace( /\s+/g, ' ' ) ).toContain( 'uses the same options Steam\'s own menus use' );
	expect( Read( 'README.md' ) ).not.toContain( 'calls the functions' );
} );

// A result the README and the form tell you to look for must be one the bug report really says
test( 'the README and the form tell you about the amber results the details say', () =>
{
	const readme = Read( 'README.md' ).replace( /\s+/g, ' ' );
	const form = Read( '.github/ISSUE_TEMPLATE/bug_report.yml' ).replace( /\s+/g, ' ' );
	const { KEY_RESULTS } = Shared( 'diagnostics.js' );

	expect( readme ).toContain( 'Steam hadn\'t answered the one before yet' );
	expect( KEY_RESULTS[ 'steam-busy' ] ).toContain( 'Steam hadn\'t answered the one before yet' );
	expect( readme ).toContain( '"Steam didn\'t save it" in the details' );
	expect( KEY_RESULTS[ 'steam-failed' ] ).toContain( 'Steam didn\'t save it' );
	expect( readme ).toContain( 'Wishlist, Follow and Ignore buttons weren\'t found' );
	expect( KEY_RESULTS[ 'no-game-buttons' ] ).toContain( 'Wishlist, Follow and Ignore buttons weren\'t found' );
	expect( form ).toContain( 'or while Steam is still answering the one before, is ignored on purpose' );
} );

// Open tabs follow an update by themselves since 1.11.19, except from 1.11.18 or older
test( 'the README says open tabs update by themselves, and only from 1.11.18 or older need a refresh', () =>
{
	const readme = Read( 'README.md' ).replace( /\s+/g, ' ' );

	expect( readme ).toContain( 'Open steamdb.info and Steam store tabs pick up the new version by themselves. Only when you update from 1.11.18 or older, refresh them once.' );
	expect( readme ).not.toContain( 'then refresh open steamdb.info and Steam store tabs' );
	expect( readme ).toContain( 'Updating from 1.11.18 or older leaves open tabs on the previous version until they\'re reloaded; newer versions update them by themselves.' );
} );

// The extension only keeps a key from the page when it has something to do for it
test( 'the README does not say the extension takes shortcuts over on the whole of both sites', () =>
{
	const readme = Read( 'README.md' ).replace( /\s+/g, ' ' );

	expect( readme ).not.toContain( 'this extension takes them over' );
	expect( readme ).toContain( 'when the shortcut has something to do (a game under the mouse, or a game page), the page doesn\'t get the key' );
} );
