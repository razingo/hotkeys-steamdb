// @ts-check
'use strict';

// What goes into the ZIP and how the manifest and the settings page load it: the shipped files, the content script order,
// the version, and that the changelog is filled in. They don't need a browser, so they run once.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { ROOT, BUILT, ExtensionFiles, Read, SHIPPED, manifest } = require( './helpers' );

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

	// Clicks Steam's javascript: links from the page's own context. Never on the pages where you sign in or up, pay, look
	// at your cart, add funds or change your account: nothing there needs it, and less of the extension runs next to
	// your password and card. steam-page-click.js checks the same list itself (NOT_ON), for a tab background.js adds it
	// to while the tab moves to one of them.
	expect( steamPageClick ).toEqual( {
		matches: [ 'https://store.steampowered.com/*' ],
		exclude_matches: [ 'login', 'checkout', 'account', 'join', 'cart', 'steamaccount' ].map( ( page ) => `https://store.steampowered.com/${page}/*` ),
		js: [ 'steam-page-click.js' ],
		run_at: 'document_idle',
		world: 'MAIN',
	} );
	expect( manifest.content_scripts ).toHaveLength( 2 );
	expect( Read( 'steam-page-click.js' ) ).toContain( `const NOT_ON = [ ${steamPageClick.exclude_matches.map( ( pattern ) => `'${new URL( pattern ).pathname.replace( '*', '' )}'` ).join( ', ' )} ];` );
	// storage for the settings and the key log. scripting only so background.js can add the content scripts to tabs
	// that were already open on install and on updates (Chrome doesn't); it gives no access beyond the two sites above.
	expect( manifest.permissions ).toEqual( [ 'storage', 'scripting' ] );
	// The same two sites as host permissions, only so background.js can find tabs that were already open on install and
	// on updates, and add the content scripts to them: Chrome doesn't count content script sites for that. No other site, ever.
	expect( manifest.host_permissions ).toEqual( script.matches );
} );

// steam-page-click.js runs in the page's own context ("world": "MAIN"), which needs Chrome 111. And the background
// lists scripts for Firefox next to Chrome's service worker: Chrome before 121 refuses to load a manifest like that.
test( 'the manifest asks for a Chrome version that supports everything it uses', () =>
{
	expect( Number( manifest.minimum_chrome_version ) ).toBeGreaterThanOrEqual( manifest.background.scripts ? 121 : 111 );
	expect( Read( 'README.md' ) ).toContain( `(version ${manifest.minimum_chrome_version} or newer)` );
} );

test( 'version is a plain x.y.z number, as the stores require', () =>
{
	expect( manifest.version ).toMatch( /^\d+\.\d+\.\d+$/ );
} );

// A folder under someone's home: a Windows drive's Users folder (with either slash, any case), or home or Users with a
// name after it
const OWN_COMPUTER = /[A-Z]:[\\/]+Users[\\/]|[\\/]home[\\/][a-z]|[\\/]Users[\\/][a-z]/i;

test( 'the pattern for paths from someone\'s own computer catches them in any slash and case, and nothing else', () =>
{
	// Built from pieces, so this file doesn't hold a path like that itself
	const Path = ( slash, ...parts ) => parts.join( slash );

	for( const line of [ Path( '\\', 'C:', 'Users', 'someone', 'project' ), Path( '/', 'c:', 'users', 'someone' ), Path( '\\\\', 'D:', 'Users', 'x' ), Path( '/', '', 'home', 'someone', '.config' ), Path( '/', '', 'Home', 'Someone' ), Path( '/', '', 'Users', 'Someone', 'Documents' ), Path( '\\', '', 'Users', 'someone' ) ] )
	{
		expect( line, line ).toMatch( OWN_COMPUTER );
	}

	for( const line of [ 'https://store.steampowered.com/app/730/', 'Users can press Q to open the store page', 'the home page of a game', 'C:\\Program Files\\Mozilla Firefox', 'user/home' ] )
	{
		expect( line, line ).not.toMatch( OWN_COMPUTER );
	}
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
		expect( Read( file ), file ).not.toMatch( OWN_COMPUTER );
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

// Only the settings page records keys and has a sync switch, so Steam and SteamDB pages don't load those files
test( 'key-recorder.js, settings-page.js and diagnostics.js aren\'t content scripts', () =>
{
	const contentScripts = manifest.content_scripts.flatMap( ( entry ) => entry.js );

	expect( contentScripts ).not.toContain( 'key-recorder.js' );
	expect( contentScripts ).not.toContain( 'settings-page.js' );
	expect( contentScripts ).not.toContain( 'diagnostics.js' );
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

// A tag can be moved to other code, a commit can't. The comment after the commit says which version it is.
test( 'every action in the workflows is pinned to a commit', () =>
{
	const workflows = fs.readdirSync( path.join( ROOT, '.github/workflows' ) ).filter( ( file ) => file.endsWith( '.yml' ) );

	expect( workflows.length ).toBeGreaterThan( 0 );

	for( const file of workflows )
	{
		const text = Read( `.github/workflows/${file}` );

		// Local ones (./.github/workflows/tests.yml) are in this repository already
		for( const [ , action ] of text.matchAll( /^\s*(?:- )?uses: (?!\.\/)(\S+)/gm ) )
		{
			expect( action, `${file}: ${action}` ).toMatch( /@[0-9a-f]{40}$/ );
		}
	}
} );
// Neither workflow needs the checkout's token after the checkout. Only the release job may write.
test( 'the workflows keep no checkout token, install without scripts and only the release job writes', () =>
{
	const release = Read( '.github/workflows/release.yml' );
	const tests = Read( '.github/workflows/tests.yml' );

	for( const [ file, text ] of [ [ 'release.yml', release ], [ 'tests.yml', tests ] ] )
	{
		const checkouts = text.match( /uses: actions\/checkout@/g ).length;
		expect( text.match( /persist-credentials: false/g )?.length, `${file}: every checkout drops the token` ).toBe( checkouts );
	}

	expect( tests ).toContain( 'npm ci --ignore-scripts' );

	// The top-level permissions are read-only. The write ones (contents, and the two the attestation needs) are in the
	// release job, once each.
	for( const text of [ release, tests ] )
	{
		expect( text.split( /^jobs:/m )[ 0 ] ).toMatch( /^permissions:\n  contents: read\n/m );
	}

	for( const right of [ 'contents: write', 'id-token: write', 'attestations: write' ] )
	{
		expect( release.match( new RegExp( right, 'g' ) ), right ).toHaveLength( 1 );
		expect( tests ).not.toContain( right );
	}
} );

// The release builds the ZIP again and checks it against the one the tests ran on. The same files make the same ZIP
// only with the same PowerShell and .NET, so every job runs on one named runner image, not "latest" (which GitHub moves
// on its own). A move to a newer image is then one edit, in every job at once.
test( 'every job in the workflows runs on the same pinned runner image', () =>
{
	const images = [];

	for( const file of [ 'tests.yml', 'release.yml' ] )
	{
		for( const [ , image ] of Read( `.github/workflows/${file}` ).matchAll( /^\s*runs-on: (\S+)/gm ) )
		{
			images.push( `${file}: ${image}` );
		}
	}

	expect( images.length, 'tests.yml has one job and release.yml two' ).toBe( 3 );

	for( const image of images )
	{
		expect( image, 'not a "latest" image' ).not.toMatch( /latest/ );
		expect( image.split( ': ' )[ 1 ], image ).toBe( images[ 0 ].split( ': ' )[ 1 ] );
	}
} );
