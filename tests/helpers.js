// @ts-check
'use strict';

// What the tests share: the fake extension API, loading the content scripts or the settings page from the build,
// and settings to start from. The mock Steam and SteamDB pages are in tests/pages/, one file per layout.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const vm = require( 'node:vm' );
const childProcess = require( 'node:child_process' );

const ROOT = path.join( __dirname, '..' );

/**
 * Where build.ps1 unpacks the built extension. tests/global-setup.js builds it before the tests run, and every test
 * loads the extension's files from here, so a file the build leaves out breaks a test straight away.
 */
const BUILT = path.join( ROOT, 'dist', 'extension' );

/**
 * Runs in the test page before any of its scripts: a small stand-in for the browser's extension API
 * (storage.sync, storage.local, storage.onChanged, runtime messages and tabs.create).
 * Messages the content script sends go to the real background.js, loaded into the same page by OpenWithContentScript,
 * and are also kept in window.__sentMessages. Tabs it opens end up in window.__createdTabs, as it asked for them
 * (the tab the message came from is id 7 at position 3). window.__writes counts storage writes.
 * With contextInvalidated, sendMessage throws like it does in a tab that was open while the extension updated.
 * With replyLost, background.js gets the message but its answer never arrives. With firefox, runtime has
 * getBrowserInfo like Firefox's does. window.__refuseTabs makes tabs.create refuse, see there. tabs.query answers
 * with window.__openTabs, and scripting.executeScript calls are kept in window.__injected. contentScripts is the
 * manifest's list, which getManifest hands over (OpenWithContentScript passes the real one).
 * Tests can also make storage misbehave while the page runs:
 * - window.__failReads = true makes every read fail, window.__failWrites = true every write and removal
 * - window.__readDelays = [ ms, ... ] holds back the next reads' answers (read now, answered later), one per read in order
 * window.__settingsReads counts reads of the settings whose answer has been handed over and acted on, so tests can
 * wait for the scripts to have their settings instead of waiting a fixed time.
 * @param {{sync?: object, local?: object, contextInvalidated?: boolean, replyLost?: boolean, firefox?: boolean, contentScripts?: object[]}} storage
 */
