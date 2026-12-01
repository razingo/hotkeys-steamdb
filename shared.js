'use strict';

// Needs: nothing from the other files
//
// Used by content.js, key-press.js, background.js, options.js, settings-page.js and diagnostics.js
//
// Settings are stored under "settings" in storage.sync, or storage.local when the user turns sync off.
// That choice is stored as "syncSettings" in storage.local.
//
// Top-level names use `var`, not `const`: Firefox runs each content script file separately,
// and a top-level `const` or `let` from one file can't be seen from the next, so content.js would fail.
// `var` puts the name on the shared global object, which works in both Chrome and Firefox.

/**
 * @typedef {{code: string, label: string, ctrl: boolean, alt: boolean, shift: boolean, meta: boolean}} Shortcut
 * @typedef {{shortcuts: Record<string, Shortcut|null>, storeInBackground: boolean, steamStorePages: boolean,
 *   customCooldown: boolean, steamCooldownMs: number}} Settings
 */

// Adding an action here also needs a default key below and a way for hover-target.js to find it on the page.
// tests/package.spec.js checks the default key. The list order matters: when two actions share a key, the first wins.
// cooldown: actions in the same group share one cooldown. Everything that sends a request to Steam is "steam-request".
var SHORTCUT_ACTIONS = [
	{ id: 'store', name: 'Store', description: 'Open the Steam store page', cooldown: 'store' },
	{ id: 'wishlist', name: 'Wishlist', description: 'Add to or remove from wishlist', cooldown: 'steam-request' },
	{ id: 'follow', name: 'Follow', description: 'Follow or unfollow', cooldown: 'steam-request' },
	{ id: 'ignore', name: 'Ignore', description: 'Ignore or unignore', cooldown: 'steam-request' },
	{ id: 'ignoreElsewhere', name: 'Ignore: played elsewhere', description: 'Steam game pages only: ignore as played on another platform', cooldown: 'steam-request' },
];

/** @param {string} letter @returns {Shortcut} */
var PlainKey = ( letter ) => ( {
	code: `Key${letter}`,
	label: letter,
	ctrl: false,
	alt: false,
	shift: false,
	meta: false,
} );

// How long a press keeps its cooldown group shut, in ms. key-press.js explains why there's one at all.
// Store's only stops a double press opening two tabs. The one for Wishlist, Follow and both Ignores can be changed
// on the settings page once "customCooldown" is on, in steps between min and max. Below min, Steam might start
// turning requests down for a while.
var STORE_COOLDOWN_MS = 1000;
var STEAM_COOLDOWN = { default: 500, min: 250, max: 2000, step: 50 };

/** A stored cooldown made into one the slider can show: a number, in range, on a step. Anything else gives null. */
var ValidCooldown = ( ms ) =>
{
	if( typeof ms !== 'number' || !Number.isFinite( ms ) )
	{
		return null;
	}

	const { min, max, step } = STEAM_COOLDOWN;
	return Math.min( max, Math.max( min, Math.round( ms / step ) * step ) );
};

/** An on/off setting @param {string} id @param {boolean} on its default */
var Switch = ( id, on ) => ( { id, default: on, kind: 'switch', Valid: ( stored ) => typeof stored === 'boolean' ? stored : null } );

// Every setting that isn't a shortcut. The defaults, loading, the "same settings?" check used by sync and the bug
// report details are all built from this list, so a new setting is one line here plus its control on the settings
// page, marked with data-setting="<its id>" in options.html (tests/package.spec.js checks they match).
//  - Valid: turns what was stored into a value the setting can have, or null to keep the default
//  - onlyWith: the switch it needs. While that's off this setting does nothing, so sync doesn't count a difference.
var SETTINGS = [
	// Open the store page in a background tab instead of switching to it
	Switch( 'storeInBackground', true ),
	// Shortcuts also work on the Steam store, not just on steamdb.info
	Switch( 'steamStorePages', true ),
	// Use your own cooldown for Wishlist, Follow and Ignore instead of the default
	Switch( 'customCooldown', false ),
	{ id: 'steamCooldownMs', default: STEAM_COOLDOWN.default, kind: 'slider', Valid: ValidCooldown, onlyWith: 'customCooldown' },
];

/** Each cooldown group's length with these settings, for DecidePress @param {Settings} settings */
var CooldownsOf = ( settings ) => ( {
	'store': STORE_COOLDOWN_MS,
	'steam-request': settings.customCooldown ? settings.steamCooldownMs : STEAM_COOLDOWN.default,
} );

/** @type {Settings} */
var DEFAULT_SETTINGS = {
	shortcuts: {
		store: PlainKey( 'Q' ),
		wishlist: PlainKey( 'W' ),
		follow: PlainKey( 'E' ),
		ignore: PlainKey( 'R' ),
		ignoreElsewhere: PlainKey( 'T' ),
	},
	...Object.fromEntries( SETTINGS.map( ( setting ) => [ setting.id, setting.default ] ) ),
};

var ExtApi = globalThis.browser ?? globalThis.chrome;

// Every line the extension writes to the console starts with this
var LOG_PREFIX = '[Popup Hotkeys for SteamDB]';

