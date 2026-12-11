// @ts-check
'use strict';

// Needs: nothing from the other files
//
// Used by most of the other scripts, and the only one background.js loads. The facts about the extension itself: the
// shortcut actions, the settings, the cooldown lengths, what a stored setting may be, the open-store message,
// the results a press can end as, ExtApi and ErrorText. The rulebook for which keys can be used is rulebook.js and the storage is store.js.
//
// Top-level names use `var`, not `const`: Firefox runs each content script file separately,
// and a top-level `const` or `let` from one file can't be seen from the next, so content.js would fail.
// `var` puts the name on the shared global object, which works in both Chrome and Firefox.

/**
 * @typedef {{code: string, label: string, ctrl: boolean, alt: boolean, shift: boolean, meta: boolean}} Shortcut
 * @typedef {{onlyWith?: string, cooldownGroup?: string, min?: number, max?: number, step?: number}} SettingExtras
 *   what a setting in SETTINGS may have besides its id, kind, default and Valid
 * @typedef {(typeof SETTINGS)[number]} Setting one entry of SETTINGS
 * @typedef {{shortcuts: Record<string, Shortcut|null>} & {[S in Setting as S['id']]: S['default']}} Settings
 *   the shortcuts, plus one value per entry of SETTINGS, so a new setting there is in this type too
 */

// Adding an action here also needs a way for hover-target.js to find it on the page. The list order matters: when
// two actions share a key, the first wins.
// defaultKey: the letter it starts out on. The README and the bug report form list the defaults too, and
// tests/package-docs.node.spec.js checks they agree.
// cooldown: actions in the same group share one cooldown. Everything that sends a request to Steam is "steam-request".
var SHORTCUT_ACTIONS = [
	{ id: 'store', defaultKey: 'Q', name: 'Store', description: 'Open the Steam store page', cooldown: 'store' },
	{ id: 'wishlist', defaultKey: 'W', name: 'Wishlist', description: 'Add to or remove from wishlist', cooldown: 'steam-request' },
	{ id: 'follow', defaultKey: 'E', name: 'Follow', description: 'Follow or unfollow', cooldown: 'steam-request' },
	{ id: 'ignore', defaultKey: 'R', name: 'Ignore', description: 'Ignore or unignore', cooldown: 'steam-request' },
	{ id: 'ignoreElsewhere', defaultKey: 'T', name: 'Ignore: played elsewhere', description: 'Steam game pages only: ignore as played on another platform', cooldown: 'steam-request' },
];

// How long a press keeps its cooldown group shut, in ms. key-press.js explains why there's one at all.
// Store's only stops a double press opening two tabs. The one for Wishlist, Follow and both Ignores can be changed
// on the settings page once "customCooldown" is on, in steps between min and max. Below min, Steam might start
// turning requests down for a while.
var STORE_COOLDOWN_MS = 1000;
var STEAM_COOLDOWN = { default: 500, min: 250, max: 2000, step: 50 };