const InstallFakeExtensionApi = ( storage ) =>
{
	const clone = ( value ) => value === undefined ? undefined : JSON.parse( JSON.stringify( value ) );
	const data = { sync: clone( storage.sync ) || {}, local: clone( storage.local ) || {} };
	const listeners = [];

	// Like the browser: only values that really changed are announced, nothing at all when nothing changed, and the
	// announcement comes a moment after the write has finished, not during it
	const Announce = ( changes, name ) =>
	{
		const changed = Object.fromEntries( Object.entries( changes ).filter( ( [ , { oldValue, newValue } ] ) => JSON.stringify( oldValue ) !== JSON.stringify( newValue ) ) );

		if( Object.keys( changed ).length )
		{
			setTimeout( () => listeners.forEach( ( listener ) => listener( changed, name ) ) );
		}
	};

	const Area = ( name ) => ( {
		get: async( keys ) =>
		{
			if( window.__failReads )
			{
				throw new Error( 'Storage read failed' );
			}

			const stored = data[ name ];
			const list = keys === null || keys === undefined ? Object.keys( stored ) : typeof keys === 'string' ? [ keys ] : Array.isArray( keys ) ? keys : Object.keys( keys );
			const result = {};

			for( const key of list )
			{
				if( key in stored )
				{
					result[ key ] = clone( stored[ key ] );
				}
			}

			const delay = window.__readDelays?.shift();

			if( delay )
			{
				await new Promise( ( resolve ) => setTimeout( resolve, delay ) );
			}

			// Counted once whoever asked has had the answer: a timer runs after every promise step that follows
			if( list.includes( 'settings' ) )
			{
				setTimeout( () => window.__settingsReads++ );
			}

			return result;
		},
		set: async( items ) =>
		{
			if( window.__failWrites )
			{
				throw new Error( 'Storage write failed' );
			}

			window.__writes++;
			const changes = {};

			for( const [ key, value ] of Object.entries( items ) )
			{
				changes[ key ] = { oldValue: clone( data[ name ][ key ] ), newValue: clone( value ) };
				data[ name ][ key ] = clone( value );
			}

			Announce( changes, name );
		},
		remove: async( keys ) =>
		{
			if( window.__failWrites )
			{
				throw new Error( 'Storage write failed' );
			}

			window.__writes++;
			const changes = {};

			for( const key of typeof keys === 'string' ? [ keys ] : keys )
			{
				changes[ key ] = { oldValue: clone( data[ name ][ key ] ) };
				delete data[ name ][ key ];
			}

			Announce( changes, name );
		},
	} );

	window.__storage = data;
	window.__sentMessages = [];
	window.__createdTabs = [];
	window.__writes = 0;
	window.__installedListeners = [];
	window.__injected = [];
	window.__openTabs = [];
	window.__settingsReads = 0;

	const messageListeners = [];
	const SENDER = { tab: { id: 7, index: 3, windowId: 2 } };

	// The extension's scripts use `browser` when it exists, so this takes priority over Chromium's own `chrome` object
	window.browser = {
		storage: {
			sync: Area( 'sync' ),
			local: Area( 'local' ),
			onChanged: { addListener: ( listener ) => listeners.push( listener ) },
		},
		runtime: {
			sendMessage: ( message ) =>
			{
				if( storage.contextInvalidated )
				{
					throw new Error( 'Extension context invalidated.' );
				}

				window.__sentMessages.push( message );

				// Like the browser: listeners get a copy, the first sendResponse is the answer, and a listener
				// that returns true keeps the answer open until it calls sendResponse later
				const answer = new Promise( ( resolve ) =>
				{
					let waiting = false;

					for( const listener of messageListeners )
					{
						waiting = listener( JSON.parse( JSON.stringify( message ) ), SENDER, resolve ) === true || waiting;
					}

					if( !waiting )
					{
						resolve( undefined );
					}
				} );

				return storage.replyLost ? answer.then( () => Promise.reject( new Error( 'The message port closed before a response was received.' ) ) ) : answer;
			},
			onMessage: { addListener: ( listener ) => messageListeners.push( listener ) },
			onInstalled: { addListener: ( listener ) => window.__installedListeners.push( listener ) },
			// The real manifest's content scripts, so background.js adds the real files on install
			getManifest: () => ( { version: 'test', content_scripts: storage.contentScripts ?? [] } ),
			getURL: ( file ) => `https://extension.test/${file}`,
			...( storage.firefox && { getBrowserInfo: async() => ( { name: 'Firefox' } ) } ),
		},
		scripting: {
			executeScript: async( options ) =>
			{
				window.__injected.push( options );
				return [];
			},
		},
		tabs: {
			query: async( { url } ) => window.__openTabs.filter( ( tab ) => url.some( ( pattern ) => tab.url.startsWith( pattern.replace( '*', '' ) ) ) ),
			// window.__refuseTabs = 'next-to' refuses a tab placed next to another, 'all' refuses every tab
			create: async( options ) =>
			{
				if( window.__refuseTabs === 'all' || ( window.__refuseTabs === 'next-to' && options.openerTabId !== undefined ) )
				{
					throw new Error( 'Tabs cannot be created here' );
				}

				window.__createdTabs.push( options );
				return { id: 100 + window.__createdTabs.length };
			},
		},
	};
};

/** The content scripts the manifest runs on this address, in order */
const ContentScriptsFor = ( url ) =>
{
	const manifest = JSON.parse( fs.readFileSync( path.join( BUILT, 'manifest.json' ), 'utf8' ) );
	const Matches = ( pattern ) => new RegExp( `^${pattern.replace( /[.?+^$()[\]{}|\\]/g, '\\$&' ).replaceAll( '*', '.*' )}$` ).test( url );

	return manifest.content_scripts
		.filter( ( entry ) => entry.matches.some( Matches ) )
		.flatMap( ( entry ) => entry.js );
};

/**
 * Opens a fake page at a real-looking address and runs the manifest's content scripts on it, as the extension would.
 * They all run in the page's own context here; tests/extension.spec.js covers the real separation.
 * @param {import('@playwright/test').Page} page
 * @param {{url: string, html: string, storage?: {sync?: object, local?: object, contextInvalidated?: boolean, replyLost?: boolean, firefox?: boolean}}} options
 */
const OpenWithContentScript = async( page, { url, html, storage = {} } ) =>
{
	// A pretend clock that runs normally, so tests can skip ahead past the cooldown with page.clock.runFor
	// instead of waiting for it. The content scripts' cooldown reads the page's clock, so this covers it.
	await page.clock.install();
	await page.addInitScript( InstallFakeExtensionApi, { ...storage, contentScripts: JSON.parse( fs.readFileSync( path.join( BUILT, 'manifest.json' ), 'utf8' ) ).content_scripts } );
	await page.route( url, ( route ) => route.fulfill( { contentType: 'text/html', body: html } ) );
	await page.goto( url );

	for( const script of ContentScriptsFor( url ) )
	{
		await page.addScriptTag( { path: path.join( BUILT, script ) } );
	}

	// The real background script, which opens store tabs. shared.js is already on the page from the content scripts.
	await page.addScriptTag( { path: path.join( BUILT, 'background.js' ) } );

	// The content script loads its settings asynchronously before it starts listening for keys
	await SettingsDelivered( page, 0 );
};