/**
 * The last few shortcut presses and what became of each, for bug reports. Kept in this browser's local extension
 * storage, never synced, and never with links or game ids: only when, which site, which action and the result
 * ("done" or a short reason). The settings page's About tab copies them out.
 *
 * One press is one record. When something fails after the press was sent (no answer from the extension, or Steam's
 * page couldn't do it), that same record is settled with the reason instead of a second one being added. A run of
 * shortcut keys pressed while typing in a text box becomes one "typing" record, so typing a search can't push the
 * press you want to report out of the list.
 * @typedef {{id: string, time: string, site: 'steam'|'steamdb', action: string, result: string}} KeyRecord
 *   result is one of KEY_RESULTS
 */
/**
 * Runs storage changes one after another: each read, change and write finishes before the next one reads, so two
 * changes close together can't both start from the same old value and lose one. Each store keeps its own. A failed
 * change rejects for its caller and doesn't stop the ones after it.
 * Only within one page: the popup and a settings tab each have their own, but every change re-reads right before
 * it writes, so they'd have to land within the same moment to overlap. Not worth asking background.js every time.
 * @returns {<T>( task: () => Promise<T> ) => Promise<T>}
 */
var InTurn = () =>
{
	let queue = Promise.resolve();

	return ( task ) =>
	{
		const run = queue.then( task );
		queue = run.catch( () => {} );
		return run;
	};
};

/**
 * Every result a key record can have, and what it means in plain words, for the bug report details. key-press.js
 * (DecidePress.RESULTS, with typing and composing passed through from KeyGate) and page-bridge.js
 * (PageBridge.RESULTS) list the ones they make, and tests/package.spec.js checks those lists match this one exactly.
 */
var KEY_RESULTS = {
	'done': 'it worked',
	'typing': 'you were typing in a text box, so the key was left to the page',
	'composing': 'you were typing an accent or in another language, so the key was left to the page',
	'steam-off': '"Also on the Steam store" is turned off',
	'no-target': 'nothing under the mouse',
	'not-here': 'the game here has no button for this. On SteamDB, Wishlist, Follow and Ignore need the SteamDB extension; Played elsewhere only works on Steam game pages',
	'cooldown': 'too soon after the one before (the cooldown, which you can change in the settings)',
	'not-a-store-link': 'the link is not a Steam store page',
	'no-listener': 'nothing on this page can do it this way',
	'waiting': 'sent, but the tab was closed or reloaded before an answer came',
	'page-unavailable': 'Steam\'s page could not do it: the button or menu option was not there',
	'no-answer': 'no answer in time',
	'extension-said-no': 'the extension would not open it',
	'opened-directly': 'opened without the extension\'s help, in a tab left open while it updated',
};

var KeyLog = ( () =>
{
	const KEY = 'recentKeys';
	const MAX = 10;

	// Results that say the same thing every time, so a run of them on one site is one record: the first, saying
	// when the run started. Typing a search can't push out the press you wanted to report. For not-here the key
	// matters (W, E and R on a SteamDB popup without the SteamDB extension are three different questions), so its runs
	// are per key too.
	const RUNS = new Set( [ 'typing', 'steam-off', 'not-here' ] );
	const RUNS_PER_KEY = new Set( [ 'not-here' ] );

	/**
	 * The list after adding a record. A record that only continues a run leaves the list as it was, the very same
	 * list, so add can tell there's nothing to write.
	 * @param {KeyRecord[]} recent @param {KeyRecord} record @returns {KeyRecord[]}
	 */
	const AddTo = ( recent, record ) =>
	{
		const last = recent.at( -1 );

		const sameKey = !RUNS_PER_KEY.has( record.result ) || last?.action === record.action;

		if( RUNS.has( record.result ) && last?.result === record.result && last.site === record.site && sameKey )
		{
			return recent;
		}

		return [ ...recent, record ].slice( -MAX );
	};

	/**
	 * The list after settling one record with what finally happened. Gone already (pushed out): the very same list,
	 * so nothing is written.
	 * @param {KeyRecord[]} recent @param {string} id @param {string} result @returns {KeyRecord[]}
	 */
	const SettleIn = ( recent, id, result ) => recent.some( ( record ) => record.id === id )
		? recent.map( ( record ) => record.id === id ? { ...record, result } : record )
		: recent;

	// One change at a time, so a press and its late failure can't overwrite each other
	const inTurn = InTurn();

	/**
	 * Applies one change in turn, after the ones before it have landed, and writes only if the list changed. A record
	 * that only continues a run, or settles one that's gone, gives back the same list, so nothing is written and no
	 * other tab is woken.
	 */
	const Change = ( change ) => inTurn( async() =>
	{
		const { [ KEY ]: recent = [] } = await ExtApi.storage.local.get( KEY );
		const changed = change( recent );

		if( changed !== recent )
		{
			await ExtApi.storage.local.set( { [ KEY ]: changed } );
		}
	} ).catch( () =>
	{
		// In a tab left open while the extension updated, storage can't be reached. Not worth more than this.
	} );

	/** @param {KeyRecord} record */
	const add = ( record ) => Change( ( recent ) => AddTo( recent, record ) );

	/** @param {string} id @param {string} result */
	const settle = ( id, result ) => Change( ( recent ) => SettleIn( recent, id, result ) );

	/** @returns {Promise<KeyRecord[]>} oldest first */
	const read = async() => ( await ExtApi.storage.local.get( KEY ) )[ KEY ] ?? [];

	const clear = () => inTurn( () => ExtApi.storage.local.remove( KEY ) );

	return { add, settle, read, clear, AddTo, SettleIn };
} )();