// Every setting that isn't a shortcut. The defaults, loading, the "same settings?" check used by sync and the bug
// report details are all built from this list, so a new setting is one line here plus its control on the settings
// page, marked with data-setting="<its id>" in options.html (tests/package-scripts.node.spec.js checks they match).
//  - Valid: turns what was stored into a value the setting can have, or null to keep the default
//  - onlyWith: the switch it needs. While that's off this setting does nothing, so sync doesn't count a difference,
//    and the settings page shows its control only while the switch is on.
var SETTINGS = ( () =>
{
	/**
	 * A slider setting: a number from min to max in steps. What's stored is made into one the slider can show (in
	 * range, on a step), and anything that isn't a number gives null, so the default stays.
	 * onlyWith: the switch whose control shows it. cooldownGroup: the cooldown group whose length it sets while in use.
	 * @template {string} Id
	 * @param {Id} id @param {{default: number, min: number, max: number, step: number, onlyWith?: string, cooldownGroup?: string}} range
	 * @returns {{id: Id, kind: 'slider', default: number, Valid: ( stored: unknown ) => number|null} & SettingExtras}
	 */
	const Slider = ( id, range ) => ( {
		id,
		kind: 'slider',
		...range,
		Valid: ( stored ) => typeof stored === 'number' && Number.isFinite( stored )
			? Math.min( range.max, Math.max( range.min, Math.round( stored / range.step ) * range.step ) )
			: null,
	} );

	/**
	 * An on/off setting
	 * @template {string} Id
	 * @param {Id} id @param {boolean} on its default
	 * @returns {{id: Id, kind: 'switch', default: boolean, Valid: ( stored: unknown ) => boolean|null} & SettingExtras}
	 */
	const Switch = ( id, on ) => ( { id, default: on, kind: 'switch', Valid: ( stored ) => typeof stored === 'boolean' ? stored : null } );

	return [
		// Open the store page in a background tab instead of switching to it
		Switch( 'storeInBackground', true ),
		// Shortcuts also work on the Steam store, not just on steamdb.info
		Switch( 'steamStorePages', true ),
		// Use your own cooldown for Wishlist, Follow and Ignore instead of the default
		Switch( 'customCooldown', false ),
		Slider( 'steamCooldownMs', { ...STEAM_COOLDOWN, onlyWith: 'customCooldown', cooldownGroup: 'steam-request' } ),
	];
} )();

/**
 * Whether a setting does anything with these settings: always, unless it has an onlyWith switch that's off. The one
 * place that rule is written, for the cooldown, the sync check, the bug report and the settings page.
 * @param {{onlyWith?: string}} setting @param {Settings} settings
 */
var IsInUse = ( setting, settings ) => !setting.onlyWith || !!settings[ setting.onlyWith ];

/**
 * Each cooldown group's length with these settings, for DecidePress. A setting with a cooldownGroup sets that
 * group's length while it's in use; otherwise the group keeps its default.
 * @param {Settings} settings
 */
var CooldownsOf = ( settings ) =>
{
	const lengths = { 'store': STORE_COOLDOWN_MS, 'steam-request': STEAM_COOLDOWN.default };

	for( const setting of SETTINGS )
	{
		if( setting.cooldownGroup && IsInUse( setting, settings ) )
		{
			lengths[ setting.cooldownGroup ] = Number( settings[ setting.id ] );
		}
	}

	return lengths;
};

/** @type {Settings} */
var DEFAULT_SETTINGS = ( () =>
{
	/** @param {string} letter @returns {Shortcut} */
	const PlainKey = ( letter ) => ( {
		code: `Key${letter}`,
		label: letter,
		ctrl: false,
		alt: false,
		shift: false,
		meta: false,
	} );

	// Built from the lists, so the checker can't see the setting names in it: it's told they're all there
	return /** @type {Settings} */ ( {
		shortcuts: Object.fromEntries( SHORTCUT_ACTIONS.map( ( { id, defaultKey } ) => [ id, PlainKey( defaultKey ) ] ) ),
		...Object.fromEntries( SETTINGS.map( ( setting ) => [ setting.id, setting.default ] ) ),
	} );
} )();

var ExtApi = globalThis.browser ?? globalThis.chrome;

// background.js opens the settings page with this in the address after installing, and options.js shows the welcome
// when it's there
var WELCOME_QUERY = 'welcome';

// Every line the extension writes to the console starts with this
var LOG_PREFIX = '[Popup Hotkeys for SteamDB]';

/** @param {Shortcut|null} a @param {Shortcut|null} b */
var SameShortcut = ( a, b ) => !!a && !!b &&
	a.code === b.code &&
	a.ctrl === b.ctrl &&
	a.alt === b.alt &&
	a.shift === b.shift &&
	a.meta === b.meta;

/**
 * The one message content.js sends background.js: open this Steam store page in a new tab, in the background
 * (or not). background.js answers { success: true } once a tab opened, and { success: false } when it won't or
 * can't. PageBridge.StoreStep (page-bridge.js) decides what that answer means for the press.
 * @param {string} url @param {boolean} background
 */
