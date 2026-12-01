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

const { InstallFakeExtensionApi } = require( './fake-extension-api' );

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
const SHARED = LoadScripts( [ 'shared.js', 'rulebook.js', 'store.js', 'page-bridge.js', 'key-press.js' ], { dir: ROOT } );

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

// The flash colours, from the extension itself, as the browser reports them
const Rgb = ( hex ) => `rgb(${[ 1, 3, 5 ].map( ( i ) => parseInt( hex.slice( i, i + 2 ), 16 ) ).join( ', ' )})`;
const FLASH = { done: Rgb( SHARED.DecidePress.FLASH.ok ), nothingDone: Rgb( SHARED.DecidePress.FLASH.nothingDone ) };

// How long a flash stays on
const FLASH_MS = SHARED.DecidePress.FLASH.ms;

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

module.exports = { ROOT, BUILT, LoadScripts, NodePage, SHARED, Clicks, KeysSeenByPage, SentMessages, KeyResults, FLASH, FLASH_MS, PAST_COOLDOWN_MS, ANSWER_MS, POPUP_WAIT_MS, SettingsReads, SettingsDelivered, RunPowerShell, InstallFakeExtensionApi, OpenWithContentScript, OpenOptionsPage, Key, SettingsWith, ExtensionFiles };