/**
 * Whether a link may be opened by the Store shortcut: only pages on the Steam store, over https.
 * content.js checks it before asking for a tab (and before its own fallback), and background.js checks it again.
 * @param {string} url
 */
var IsSteamStoreLink = ( url ) =>
{
	try
	{
		const { protocol, hostname } = new URL( url );
		return protocol === 'https:' && hostname === 'store.steampowered.com';
	}
	catch
	{
		return false;
	}
};

var MODIFIER_KEYS = new Set( [ 'Control', 'Alt', 'AltGraph', 'Shift', 'Meta', 'OS', 'CapsLock', 'Fn' ] );

/**
 * The OS and browser the shortcut rules are judged for. Normally the one this runs in,
 * but tests pass their own so every OS and browser gets checked on any machine.
 * @typedef {{mac: boolean, windows: boolean, linux: boolean, firefox: boolean}} Platform
 */

/** @returns {Platform} */
var DetectPlatform = ( nav = navigator ) =>
{
	const system = nav.platform || nav.userAgent;
	const mac = /Mac|iPhone|iPad/.test( system );
	const windows = /Win/.test( system );

	return {
		mac,
		windows,
		linux: !mac && !windows && /Linux/.test( system ),
		firefox: /Firefox\//.test( nav.userAgent ),
	};
};

var PLATFORM = DetectPlatform();

/** A stored shortcut is either null (turned off) or a full shortcut object. Anything else is ignored. */
var IsValidShortcut = ( s ) => s === null || ( !!s && typeof s === 'object' &&
	typeof s.code === 'string' && s.code !== '' &&
	typeof s.label === 'string' &&
	[ s.ctrl, s.alt, s.shift, s.meta ].every( ( flag ) => typeof flag === 'boolean' ) );

/** @returns {Settings} */
var CloneDefaults = () => JSON.parse( JSON.stringify( DEFAULT_SETTINGS ) );

/**
 * Turns whatever was stored into complete settings: anything missing or broken gets its default.
 * @returns {Settings}
 */
var NormalizeSettings = ( stored ) =>
{
	const settings = CloneDefaults();

	if( !stored || typeof stored !== 'object' )
	{
		return settings;
	}

	for( const { id, Valid } of SETTINGS )
	{
		settings[ id ] = Valid( stored[ id ] ) ?? settings[ id ];
	}

	for( const { id } of SHORTCUT_ACTIONS )
	{
		// A broken entry keeps the default rather than showing up as "undefined" in the settings
		if( stored.shortcuts && Object.hasOwn( stored.shortcuts, id ) && IsValidShortcut( stored.shortcuts[ id ] ) )
		{
			settings.shortcuts[ id ] = stored.shortcuts[ id ];
		}
	}

	return settings;
};

/**
 * Whether two stored settings do the same thing. Shortcuts are compared by key and modifiers, not by their label:
 * the same key can be labelled differently on another keyboard layout (e.g. "'" here, "Ä" on a German one).
 */
var SameSettings = ( a, b ) =>
{
	const first = NormalizeSettings( a );
	const second = NormalizeSettings( b );

	// A setting that does nothing on either side, like the cooldown with "customCooldown" off on both, isn't a difference
	const Unused = ( { onlyWith } ) => !!onlyWith && !first[ onlyWith ] && !second[ onlyWith ];

	return SETTINGS.every( ( setting ) => Unused( setting ) || first[ setting.id ] === second[ setting.id ] ) &&
		SHORTCUT_ACTIONS.every( ( { id } ) =>
		{
			const x = first.shortcuts[ id ];
			const y = second.shortcuts[ id ];
			return x === null || y === null ? x === y : SameShortcut( x, y );
		} );
};

/**
 * The settings store: the only thing that reads or writes settings. content.js, options.js and diagnostics.js talk to it,
 * nothing else keeps its own copy as the truth.
 *
 * - read(): the settings and whether sync is on, straight from storage; throws if they can't be read (for diagnostics)
 * - update( change ): reads what's stored now, lets change edit it, and writes it back only if something changed.
 *   Never writes after a failed read, so a read error can't replace your settings with the defaults.
 * - watch( callback ): calls back now and after every change with the newest settings and whether sync is on.
 *   When reading fails, it hands over the defaults, so keys still work, plus why the read failed.
 * - setSync( on, keep ): turns sync on or off, see below
 */
