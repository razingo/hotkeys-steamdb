// @ts-check
'use strict';

// The pretend extension API the page tests run the extension's scripts against. It's one self-contained function,
// because Playwright sends it into the page (addInitScript) and the Node tests run it in their sandbox (LoadScripts's
// `before`), so it can't use anything from this file or from Node.

/**
 * Runs in the test page before any of its scripts: a small stand-in for the browser's extension API
 * (storage.sync, storage.local, storage.onChanged, runtime messages and tabs.create).
 * Messages the content script sends go to the real background.js, loaded into the same page by OpenWithContentScript,
 * and are also kept in window.__sentMessages. Tabs it opens end up in window.__createdTabs, as it asked for them
 * (the tab the message came from is id 7 at position 3). window.__writes counts storage writes.
 * With contextInvalidated, the extension is gone, like it is for the old copy in a tab that was open while the
 * extension updated: runtime has no id, and sendMessage throws. With sendThrows, only sendMessage throws. With
 * incognito, the scripts run in a private window.
 * With replyLost, background.js gets the message but its answer never arrives. With firefox, runtime has
 * getBrowserInfo like Firefox's does. window.__refuseTabs makes tabs.create refuse, see there. tabs.query answers
 * with window.__openTabs, and scripting.executeScript calls are kept in window.__injected. contentScripts is the
 * manifest's list, which getManifest hands over (OpenWithContentScript passes the real one).
 * Tests can also make storage misbehave while the page runs:
 * - window.__failReads = true makes every read fail ('sync' or 'local' only that area's), window.__failWrites the same for
 *   writes and removals
 * - window.__failKeys = [ key, ... ] makes every read that asks for one of those keys fail, in either area
 * - window.__readDelays = [ ms, ... ] holds back the next reads' answers (read now, answered later), one per read in order
 * window.__settingsReads counts reads of the settings whose answer has been handed over and acted on, so tests can
 * wait for the scripts to have their settings instead of waiting a fixed time.
 * @param {{sync?: object, local?: object, contextInvalidated?: boolean, sendThrows?: boolean, incognito?: boolean, replyLost?: boolean, firefox?: boolean, contentScripts?: object[]}} storage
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
			const stored = data[ name ];
			const list = keys === null || keys === undefined ? Object.keys( stored ) : typeof keys === 'string' ? [ keys ] : Array.isArray( keys ) ? keys : Object.keys( keys );

			if( window.__failReads === true || window.__failReads === name || list.some( ( key ) => window.__failKeys?.includes( key ) ) )
			{
				throw new Error( 'Storage read failed' );
			}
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
			if( window.__failWrites === true || window.__failWrites === name )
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
			if( window.__failWrites === true || window.__failWrites === name )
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
		extension: { inIncognitoContext: !!storage.incognito },
		runtime: {
			...( !storage.contextInvalidated && { id: 'fakeextensionid' } ),
			sendMessage: ( message ) =>
			{
				if( storage.contextInvalidated || storage.sendThrows )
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

module.exports = { InstallFakeExtensionApi };