/** How many times the settings have been read and handed over so far */
const SettingsReads = ( page ) => page.evaluate( () => window.__settingsReads );

/** Waits until the settings have been read and handed over more than `before` times */
const SettingsDelivered = ( page, before ) => page.waitForFunction( ( before ) => window.__settingsReads > before, before, { polling: 10 } );

/**
 * Opens the settings page with the fake extension API. The extension's files are served from https://extension.test/.
 * @param {import('@playwright/test').Page} page
 * @param {{sync?: object, local?: object}} [storage]
 * @param {string} [search] added to the address, such as '?welcome'
 */
const OpenOptionsPage = async( page, storage = {}, search = '' ) =>
{
	// The same pretend clock as the content script pages, so tests can skip ahead past Reset's or a message's timeout
	await page.clock.install();
	await page.addInitScript( InstallFakeExtensionApi, storage );
	await page.route( 'https://extension.test/**', ( route ) =>
	{
		const file = path.join( BUILT, new URL( route.request().url() ).pathname );
		const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

		if( !file.startsWith( BUILT ) || !fs.existsSync( file ) )
		{
			return route.fulfill( { status: 404 } );
		}

		return route.fulfill( { contentType: types[ path.extname( file ) ], body: fs.readFileSync( file ) } );
	} );
	await page.goto( `https://extension.test/options.html${search}` );
	await page.locator( '#shortcuts .row' ).first().waitFor();
};

/** A plain key shortcut, as the extension stores it */
const Key = ( letter, modifiers = {} ) => ( { code: `Key${letter}`, label: letter, ctrl: false, alt: false, shift: false, meta: false, ...modifiers } );

/**
 * Runs some of the extension's plain scripts together in Node, with roughly what a blank page gives them: no DOM,
 * a navigator that names no OS or browser, and timers. Gives back their shared global space. Tests of code that
 * never touches a page use this instead of a browser, so they run once, in milliseconds.
 *  - before: functions to run first, with an argument each, like page.addInitScript (InstallFakeExtensionApi, say)
 *  - code: more script text to run after the files
 *  - dir: where to read the files from, the build by default
 * @param {string[]} files @param {{before?: [Function, any][], code?: string[], dir?: string, navigator?: object}} [options]
 */
const LoadScripts = ( files, { before = [], code = [], dir = BUILT, navigator = { platform: '', userAgent: '' } } = {} ) =>
{
	const sandbox = { navigator, console, URL, setTimeout, clearTimeout, structuredClone };
	sandbox.window = sandbox;
	vm.createContext( sandbox );

	for( const [ fn, arg ] of before )
	{
		vm.runInContext( `(${fn})(${JSON.stringify( arg )})`, sandbox );
	}

	for( const file of files )
	{
		vm.runInContext( fs.readFileSync( path.join( dir, file ), 'utf8' ), sandbox, { filename: file } );
	}

	code.forEach( ( text ) => vm.runInContext( text, sandbox ) );
	return sandbox;
};

/**
 * LoadScripts with a page's evaluate, so tests written against a page run in Node unchanged. Like the real one,
 * evaluate takes a function and its one argument, or a string of code, and hands back a copy of the result.
 * @returns {{evaluate: ( fn: Function|string, arg?: any ) => Promise<any>, sandbox: object}}
 */
const NodePage = ( files, options ) =>
{
	const sandbox = LoadScripts( files, options );

	return {
		sandbox,
		evaluate: async( fn, arg ) => structuredClone( await ( typeof fn === 'string' ? vm.runInContext( fn, sandbox ) : vm.runInContext( `(${fn})`, sandbox )( arg ) ) ),
	};
};

// The extension's own defaults and timings, read by running its plain scripts here, so the tests can't drift from
// them. From the source folder, since the build may not be there yet when this file is first loaded.
const SHARED = LoadScripts( [ 'shared.js', 'page-bridge.js', 'key-press.js' ], { dir: ROOT } );

/**
 * Settings as the extension stores them: the defaults, with the given shortcuts and settings changed
 * @param {{shortcuts?: object, storeInBackground?: boolean, steamStorePages?: boolean, customCooldown?: boolean, steamCooldownMs?: number}} [changes]
 */
const SettingsWith = ( { shortcuts = {}, ...options } = {} ) =>
{
	const defaults = JSON.parse( JSON.stringify( SHARED.DEFAULT_SETTINGS ) );
	return { ...defaults, shortcuts: { ...defaults.shortcuts, ...shortcuts }, ...options };
};