var SettingsStore = ( () =>
{
	// Every read-change-write here goes in turn, so two quick changes (two options ticked one after the other)
	// can't both start from the same settings and undo one another
	const inTurn = InTurn();

	// Whether settings sync between browsers. This choice itself is stored locally, so each browser decides for itself.
	const IsSyncOn = async() => ( await ExtApi.storage.local.get( 'syncSettings' ) ).syncSettings !== false;

	// Straight from storage. Throws if that fails; each caller decides what a failure means.
	/** @returns {Promise<{settings: Settings, syncOn: boolean}>} */
	const Read = async() =>
	{
		const syncOn = await IsSyncOn();
		const { settings } = await ExtApi.storage[ syncOn ? 'sync' : 'local' ].get( 'settings' );

		return { settings: NormalizeSettings( settings ), syncOn };
	};

	/**
	 * change gets a copy of the stored settings to edit, or returns whole new settings (Reset returns the defaults).
	 * Skipping writes that change nothing keeps well clear of the browser's limit on how often sync may be written.
	 * Labels count as a change, so re-recording the same key on another keyboard layout still saves the new label.
	 * @param {( settings: Settings ) => Settings|void} change
	 * @returns {Promise<boolean>} whether anything was written
	 */
	const update = ( change ) => inTurn( async() =>
	{
		const { settings, syncOn } = await Read();
		const before = JSON.stringify( settings );
		const after = NormalizeSettings( change( settings ) ?? settings );

		if( JSON.stringify( after ) === before )
		{
			return false;
		}

		await ExtApi.storage[ syncOn ? 'sync' : 'local' ].set( { settings: after } );
		return true;
	} );

	/**
	 * Two changes close together (turning sync on writes to both storage areas) start two reads, which can finish
	 * in either order. Each read is numbered, and an answer older than one already passed on is dropped.
	 * readError is '' when the read worked. Otherwise settings are the defaults and aren't yours, which the settings
	 * page has to say instead of showing them.
	 * @param {( settings: Settings, syncOn: boolean, readError: string ) => void} callback
	 */
	const watch = ( callback ) =>
	{
		let started = 0;
		let delivered = 0;

		const Refresh = async() =>
		{
			const mine = ++started;
			let result;

			try
			{
				result = await Read();
			}
			catch( error )
			{
				console.error( LOG_PREFIX, 'Failed to load settings', error );
				result = { settings: CloneDefaults(), syncOn: true, readError: error instanceof Error ? error.message : String( error ) };
			}

			if( mine < delivered )
			{
				return;
			}

			delivered = mine;
			callback( result.settings, result.syncOn, result.readError ?? '' );
		};

		// Settings live in sync or local storage depending on the sync switch, so react to both
		ExtApi.storage.onChanged.addListener( ( changes ) =>
		{
			if( changes.settings || changes.syncSettings )
			{
				Refresh();
			}
		} );

		Refresh();
	};

	/**
	 * Turns sync on or off, working from what's stored in this browser.
	 *
	 * Off: this browser keeps its current settings, now stored locally. Returns 'kept'.
	 *
	 * On: nothing is overwritten without asking.
	 * - Nothing synced yet: this browser's settings become the synced ones ('uploaded').
	 * - Synced settings are the same as this browser's: sync just turns on ('same').
	 * - They differ: sync stays off and this returns 'conflict', so the settings page can ask which to keep.
	 *   Call again with keep = 'this' (upload this browser's, 'uploaded') or 'synced' (switch to those, 'adopted').
	 *
	 * @param {boolean} enabled @param {'this'|'synced'} [keep]
	 * @returns {Promise<'kept'|'uploaded'|'same'|'adopted'|'conflict'>}
	 */
	const setSync = ( enabled, keep ) => inTurn( async() =>
	{
		const { settings } = await Read();

		if( !enabled )
		{
			await ExtApi.storage.local.set( { syncSettings: false, settings } );
			return 'kept';
		}

		const { settings: synced } = await ExtApi.storage.sync.get( 'settings' );
		const hasSynced = !!synced && typeof synced === 'object';
		const same = hasSynced && SameSettings( synced, settings );

		if( hasSynced && !same && !keep )
		{
			return 'conflict';
		}

		// Upload first, then switch over. The other way round, open tabs react to the switch and could read
		// the synced settings for a moment before this browser's have arrived there.
		const upload = !hasSynced || keep === 'this';

		if( upload )
		{
			await ExtApi.storage.sync.set( { settings } );
		}

		await ExtApi.storage.local.set( { syncSettings: true } );

		if( upload )
		{
			return 'uploaded';
		}

		return same ? 'same' : 'adopted';
	} );

	return { read: Read, update, watch, setSync };
} )();

/**
 * Human readable name for the key itself, independent of keyboard layout where possible.
 * @param {KeyboardEvent} e
 */
var KeyLabel = ( e ) =>
{
	if( /^Key[A-Z]$/.test( e.code ) )
	{
		return e.code.slice( 3 );
	}

	if( /^Digit\d$/.test( e.code ) )
	{
		return e.code.slice( 5 );
	}

	if( /^Numpad\d$/.test( e.code ) )
	{
		return `Num ${e.code.slice( 6 )}`;
	}

	if( e.key === ' ' )
	{
		return 'Space';
	}

	// Dead keys (^ and ´ on a German keyboard, ' and ` on US International) don't type anything by themselves,
	// so the browser calls them "Dead". Name them after the key at that spot on a US keyboard instead.
	if( ( e.key === 'Dead' || e.key === 'Unidentified' ) && Object.hasOwn( PUNCTUATION_KEYS, e.code ) )
	{
		return PUNCTUATION_KEYS[ e.code ];
	}

	return e.key.length === 1 ? e.key.toUpperCase() : e.key;
};

/** What the punctuation keys type on a US keyboard, by their position */
var PUNCTUATION_KEYS = {
	Backquote: '`',
	Minus: '-',
	Equal: '=',
	BracketLeft: '[',
	BracketRight: ']',
	Backslash: '\\',
	IntlBackslash: '\\',
	Semicolon: ';',
	Quote: '\'',
	Comma: ',',
	Period: '.',
	Slash: '/',
};