var StoreRequest = ( url, background ) => ( { type: 'open-store', url, background } );

/** Whether a message is a StoreRequest. Its link still needs checking with IsSteamStoreLink. */
var IsStoreRequest = ( message ) => !!message && message.type === 'open-store';

/**
 * Whether a link may be opened by the Store shortcut: only a game, package or bundle page on the Steam store
 * (/app/, /sub/ or /bundle/ and its number), over https, with no username, password or port in the address. So a page
 * can't make Q open anything else on the store, like your account. DecidePress (key-press.js) checks it before Store
 * asks for a tab, and background.js checks it again.
 * @param {string} url
 */
var IsSteamStoreLink = ( url ) =>
{
	try
	{
		const { protocol, hostname, username, password, port, pathname } = new URL( url );
		return protocol === 'https:' && hostname === 'store.steampowered.com' && username === '' && password === '' && port === ''
			&& /^\/(app|sub|bundle)\/\d+(\/|$)/.test( pathname );
	}
	catch
	{
		return false;
	}
};

/** What to say about something that was thrown. Usually an Error, but anything can be thrown. */
var ErrorText = ( error ) => error instanceof Error ? error.message : String( error );

/**
 * Every result a shortcut press can end as, and who makes it: the key gate (typing and composing, passed through
 * by key-press.js), key-press.js itself (`press`), or page-bridge.js (`bridge`, the answers that come later).
 * `run` says a result that repeats collapses into one record in the key log: `site` is one per site, `site-and-key`
 * one per site and shortcut. The bug report's sentences for them are in diagnostics.js (KEY_RESULTS), which
 * Steam pages never load. tests/package-scripts.node.spec.js checks all of these lists against each other.
 */
var KEY_RESULT_KINDS = {
	'done': { by: [ 'press', 'bridge' ] },
	'typing': { by: [ 'gate' ], run: 'site' },
	'composing': { by: [ 'gate' ] },
	'steam-off': { by: [ 'press' ], run: 'site' },
	'no-target': { by: [ 'press' ] },
	'no-game-buttons': { by: [ 'press' ] },
	'not-here': { by: [ 'press' ], run: 'site-and-key' },
	'cooldown': { by: [ 'press' ] },
	'steam-busy': { by: [ 'press' ] },
	'dropped': { by: [ 'press' ] },
	'not-a-store-link': { by: [ 'press' ] },
	'no-listener': { by: [ 'press' ] },
	'waiting': { by: [ 'bridge' ] },
	'page-unavailable': { by: [ 'bridge' ] },
	'no-answer': { by: [ 'bridge' ] },
	'extension-said-no': { by: [ 'bridge' ] },
	'opened-directly': { by: [ 'bridge' ] },
	'steam-failed': { by: [ 'bridge' ] },
};

/** @returns {Settings} */
var CloneDefaults = () => structuredClone( DEFAULT_SETTINGS );

// Real key names and labels are a few characters ("KeyQ", "Ctrl + Shift + Q"), and so is every field of a key record.
// Anything read back from storage that's much longer than that is broken or made up.
var MAX_PLAIN_TEXT = 32;

/**
 * The rule for text read back from storage that ends up on a line of the bug report: a short string, without a line
 * break or other control character that could add a fake line
 */
var PlainText = ( text ) => typeof text === 'string' && text.length <= MAX_PLAIN_TEXT && !/[\p{Cc}\u2028\u2029]/u.test( text );

/**
 * A shortcut's label is shown on its key and read out, so on top of that it needs something you can see: not only
 * spaces, and no invisible formatting characters (zero-width ones, or ones that flip the text's direction) that could
 * make it look like another key
 */
var VisibleLabel = ( text ) => PlainText( text ) && text.trim() !== '' && !/\p{Cf}/u.test( text );

