'use strict';

// IsSteamStoreLink and ExtApi come from shared.js. Firefox loads it first through the manifest's background scripts;
// Chrome's service worker only runs this file, so it loads shared.js itself.
if( typeof importScripts === 'function' )
{
	importScripts( 'shared.js' );
}

// Opens the store page in a new tab, by default without switching to it.
// content.js sends { type: 'open-store', url, background } from OpenStore(). It has already checked the link,
// this checks again so nothing else can make the extension open other sites.
// Answers { success: false } when it won't or can't: content.js then flashes amber and opens nothing.
ExtApi.runtime.onMessage.addListener( ( message, sender, sendResponse ) =>
{
	if( !message || message.type !== 'open-store' || !sender.tab )
	{
		return false;
	}

	if( typeof message.url !== 'string' || !IsSteamStoreLink( message.url ) )
	{
		sendResponse( { success: false } );
		return false;
	}

	const base = { url: new URL( message.url ).href, active: message.background === false };

	// Right next to the tab it came from; if that doesn't work (the tab just closed, say), wherever the browser likes
	ExtApi.tabs.create( { ...base, index: sender.tab.index + 1, openerTabId: sender.tab.id } )
		.catch( () => ExtApi.tabs.create( base ) )
		.then( () => sendResponse( { success: true } ), () => sendResponse( { success: false } ) );

	return true;
} );