/**
 * @param {KeyboardEvent} e
 * @returns {Shortcut|null} null when only modifiers are held
 */
var ShortcutFromEvent = ( e ) =>
{
	if( MODIFIER_KEYS.has( e.key ) )
	{
		return null;
	}

	return {
		code: e.code,
		label: KeyLabel( e ),
		ctrl: e.ctrlKey,
		alt: e.altKey,
		shift: e.shiftKey,
		meta: e.metaKey,
	};
};

/**
 * The modifier keys' names, the way the given OS calls them (this computer's by default)
 * @param {Partial<Shortcut>} s @param {Platform} [platform]
 */
var ModifierNames = ( s, platform = PLATFORM ) =>
{
	const parts = [];

	if( s.ctrl )
	{
		parts.push( 'Ctrl' );
	}

	if( s.alt )
	{
		parts.push( platform.mac ? 'Option' : 'Alt' );
	}

	if( s.shift )
	{
		parts.push( 'Shift' );
	}

	if( s.meta )
	{
		parts.push( platform.mac ? 'Cmd' : 'Win' );
	}

	return parts;
};

/** @param {Shortcut|null} s @param {Platform} [platform] */
var FormatShortcut = ( s, platform = PLATFORM ) => s ? [ ...ModifierNames( s, platform ), s.label ].join( ' + ' ) : '';

/** @param {Shortcut|null} a @param {Shortcut|null} b */
var SameShortcut = ( a, b ) => !!a && !!b &&
	a.code === b.code &&
	a.ctrl === b.ctrl &&
	a.alt === b.alt &&
	a.shift === b.shift &&
	a.meta === b.meta;

/**
 * Common browser shortcuts, written as "Mod+Shift+KeyT", where Mod is Ctrl (Cmd on a Mac).
 * Reserved ones are kept by the browser and never reach extensions. The others do reach the page,
 * so this extension's shortcut would replace what the browser does while it's active.
 * An entry with `when` only exists where it says true for the platform; elsewhere its keys are free to use.
 * Quitting differs the most: Cmd + Q on a Mac, Ctrl + Q in Firefox on Linux, Ctrl + Shift + Q in Firefox on Windows.
 * Chrome on Windows and Linux has no quit key at all (it's Alt + F, then X).
 * @type {{keys: string, does: string, reserved?: boolean, when?: ( p: Platform ) => boolean}[]}
 */
