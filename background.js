'use strict';

// Needs: IsSteamStoreLink and ExtApi from shared.js
//
// Firefox loads shared.js first through the manifest's background scripts; Chrome's service worker only runs this
// file, so it loads shared.js itself.
if( typeof importScripts === 'function' )
{
	importScripts( 'shared.js' );
}

// On a fresh install, opens the settings page with a short welcome. The browser doesn't add the extension to tabs
// that were already open, so the welcome says to reload them; without it, the first Q on the SteamDB tab you came
// from does nothing. Only on install, never on updates.
ExtApi.runtime.onInstalled.addListener( ( { reason } ) =>
{
	if( reason === 'install' )
	{
		ExtApi.tabs.create( { url: ExtApi.runtime.getURL( 'options.html?welcome' ) } );
	}
} );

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
