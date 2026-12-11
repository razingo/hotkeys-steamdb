// @ts-check
'use strict';

// Needs: SHORTCUT_ACTIONS, SameShortcut and IsStorableShortcut from shared.js
//
// The rulebook for shortcuts: which keys can be used, which the browser keeps for itself, who wins a shared key, how
// a key is named on each OS, and which action a key press is. Used by content.js (through key-press.js),
// key-recorder.js, settings-page.js and diagnostics.js. Loaded after shared.js.
//
// Only the names below are shared. DetectPlatform, BrowserShortcutFor and JudgeShortcut are only used by the tests,
// which run each OS and browser on any machine. The browser shortcut list and the rest stay inside, because in
// Firefox all content scripts share one global space.

/**
 * The OS and browser the shortcut rules are judged for. Normally the one this runs in,
 * but tests pass their own so every OS and browser gets checked on any machine.
 * @typedef {{mac: boolean, windows: boolean, linux: boolean, firefox: boolean}} Platform
 */

var { DetectPlatform, PLATFORM, ModifierNames, FormatShortcut, BROWSER_SHORTCUTS, BrowserShortcutFor, JudgeShortcut, JudgeSettings, JudgeNewKey, ActionForKey } = ( () =>
{
	/** @returns {Platform} */
	const DetectPlatform = ( nav = navigator ) =>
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

	const PLATFORM = DetectPlatform();

	/**
	 * The modifier keys' names, the way the given OS calls them (this computer's by default)
	 * @param {Partial<Shortcut>} s @param {Platform} [platform]
	 */
	const ModifierNames = ( s, platform = PLATFORM ) =>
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
	const FormatShortcut = ( s, platform = PLATFORM ) => s ? [ ...ModifierNames( s, platform ), s.label ].join( ' + ' ) : '';

	/**
	 * Common browser shortcuts, written as "Mod+Shift+KeyT", where Mod is Ctrl (Cmd on a Mac).
	 * Reserved ones are kept by the browser and never reach extensions. The others do reach the page,
	 * so this extension's shortcut would replace what the browser does while it's active.
	 * An entry with `when` only exists where it says true for the platform; elsewhere its keys are free to use.
	 * Quitting differs the most: Cmd + Q on a Mac, Ctrl + Q in Firefox on Linux, Ctrl + Shift + Q in Firefox on Windows.
	 * Chrome on Windows and Linux has no quit key at all (it's Alt + F, then X).
	 * @type {{keys: string, does: string, reserved?: boolean, when?: ( p: Platform ) => boolean}[]}
	 */
	const BROWSER_SHORTCUTS = [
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

	// Each entry's keys taken apart once, when the script loads: the key code and the modifiers it needs
	const TAKEN_APART = BROWSER_SHORTCUTS.map( ( entry ) =>
	{
		const parts = entry.keys.split( '+' );
		const code = parts.pop();
		return { entry, code, mod: parts.includes( 'Mod' ), ctrl: parts.includes( 'Ctrl' ), alt: parts.includes( 'Alt' ), shift: parts.includes( 'Shift' ) };
	} );

	/**
	 * The browser shortcut this would clash with, if any
	 * @param {Shortcut|null} s
	 * @param {Platform} [platform]
	 * @returns {{keys: string, does: string, reserved?: boolean}|null}
	 */
	const BrowserShortcutFor = ( s, platform = PLATFORM ) =>
	{
		if( !s )
		{
			return null;
		}

		const found = TAKEN_APART.find( ( { entry, code, mod, ctrl, alt, shift } ) =>
			( !entry.when || entry.when( platform ) ) &&
			s.code === code &&
			s.ctrl === ( ctrl || ( mod && !platform.mac ) ) &&
			s.meta === ( mod && platform.mac ) &&
			s.shift === shift &&
			s.alt === alt )?.entry;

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
	const JudgeShortcut = ( shortcut, { action, others = [], platform = PLATFORM } ) =>
	{
		/** @param {string} reason @param {string} message @returns {{verdict: 'refused', reason: string, message: string}} */
		const Refused = ( reason, message ) => ( { verdict: 'refused', reason, message } );
		/** @param {string} reason @param {string} message @returns {{verdict: 'warned', reason: string, message: string}} */
		const Warned = ( reason, message ) => ( { verdict: 'warned', reason, message } );

		if( !shortcut )
		{
			return { verdict: 'ok', reason: '', message: '' };
		}

		const name = FormatShortcut( shortcut, platform );

		// Shift + Tab moves back the other way, so it's just as needed as Tab itself
		if( shortcut.code === 'Tab' && !shortcut.ctrl && !shortcut.alt && !shortcut.meta )
		{
			return Refused( 'tab', shortcut.shift ? 'Shift + Tab is needed to move around pages. Pick another key.' : 'Tab is needed to move around pages. Pick another key.' );
		}

		// Some keys (on-screen keyboards, a few media keys) have no key code, or a name too long or odd to keep. Saved
		// like that, the shortcut would be thrown away as broken next time the settings load, and quietly turn back into
		// the default. IsStorableShortcut (shared.js) is that same check.
		if( !IsStorableShortcut( shortcut ) )
		{
			return Refused( 'unusable', 'This key can\'t be used for a shortcut. Pick another key.' );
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
			return Warned( 'browser-clash', `${name} is also the browser's shortcut to ${browserShortcut.does}. On SteamDB popups and the Steam store, it does ${action} instead.` );
		}

		return { verdict: 'ok', reason: '', message: '' };
	};

	// A shared key: two actions with the same shortcut. Everything about who wins one is decided below.
	// When a key is pressed, ActionForKey (through KeyGate) takes the first action in SHORTCUT_ACTIONS that matches, so in stored settings
	// the earlier action wins and the later one gets the note. A newly pressed key can't take one any other action has.

	/** Who wins against `id`: their names and shortcuts, for JudgeShortcut */
	const OthersFor = ( id, shortcuts, onlyEarlier ) =>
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
	const JudgeSettings = ( shortcuts, platform = PLATFORM ) => Object.fromEntries( SHORTCUT_ACTIONS.map( ( { id, name } ) =>
		[ id, JudgeShortcut( shortcuts[ id ], { action: name, others: OthersFor( id, shortcuts, true ), platform } ) ] ) );

	/**
	 * The verdict for a key just pressed for one action, before it's saved
	 * @param {string} id @param {Shortcut} shortcut @param {Record<string, Shortcut|null>} shortcuts @param {Platform} [platform]
	 */
	const JudgeNewKey = ( id, shortcut, shortcuts, platform = PLATFORM ) =>
	{
		const { name } = SHORTCUT_ACTIONS.find( ( action ) => action.id === id );
		return JudgeShortcut( shortcut, { action: name, others: OthersFor( id, shortcuts, false ), platform } );
	};

	/**
	 * Which action a key press means, or undefined. The first one in the list wins a shared key.
	 * Only active shortcuts count: one the rulebook refuses on this computer (say a Shift + Tab saved before 1.5.4)
	 * does nothing, so the key reaches the page as usual. It stays stored, and the settings page shows why.
	 * Warned ones stay active: a warning means it saves, but may not reach you.
	 * Pass the verdicts when you have them; PressSession (key-press.js) works them out once per settings change.
	 * @param {KeyboardEvent} e @param {Record<string, Shortcut|null>} shortcuts
	 * @param {Record<string, {verdict: string}>} [verdicts] from JudgeSettings( shortcuts )
	 */
	const ActionForKey = ( () =>
	{
		/** @param {KeyboardEvent} e @param {Shortcut|null} s */
		const EventMatches = ( e, s ) => !!s &&
			e.code === s.code &&
			e.ctrlKey === s.ctrl &&
			e.altKey === s.alt &&
			e.shiftKey === s.shift &&
			e.metaKey === s.meta;

		return ( e, shortcuts, verdicts = JudgeSettings( shortcuts ) ) =>
			SHORTCUT_ACTIONS.find( ( { id } ) => verdicts[ id ].verdict !== 'refused' && EventMatches( e, shortcuts[ id ] ) )?.id;
	} )();

	return { DetectPlatform, PLATFORM, ModifierNames, FormatShortcut, BROWSER_SHORTCUTS, BrowserShortcutFor, JudgeShortcut, JudgeSettings, JudgeNewKey, ActionForKey };
} )();