var BROWSER_SHORTCUTS = [
	{ keys: 'Mod+KeyT', does: 'open a new tab', reserved: true },
	{ keys: 'Mod+KeyN', does: 'open a new window', reserved: true },
	{ keys: 'Mod+KeyW', does: 'close the tab', reserved: true },
	{ keys: 'Mod+Shift+KeyT', does: 'reopen a closed tab', reserved: true },
	// Chrome opens an incognito window, Firefox brings back the last window you closed
	{ keys: 'Mod+Shift+KeyN', does: 'open a private window', reserved: true, when: ( p ) => !p.firefox },
	{ keys: 'Mod+Shift+KeyN', does: 'reopen a closed window', reserved: true, when: ( p ) => p.firefox },
	{ keys: 'Mod+Shift+KeyP', does: 'open a private window', reserved: true, when: ( p ) => p.firefox },
	{ keys: 'Mod+Shift+KeyW', does: 'close the window', reserved: true },
	{ keys: 'Mod+KeyQ', does: 'quit the browser', reserved: true, when: ( p ) => p.mac || ( p.firefox && p.linux ) },
	{ keys: 'Mod+Shift+KeyQ', does: 'quit the browser', reserved: true, when: ( p ) => p.firefox && p.windows },
	// macOS takes these for every app before the page sees them
	{ keys: 'Mod+KeyH', does: 'hide the browser', reserved: true, when: ( p ) => p.mac },
	{ keys: 'Mod+KeyM', does: 'minimize the window', reserved: true, when: ( p ) => p.mac },
	{ keys: 'Ctrl+Tab', does: 'switch to the next tab', reserved: true },
	{ keys: 'Ctrl+Shift+Tab', does: 'switch to the previous tab', reserved: true },
	{ keys: 'Mod+KeyF', does: 'find in the page' },
	{ keys: 'Mod+KeyG', does: 'find the next match' },
	{ keys: 'Mod+Shift+KeyG', does: 'find the previous match' },
	{ keys: 'Mod+KeyP', does: 'print' },
	{ keys: 'Mod+KeyS', does: 'save the page' },
	{ keys: 'Mod+KeyD', does: 'bookmark the page' },
	{ keys: 'Mod+Shift+KeyD', does: 'bookmark all open tabs' },
	{ keys: 'Mod+KeyR', does: 'reload the page' },
	{ keys: 'Mod+Shift+KeyR', does: 'reload the page' },
	{ keys: 'Mod+KeyL', does: 'go to the address bar' },
	{ keys: 'Mod+KeyA', does: 'select all' },
	{ keys: 'Mod+KeyC', does: 'copy' },
	{ keys: 'Mod+KeyV', does: 'paste' },
	{ keys: 'Mod+KeyX', does: 'cut' },
	{ keys: 'Mod+KeyZ', does: 'undo' },
	{ keys: 'Mod+Shift+KeyZ', does: 'redo' },
	{ keys: 'Mod+KeyO', does: 'open a file' },
	{ keys: 'Mod+Shift+KeyC', does: 'inspect the page' },
	{ keys: 'Mod+Shift+KeyB', does: 'show or hide the bookmarks bar' },
	{ keys: 'Mod+Shift+KeyM', does: 'switch to another profile', when: ( p ) => !p.firefox },
	{ keys: 'Mod+Shift+KeyM', does: 'open Responsive Design Mode', when: ( p ) => p.firefox },
	{ keys: 'Mod+Shift+Delete', does: 'clear browsing data' },
	{ keys: 'Mod+Equal', does: 'zoom in' },
	{ keys: 'Mod+Minus', does: 'zoom out' },
	{ keys: 'Mod+Digit0', does: 'reset the zoom' },
	...[ 1, 2, 3, 4, 5, 6, 7, 8, 9 ].map( ( n ) => ( { keys: `Mod+Digit${n}`, does: 'switch to a tab by number' } ) ),

	// Windows and Linux
	{ keys: 'Mod+KeyK', does: 'search the web', when: ( p ) => !p.mac },
	{ keys: 'Mod+KeyE', does: 'search the web', when: ( p ) => !p.mac },
	{ keys: 'Mod+KeyH', does: 'open your history', when: ( p ) => !p.mac },
	{ keys: 'Mod+KeyJ', does: 'open your downloads', when: ( p ) => !p.mac },
	{ keys: 'Mod+KeyU', does: 'view the page source', when: ( p ) => !p.mac },
	{ keys: 'Mod+KeyY', does: 'redo', when: ( p ) => !p.mac },
	{ keys: 'Mod+Shift+KeyI', does: 'open the developer tools', when: ( p ) => !p.mac },
	{ keys: 'Mod+Shift+KeyJ', does: 'open the console', when: ( p ) => !p.mac },
	{ keys: 'Mod+Shift+KeyO', does: 'open your bookmarks', when: ( p ) => !p.mac },
	{ keys: 'Alt+ArrowLeft', does: 'go back', when: ( p ) => !p.mac },
	{ keys: 'Alt+ArrowRight', does: 'go forward', when: ( p ) => !p.mac },
	{ keys: 'Alt+Home', does: 'open your home page', when: ( p ) => !p.mac },
	{ keys: 'Alt+KeyD', does: 'go to the address bar', when: ( p ) => !p.mac },
	{ keys: 'Alt+KeyF', does: 'open the browser menu', when: ( p ) => !p.mac },

	// A Mac has its own keys for many of the same things (Chrome's Mac list; Cmd + Option is Mod+Alt here)
	{ keys: 'Mod+KeyE', does: 'search for the selected text', when: ( p ) => p.mac },
	{ keys: 'Mod+KeyY', does: 'open your history', when: ( p ) => p.mac },
	{ keys: 'Mod+Shift+KeyJ', does: 'open your downloads', when: ( p ) => p.mac },
	{ keys: 'Mod+Shift+KeyI', does: 'email a link to the page', when: ( p ) => p.mac },
	{ keys: 'Mod+Shift+KeyH', does: 'open your home page', when: ( p ) => p.mac },
	{ keys: 'Mod+Comma', does: 'open the settings', when: ( p ) => p.mac },
	{ keys: 'Mod+Alt+KeyI', does: 'open the developer tools', when: ( p ) => p.mac },
	{ keys: 'Mod+Alt+KeyJ', does: 'open the console', when: ( p ) => p.mac },
	{ keys: 'Mod+Alt+KeyU', does: 'view the page source', when: ( p ) => p.mac },
	{ keys: 'Mod+Alt+KeyB', does: 'open your bookmarks', when: ( p ) => p.mac },
	{ keys: 'Mod+Alt+KeyF', does: 'search the web', when: ( p ) => p.mac },
	{ keys: 'Mod+Alt+KeyP', does: 'open the page setup', when: ( p ) => p.mac },
	{ keys: 'Mod+Alt+ArrowLeft', does: 'switch to the previous tab', when: ( p ) => p.mac },
	{ keys: 'Mod+Alt+ArrowRight', does: 'switch to the next tab', when: ( p ) => p.mac },
	{ keys: 'Mod+BracketLeft', does: 'go back', when: ( p ) => p.mac },
	{ keys: 'Mod+BracketRight', does: 'go forward', when: ( p ) => p.mac },
	{ keys: 'Mod+ArrowLeft', does: 'go back', when: ( p ) => p.mac },
	{ keys: 'Mod+ArrowRight', does: 'go forward', when: ( p ) => p.mac },

	// Chrome's Mac list only has F7, the others are Windows and Linux keys
	{ keys: 'F1', does: 'open help', when: ( p ) => !p.mac },
	{ keys: 'F3', does: 'find the next match', when: ( p ) => !p.mac },
	{ keys: 'F5', does: 'reload the page', when: ( p ) => !p.mac },
	{ keys: 'F6', does: 'go to the address bar', when: ( p ) => !p.mac },
	{ keys: 'F7', does: 'turn on caret browsing' },
	{ keys: 'F10', does: 'open the browser menu', when: ( p ) => !p.mac },
	{ keys: 'F11', does: 'go full screen', when: ( p ) => !p.mac },
	{ keys: 'F12', does: 'open the developer tools', when: ( p ) => !p.mac },
	{ keys: 'Space', does: 'scroll down' },
	{ keys: 'Shift+Space', does: 'scroll up' },
	{ keys: 'PageUp', does: 'scroll up' },
	{ keys: 'PageDown', does: 'scroll down' },
	{ keys: 'Home', does: 'scroll to the top' },
	{ keys: 'End', does: 'scroll to the bottom' },
	{ keys: 'ArrowUp', does: 'scroll' },
	{ keys: 'ArrowDown', does: 'scroll' },
	{ keys: 'ArrowLeft', does: 'scroll' },
	{ keys: 'ArrowRight', does: 'scroll' },
	{ keys: 'Enter', does: 'open links and press buttons' },
	{ keys: 'Slash', does: 'quick find', when: ( p ) => p.firefox },
	{ keys: 'Quote', does: 'quick find in links', when: ( p ) => p.firefox },
];

