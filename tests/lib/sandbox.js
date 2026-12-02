// @ts-check
'use strict';

// Running the extension's plain scripts in Node, and the facts the tests read from running them: the defaults, the
// timings and the flash colours, so the tests can't drift from the extension itself.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const vm = require( 'node:vm' );

const ROOT = path.join( __dirname, '..', '..' );

/**
 * Where build.ps1 unpacks the built extension. tests/global-setup.js builds it before the tests run, and every test
 * loads the extension's files from here, so a file the build leaves out breaks a test straight away.
 */
const BUILT = path.join( ROOT, 'dist', 'extension' );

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

// What the extension's plain scripts put in the global space, run once here: its own defaults, timings and helpers,
// so the tests can't drift from them. From the source folder, since the build may not be there yet when this file is
// first loaded.
const SCRIPT_GLOBALS = LoadScripts( [ 'shared.js', 'rulebook.js', 'store.js', 'page-bridge.js', 'key-press.js', 'key-recorder.js', 'settings-page.js' ], { dir: ROOT } );

/** A plain key shortcut, as the extension stores it */
const Key = ( letter, modifiers = {} ) => ( { code: `Key${letter}`, label: letter, ctrl: false, alt: false, shift: false, meta: false, ...modifiers } );

/**
 * Settings as the extension stores them: the defaults, with the given shortcuts and settings changed
 * @param {{shortcuts?: object, storeInBackground?: boolean, steamStorePages?: boolean, customCooldown?: boolean, steamCooldownMs?: number}} [changes]
 */
const SettingsWith = ( { shortcuts = {}, ...options } = {} ) =>
{
	const defaults = JSON.parse( JSON.stringify( SCRIPT_GLOBALS.DEFAULT_SETTINGS ) );
	return { ...defaults, shortcuts: { ...defaults.shortcuts, ...shortcuts }, ...options };
};

// The flash colours, from the extension itself, as the browser reports them
const Rgb = ( hex ) => `rgb(${[ 1, 3, 5 ].map( ( i ) => parseInt( hex.slice( i, i + 2 ), 16 ) ).join( ', ' )})`;
const FLASH = { done: Rgb( SCRIPT_GLOBALS.DecidePress.FLASH.ok ), nothingDone: Rgb( SCRIPT_GLOBALS.DecidePress.FLASH.nothingDone ) };

// How long a flash stays on
const FLASH_MS = SCRIPT_GLOBALS.DecidePress.FLASH.ms;

// From the extension itself. A little past the longest default cooldown (Store's, the Steam one is shorter), to skip
// any of them with the pretend clock. How long content.js waits for Steam's page to answer, and on SteamDB for a
// popup that's being redrawn.
const PAST_COOLDOWN_MS = Math.max( ...Object.values( SCRIPT_GLOBALS.CooldownsOf( SCRIPT_GLOBALS.DEFAULT_SETTINGS ) ) ) + 100;
const ANSWER_MS = SCRIPT_GLOBALS.PageBridge.ANSWER_MS;
const POPUP_WAIT_MS = SCRIPT_GLOBALS.DecidePress.POPUP_WAIT_MS;

// The settings page's own waits, and the two window sizes the page tests use: a phone-narrow window and the toolbar popup
const { STATUS_MS, SLIDER_SAVE_MS, RESET_CONFIRM_MS } = SCRIPT_GLOBALS.SettingsPage.TIMINGS;
const NARROW = { width: 320, height: 700 };
const POPUP = { width: 400, height: 600 };

module.exports = { ROOT, BUILT, LoadScripts, NodePage, SCRIPT_GLOBALS, Key, SettingsWith, FLASH, FLASH_MS, PAST_COOLDOWN_MS, ANSWER_MS, POPUP_WAIT_MS, STATUS_MS, SLIDER_SAVE_MS, RESET_CONFIRM_MS, NARROW, POPUP };
