'use strict';

// Needs: SHORTCUT_ACTIONS, SETTINGS, IsInUse, ErrorText and ExtApi from shared.js; JudgeSettings, FormatShortcut and PLATFORM from
// rulebook.js; SettingsStore and KeyLog from store.js
//
// The details the About tab copies for a bug report. Loaded only by options.html, after shared.js, rulebook.js and
// store.js.
//
// It gathers its own facts straight from storage and the browser, rather than from what the settings page shows,
// because a bug report is exactly when something may have gone wrong: if the settings can't be read, the report
// says so instead of showing the defaults as if they were yours. Nothing here is sent anywhere; you paste it yourself.

/**
 * Every result a key record can have, and what it means in plain words, for the bug report details. The results
 * themselves, and who makes them, are KEY_RESULT_KINDS in shared.js. key-press.js (DecidePress.RESULTS, with typing
 * and composing passed through from KeyGate) and page-bridge.js (PageBridge.RESULTS) list the ones they make, and
 * tests/package-scripts.node.spec.js checks all of these lists match this one exactly.
 * Only the bug report uses the sentences, so they live here and Steam pages never load them.
 */
var KEY_RESULTS = {
	'done': 'it worked',
	'typing': 'you were typing in a text box, so the key was left to the page',
	'composing': 'you were typing an accent or in another language, so the key was left to the page',
	'steam-off': '"Also on the Steam store" is turned off',
	'no-target': 'nothing under the mouse',
	'no-game-buttons': 'on a game page, but its Wishlist, Follow and Ignore buttons weren\'t found (you may be signed out of Steam, or Steam changed the page)',
	'not-here': 'the game here has no button for this (on SteamDB, Wishlist, Follow and Ignore need the SteamDB extension, and Ignore: played elsewhere only works on Steam game pages)',
	'cooldown': 'too soon after the one before (the cooldown, which you can change in the settings)',
	'steam-busy': 'Steam hadn\'t answered the one before yet, so this one was ignored',
	'dropped': 'the key was held back while SteamDB redrew its popup, then the settings changed or couldn\'t be read, so nothing was done',
	'not-a-store-link': 'the link isn\'t a game, package or bundle page on the Steam store',
	'no-listener': 'the extension has no way to press that shortcut here (a gap in the extension, please report it)',
	'waiting': 'sent, but the tab was closed or reloaded before an answer came',
	'page-unavailable': 'Steam\'s page couldn\'t do it: the button or menu option wasn\'t there',
	'no-answer': 'no answer in time',
	'extension-said-no': 'the extension wouldn\'t open it',
	'opened-directly': 'opened by the page itself, because this tab had lost touch with the extension (it was left open while the extension updated, and not reloaded)',
	'steam-failed': 'Steam didn\'t save it: the request to Steam failed (you may be offline, or Steam is refusing requests for a while)',
};

/**
 * The browser's name and main version, from its user agent. Edge, Opera and Vivaldi also say "Chrome" in theirs,
 * so they're checked first. Brave's says only "Chrome", so Brave is told by its own check, passed in as isBrave.
 * @param {string} userAgent @param {boolean} [isBrave]
 */
var BrowserName = ( userAgent, isBrave = false ) =>
{
	for( const [ token, name ] of [ [ 'Firefox', 'Firefox' ], [ 'Edg', 'Edge' ], [ 'OPR', 'Opera' ], [ 'Vivaldi', 'Vivaldi' ], [ 'Chrome', isBrave ? 'Brave' : 'Chrome' ] ] )
	{
		const match = new RegExp( `${token}/(\\d+)` ).exec( userAgent );

		if( match )
		{
			return `${name} ${match[ 1 ]}`;
		}
	}

	return 'unknown browser';
};

/**
 * The report's text from the facts. Each fact may be an error message instead, when it couldn't be read.
 * @param {{version: string, browser: string, platform: Platform, syncOn: boolean|null, settings: Settings|null,
 *   recent: KeyRecord[]|null, errors?: {settings?: string, recent?: string}}} facts
 */
var BugReportDetails = ( { version, browser, platform, syncOn, settings, recent, errors = {} } ) =>
{
	const os = platform.mac ? 'Mac' : platform.windows ? 'Windows' : platform.linux ? 'Linux' : 'another OS';
	const lines = [ `Popup Hotkeys for SteamDB ${version}`, `Browser: ${browser} on ${os}` ];

	if( settings )
	{
		const verdicts = JudgeSettings( settings.shortcuts, platform );

		lines.push(
			`Sync: ${syncOn ? 'on' : 'off'}`,
			'Shortcuts:',
			...SHORTCUT_ACTIONS.map( ( { id, name } ) =>
			{
				const shortcut = settings.shortcuts[ id ];
				const { verdict, reason } = verdicts[ id ];
				return `  ${name}: ${shortcut ? FormatShortcut( shortcut, platform ) : 'off'}${verdict === 'ok' ? '' : ` (${verdict}: ${reason})`}`;
			} ),
			'Settings:',
			...SETTINGS.map( ( setting ) =>
			{
				const { id, kind, onlyWith } = setting;
				const value = kind === 'switch' ? ( settings[ id ] ? 'on' : 'off' ) : settings[ id ];
				return `  ${id}: ${value}${IsInUse( setting, settings ) ? '' : ` (not used, ${onlyWith} is off)`}`;
			} ),
		);
	}
	else
	{
		lines.push( `Settings: couldn't be read: ${errors.settings ?? 'unknown error'}` );
	}

	// To the minute: enough to match a press to what you remember, without a trail of exactly when you were on Steam
	lines.push( 'Last shortcut presses (times in UTC, to the minute):' );

	// Only a result's own sentence: a stored result named after something every object has ("toString") gets none
	const Meaning = ( result ) => Object.hasOwn( KEY_RESULTS, result ) ? ` (${KEY_RESULTS[ result ]})` : '';

	// Where on the page it happened, why the page couldn't do it, and the page's language, for the ones that say
	const Where = ( { layout, why, lang } ) =>
	{
		const facts = [ layout, why, lang ].filter( Boolean );
		return facts.length ? ` [${facts.join( ', ' )}]` : '';
	};

	if( recent )
	{
		lines.push( ...( recent.length
			? recent.map( ( record ) => `  ${record.time.replace( 'T', ' ' ).slice( 0, 16 )} ${record.site} ${record.action}: ${record.result}${Meaning( record.result )}${Where( record )}` )
			: [ '  (none yet)' ] ) );
	}
	else
	{
		lines.push( `  couldn't be read: ${errors.recent ?? 'unknown error'}` );
	}

	return lines.join( '\n' );
};

/** Gathers the facts and returns the report's text */
var BugReportText = async() =>
{
	const facts = {
		version: ExtApi.runtime.getManifest().version,
		browser: BrowserName( navigator.userAgent, !!( await navigator.brave?.isBrave?.().catch( () => false ) ) ),
		platform: PLATFORM,
		syncOn: null,
		settings: null,
		recent: null,
		errors: {},
	};

	try
	{
		Object.assign( facts, await SettingsStore.read() );
	}
	catch( error )
	{
		facts.errors.settings = ErrorText( error );
	}

	try
	{
		facts.recent = await KeyLog.read();
	}
	catch( error )
	{
		facts.errors.recent = ErrorText( error );
	}

	return BugReportDetails( facts );
};