/**
 * The browser shortcut this would clash with, if any
 * @param {Shortcut|null} s
 * @param {Platform} [platform]
 * @returns {{keys: string, does: string, reserved?: boolean}|null}
 */
var BrowserShortcutFor = ( s, platform = PLATFORM ) =>
{
	if( !s )
	{
		return null;
	}

	const found = BROWSER_SHORTCUTS.find( ( { keys, when } ) =>
	{
		if( when && !when( platform ) )
		{
			return false;
		}

		const parts = keys.split( '+' );
		const code = parts.pop();
		const mod = parts.includes( 'Mod' );
		const ctrl = parts.includes( 'Ctrl' ) || ( mod && !platform.mac );
		const meta = mod && platform.mac;

		return s.code === code &&
			s.ctrl === ctrl &&
			s.meta === meta &&
			s.shift === parts.includes( 'Shift' ) &&
			s.alt === parts.includes( 'Alt' );
	} );

	if( !found )
	{
		return null;
	}

	const { keys, does, reserved } = found;
	return reserved ? { keys, does, reserved } : { keys, does };
};

/**
 * The shortcut rulebook's rules for one key: is this shortcut ok for this action on this computer?
 * Callers use JudgeSettings, JudgeNewKey and ActionForKey below, which know who wins a shared key.
 * This one is shared too, so the tests can check the per-key rules on every OS and browser.
 *
 * `others` are the shortcuts that win over this one if they're the same key.
 *
 * @param {Shortcut|null} shortcut
 * @param {{action: string, others?: {name: string, shortcut: Shortcut|null}[], platform?: Platform}} context
 *        action is the name shown in messages, such as "Wishlist"
 * @returns {{verdict: 'ok'|'refused'|'warned', reason: string, message: string}}
 */
var JudgeShortcut = ( shortcut, { action, others = [], platform = PLATFORM } ) =>
{
	const Refused = ( reason, message ) => ( { verdict: 'refused', reason, message } );
	const Warned = ( reason, message ) => ( { verdict: 'warned', reason, message } );

	if( !shortcut )
	{
		return { verdict: 'ok', reason: '', message: '' };
	}

	const name = FormatShortcut( shortcut, platform );

	// Shift + Tab moves back the other way, so it's just as needed as Tab itself
	if( shortcut.code === 'Tab' && !shortcut.ctrl && !shortcut.alt && !shortcut.meta )
	{
		return Refused( 'tab', `${shortcut.shift ? 'Shift + Tab is' : 'Tab is'} needed to move around pages, pick another key.` );
	}

	// Some keys (on-screen keyboards, a few media keys) have no key code. Saved like that, the shortcut
	// would be thrown away as broken next time the settings load, and quietly turn back into the default.
	if( !shortcut.code )
	{
		return Refused( 'no-code', 'This key can\'t be used for a shortcut, pick another one.' );
	}

	const browserShortcut = BrowserShortcutFor( shortcut, platform );

	if( browserShortcut?.reserved )
	{
		return Refused( 'reserved', `${name} is the browser's shortcut to ${browserShortcut.does}, and browsers don't let extensions use it. Pick another key.` );
	}

	const taken = others.find( ( other ) => SameShortcut( other.shortcut, shortcut ) );

	if( taken )
	{
		return Refused( 'duplicate', `${name} is already used by ${taken.name}. Pick another key.` );
	}

	// Windows keeps nearly all Windows key shortcuts for itself, and on Linux many go to the desktop.
	// Usually this is a Cmd shortcut that synced over from a Mac.
	if( shortcut.meta && !platform.mac )
	{
		return Warned( 'other-os', `${name} uses the Windows key (Cmd on a Mac), which usually doesn't reach the browser here. If it came from a Mac, pick a new key.` );
	}

	if( browserShortcut )
	{
		return Warned( 'browser-clash', `${name} is also the browser's shortcut to ${browserShortcut.does}. On SteamDB popups and the Steam store, it will do ${action} instead.` );
	}

	return { verdict: 'ok', reason: '', message: '' };
};

