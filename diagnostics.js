'use strict';

// Needs: SettingsStore, KeyLog, KEY_RESULTS, SHORTCUT_ACTIONS, SETTINGS, JudgeSettings, FormatShortcut, PLATFORM and
// ExtApi from shared.js
//
// The details the About tab copies for a bug report. Loaded only by options.html, after shared.js.
//
// It gathers its own facts straight from storage and the browser, rather than from what the settings page shows,
// because a bug report is exactly when something may have gone wrong: if the settings can't be read, the report
// says so instead of showing the defaults as if they were yours. Nothing here is sent anywhere; you paste it yourself.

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
			'Options:',
			...SETTINGS.map( ( { id, kind, onlyWith } ) =>
			{
				const value = kind === 'switch' ? ( settings[ id ] ? 'on' : 'off' ) : settings[ id ];
				return `  ${id}: ${value}${onlyWith && !settings[ onlyWith ] ? ` (not used, ${onlyWith} is off)` : ''}`;
			} ),
		);
	}
	else
	{
		lines.push( `Settings: couldn't be read: ${errors.settings ?? 'unknown error'}` );
	}

	lines.push( 'Last key presses (times in UTC):' );

	if( recent )
	{
		lines.push( ...( recent.length
			? recent.map( ( record ) => `  ${record.time.replace( 'T', ' ' ).slice( 0, 19 )} ${record.site} ${record.action}: ${record.result}${KEY_RESULTS[ record.result ] ? ` (${KEY_RESULTS[ record.result ]})` : ''}` )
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
		facts.errors.settings = error.message;
	}

	try
	{
		facts.recent = await KeyLog.read();
	}
	catch( error )
	{
		facts.errors.recent = error.message;
	}

	return BugReportDetails( facts );
};