// Keys that are never a shortcut by themselves, by the name the browser gives them (KeyboardEvent.key) and the codes
// they can have. The recorder waits for another key while only these are held, so it never saves one.
var MODIFIER_KEYS = {
	Control: [ 'ControlLeft', 'ControlRight' ],
	Alt: [ 'AltLeft', 'AltRight' ],
	AltGraph: [ 'AltRight' ],
	Shift: [ 'ShiftLeft', 'ShiftRight' ],
	Meta: [ 'MetaLeft', 'MetaRight' ],
	OS: [ 'OSLeft', 'OSRight' ],
	CapsLock: [ 'CapsLock' ],
	Fn: [ 'Fn' ],
};

// Keys that do something else when pressed alone while a row records, so they're never saved without a modifier:
// Escape cancels, Backspace and Delete turn the shortcut off. Their key names and codes are the same.
var RECORDER_KEYS = [ 'Escape', 'Backspace', 'Delete' ];

/**
 * Whether a shortcut can be stored and read back as it is: a key code, a label you can see, the four modifiers, and
 * a key the recorder could have saved. NormalizeSettings keeps a stored shortcut only if this says yes, and the
 * rulebook refuses a new key it says no to, so a saved key never quietly turns back into the default.
 * @param {Shortcut} s
 */
var IsStorableShortcut = ( s ) => !!s && typeof s === 'object' &&
	typeof s.code === 'string' && s.code !== '' && PlainText( s.code ) &&
	VisibleLabel( s.label ) &&
	[ s.ctrl, s.alt, s.shift, s.meta ].every( ( flag ) => typeof flag === 'boolean' ) &&
	!Object.values( MODIFIER_KEYS ).some( ( codes ) => codes.includes( s.code ) ) &&
	!( RECORDER_KEYS.includes( s.code ) && !s.ctrl && !s.alt && !s.shift && !s.meta );

/**
 * Turns whatever was stored into complete settings: anything missing or broken gets its default.
 * @returns {Settings}
 */
var NormalizeSettings = ( () =>
{
	/** A stored shortcut is either null (turned off) or one IsStorableShortcut accepts. Anything else is ignored. */
	const IsValidShortcut = ( s ) => s === null || IsStorableShortcut( s );

	/** Only the six fields a shortcut has, so nothing else that came along with a synced one is kept */
	const Rebuilt = ( s ) => s === null ? null : { code: s.code, label: s.label, ctrl: s.ctrl, alt: s.alt, shift: s.shift, meta: s.meta };

	return ( stored ) =>
	{
		const settings = CloneDefaults();

		if( !stored || typeof stored !== 'object' )
		{
			return settings;
		}

		for( const { id, Valid } of SETTINGS )
		{
			/** @type {Record<string, unknown>} */ ( settings )[ id ] = Valid( stored[ id ] ) ?? settings[ id ];
		}

		for( const { id } of SHORTCUT_ACTIONS )
		{
			// A broken entry keeps the default rather than showing up as "undefined" in the settings
			if( stored.shortcuts && Object.hasOwn( stored.shortcuts, id ) && IsValidShortcut( stored.shortcuts[ id ] ) )
			{
				settings.shortcuts[ id ] = Rebuilt( stored.shortcuts[ id ] );
			}
		}

		return settings;
	};
} )();

/**
 * Whether two stored settings do the same thing. Shortcuts are compared by key and modifiers, not by their label:
 * the same key can be labelled differently on another keyboard layout (e.g. "'" here, "Ä" on a German one).
 */
var SameSettings = ( a, b ) =>
{
	const first = NormalizeSettings( a );
	const second = NormalizeSettings( b );

	// A setting that does nothing on either side, like the cooldown with "customCooldown" off on both, isn't a difference
	const Unused = ( setting ) => !IsInUse( setting, first ) && !IsInUse( setting, second );

	return SETTINGS.every( ( setting ) => Unused( setting ) || first[ setting.id ] === second[ setting.id ] ) &&
		SHORTCUT_ACTIONS.every( ( { id } ) =>
		{
			const x = first.shortcuts[ id ];
			const y = second.shortcuts[ id ];
			return x === null || y === null ? x === y : SameShortcut( x, y );
		} );
};