// A shared key: two actions with the same shortcut. Everything about who wins one is decided below.
// When a key is pressed, ActionForKey (through KeyGate) takes the first action in SHORTCUT_ACTIONS that matches, so in stored settings
// the earlier action wins and the later one gets the note. A newly pressed key can't take one any other action has.

/** Who wins against `id`: their names and shortcuts, for JudgeShortcut */
var OthersFor = ( id, shortcuts, onlyEarlier ) =>
{
	const index = SHORTCUT_ACTIONS.findIndex( ( action ) => action.id === id );

	return SHORTCUT_ACTIONS
		.filter( ( action, i ) => action.id !== id && ( !onlyEarlier || i < index ) )
		.map( ( action ) => ( { name: action.name, shortcut: shortcuts[ action.id ] } ) );
};

/**
 * Verdicts for every action in stored settings, as the settings page shows them on its rows.
 * They may have come in through sync or from an older version, so they get the same checks as a new key.
 * @param {Record<string, Shortcut|null>} shortcuts @param {Platform} [platform]
 * @returns {Record<string, {verdict: 'ok'|'refused'|'warned', reason: string, message: string}>}
 */
var JudgeSettings = ( shortcuts, platform = PLATFORM ) => Object.fromEntries( SHORTCUT_ACTIONS.map( ( { id, name } ) =>
	[ id, JudgeShortcut( shortcuts[ id ], { action: name, others: OthersFor( id, shortcuts, true ), platform } ) ] ) );

/**
 * The verdict for a key just pressed for one action, before it's saved
 * @param {string} id @param {Shortcut} shortcut @param {Record<string, Shortcut|null>} shortcuts @param {Platform} [platform]
 */
var JudgeNewKey = ( id, shortcut, shortcuts, platform = PLATFORM ) =>
{
	const { name } = SHORTCUT_ACTIONS.find( ( action ) => action.id === id );
	return JudgeShortcut( shortcut, { action: name, others: OthersFor( id, shortcuts, false ), platform } );
};

/**
 * Which action a key press means, or undefined. The first one in the list wins a shared key.
 * Only active shortcuts count: one the rulebook refuses on this computer (say a Shift + Tab saved before 1.5.4)
 * does nothing, so the key reaches the page as usual. It stays stored, and the settings page shows why.
 * Warned ones stay active: a warning means it saves, but may not reach you.
 * Pass the verdicts when you have them; content.js works them out once per settings change.
 * @param {KeyboardEvent} e @param {Record<string, Shortcut|null>} shortcuts
 * @param {Record<string, {verdict: string}>} [verdicts] from JudgeSettings( shortcuts )
 */
var ActionForKey = ( e, shortcuts, verdicts = JudgeSettings( shortcuts ) ) =>
	SHORTCUT_ACTIONS.find( ( { id } ) => verdicts[ id ].verdict !== 'refused' && EventMatches( e, shortcuts[ id ] ) )?.id;

// Input types you type into. Focus on any other input, like a checkbox, a button or a slider, doesn't block shortcuts.
var TYPING_INPUTS = new Set( [ 'text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week' ] );

/**
 * Whether what has focus takes typing: text boxes, editable areas, and selects (typing a letter picks an option)
 * @param {{tag: string, type?: string, editable?: boolean}} focus tag is the element's lower-case name
 */
var IsTyping = ( focus ) => !!focus.editable ||
	focus.tag === 'textarea' ||
	focus.tag === 'select' ||
	( focus.tag === 'input' && TYPING_INPUTS.has( ( focus.type || 'text' ).toLowerCase() ) );

/**
 * The key gate: should this key press count, and as which action? The cheap checks come first, so typing in a
 * search box costs almost nothing. Returns { action } or { skip: reason }, the reason being one short word:
 * repeat, composing, typing or no-shortcut. For composing and typing it also gives the action when the key was
 * one of your shortcuts, so the press can be recorded. (key-press.js decides the rest, such as steam-off.)
 * @param {{code: string, ctrlKey: boolean, altKey: boolean, shiftKey: boolean, metaKey: boolean, repeat?: boolean, isComposing?: boolean}} key
 *        a KeyboardEvent works
 * @param {{focus: {tag: string, type?: string, editable?: boolean}, shortcuts: Record<string, Shortcut|null>, verdicts: Record<string, {verdict: string}>}} context
 * @returns {{action: string} | {skip: string, action?: string}}
 */
var KeyGate = ( key, { focus, shortcuts, verdicts } ) =>
{
	if( key.repeat )
	{
		return { skip: 'repeat' };
	}

	const Shortcut = () => ActionForKey( /** @type {KeyboardEvent} */ ( key ), shortcuts, verdicts );
	const Skip = ( skip ) =>
	{
		const action = Shortcut();
		return action ? { skip, action } : { skip };
	};

	// Typing an accent or using an input method for another language
	if( key.isComposing )
	{
		return Skip( 'composing' );
	}

	if( IsTyping( focus ) )
	{
		return Skip( 'typing' );
	}

	const action = Shortcut();
	return action ? { action } : { skip: 'no-shortcut' };
};

/** @param {KeyboardEvent} e @param {Shortcut|null} s */
var EventMatches = ( e, s ) => !!s &&
	e.code === s.code &&
	e.ctrlKey === s.ctrl &&
	e.altKey === s.alt &&
	e.shiftKey === s.shift &&
	e.metaKey === s.meta;