/** The files in the built extension, as paths with forward slashes, exactly as in the ZIP */
const ExtensionFiles = () =>
{
	if( !fs.existsSync( BUILT ) )
	{
		throw new Error( 'dist/extension is missing. The tests build it first; run them with npx playwright test.' );
	}

	return fs.readdirSync( BUILT, { recursive: true, withFileTypes: true } )
		.filter( ( entry ) => entry.isFile() )
		.map( ( entry ) => path.relative( BUILT, path.join( entry.parentPath, entry.name ) ).split( path.sep ).join( '/' ) );
};

/**
 * Runs one of the repository's PowerShell scripts: with pwsh where it's installed (GitHub's Linux runners),
 * otherwise with Windows PowerShell. Throws with the script's output if it fails.
 * @param {string} script path from the repository root, or an absolute path
 * @param {string[]} args
 * @param {{cwd?: string, quiet?: boolean}} [options]
 * @returns {string} what it printed
 */
const RunPowerShell = ( script, args, { cwd = ROOT, quiet = false } = {} ) =>
{
	const file = path.isAbsolute( script ) ? script : path.join( ROOT, script );

	for( const shell of [ 'pwsh', 'powershell' ] )
	{
		const result = childProcess.spawnSync( shell, [ '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args ], { cwd, encoding: 'utf8' } );

		// Not installed: try the next one
		if( result.error && /** @type {NodeJS.ErrnoException} */ ( result.error ).code === 'ENOENT' )
		{
			continue;
		}

		const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;

		if( result.status !== 0 )
		{
			throw new Error( `${path.basename( file )} failed:
${output}` );
		}

		if( !quiet )
		{
			process.stdout.write( output );
		}

		return output;
	}

	throw new Error( 'This needs PowerShell: pwsh, or Windows PowerShell on Windows' );
};

// The flash colours, read from content.js so the tests can't drift from it, as the browser reports them. content.js
// keeps everything inside, so these are read from its text.
const Rgb = ( hex ) => `rgb(${[ 1, 3, 5 ].map( ( i ) => parseInt( hex.slice( i, i + 2 ), 16 ) ).join( ', ' )})`;
const FlashColour = ( name ) => Rgb( fs.readFileSync( path.join( ROOT, 'content.js' ), 'utf8' ).match( new RegExp( `const ${name} = '(#[0-9a-f]{6})'` ) )[ 1 ] );
const FLASH = { done: FlashColour( 'FLASH_OK' ), nothingDone: FlashColour( 'FLASH_NOTHING_DONE' ) };

// How long a flash stays on, also read from content.js
const FLASH_MS = Number( fs.readFileSync( path.join( ROOT, 'content.js' ), 'utf8' ).match( /const FLASH_MS = (\d+);/ )[ 1 ] );

// From the extension itself. A little past the longest default cooldown (Store's, the Steam one is shorter), to skip
// any of them with the pretend clock. How long content.js waits for Steam's page to answer, and on SteamDB for a
// popup that's being redrawn.
const PAST_COOLDOWN_MS = Math.max( ...Object.values( SHARED.CooldownsOf( SHARED.DEFAULT_SETTINGS ) ) ) + 100;
const ANSWER_MS = SHARED.PageBridge.ANSWER_MS;
const POPUP_WAIT_MS = SHARED.DecidePress.POPUP_WAIT_MS;

// What the mock pages in tests/pages/ count: clicks on their buttons by name, the keys that reached the page itself
// (not kept from it by the extension), and the messages content.js sent to background.js
const Clicks = ( page ) => page.evaluate( () => window.clicks );
const KeysSeenByPage = ( page ) => page.evaluate( () => window.keysSeenByPage );
const SentMessages = ( page ) => page.evaluate( () => window.__sentMessages );

/** What was recorded for the About tab's bug report details: "<action> <result>" for each shortcut press, oldest first */
const KeyResults = ( page ) => page.evaluate( () => ( window.__storage.local.recentKeys ?? [] ).map( ( record ) => `${record.action} ${record.result}` ) );

module.exports = { ROOT, BUILT, LoadScripts, NodePage, Clicks, KeysSeenByPage, SentMessages, KeyResults, FLASH, FLASH_MS, PAST_COOLDOWN_MS, ANSWER_MS, POPUP_WAIT_MS, SettingsReads, SettingsDelivered, RunPowerShell, InstallFakeExtensionApi, OpenWithContentScript, OpenOptionsPage, Key, SettingsWith, ExtensionFiles };
