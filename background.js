'use strict';

// Needs: IsSteamStoreLink, ExtApi and LOG_PREFIX from shared.js
//
// Firefox loads shared.js first through the manifest's background scripts; Chrome's service worker only runs this
// file, so it loads shared.js itself.
if( typeof importScripts === 'function' )
{
	importScripts( 'shared.js' );
}

/**
 * Adds the extension's scripts to steamdb.info and Steam store tabs that were already open, so the first Q works in
 * the tab you installed from. Chrome only adds content scripts to pages loaded after installing; Firefox adds them to
 * open tabs by itself, so it's left alone there (it has getBrowserInfo, Chrome doesn't). The files are the manifest's
 * own list, so they can't drift. A tab that can't take them (discarded, or an error page) is skipped, with a note in
 * this script's console. Finding the tabs and adding scripts to them needs host permissions for the two sites:
 * Chrome doesn't count the content scripts' sites for that (1.11.0 found no tabs). tests/extension.spec.js checks it.
 */
const AddToOpenTabs = async() =>
{
	if( !ExtApi.scripting || typeof ExtApi.runtime.getBrowserInfo === 'function' )
	{
		return;
	}

	const adding = [];

	for( const { matches, js, world = 'ISOLATED' } of ExtApi.runtime.getManifest().content_scripts )
	{
		const tabs = await ExtApi.tabs.query( { url: matches } ).catch( ( error ) =>
		{
			console.debug( LOG_PREFIX, `Couldn't look for open tabs on ${matches.join( ', ' )}`, error );
			return [];
		} );

		for( const tab of tabs )
		{
			adding.push( ExtApi.scripting.executeScript( { target: { tabId: tab.id }, files: js, world } )
				.catch( ( error ) => console.debug( LOG_PREFIX, `Couldn't add ${js.join( ', ' )} to ${tab.url}`, error ) ) );
		}
	}

	// Done once every tab has its scripts, or has been skipped (tests/extension.spec.js waits for this)
	await Promise.all( adding );
};

// On a fresh install: the scripts go into tabs that were already open, and the settings page opens with a short
// welcome. Only on install, never on updates: after an update the old copy keeps running in open tabs, and adding the
// new one next to it would make one key press count twice.
ExtApi.runtime.onInstalled.addListener( ( { reason } ) =>
{
	if( reason === 'install' )
	{
		AddToOpenTabs();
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

	// Right next to the tab it came from. If the browser won't put it there (the tab just closed, or it's in a pop-up
	// window), anywhere in that same window, not in whichever window the browser thinks is current.
	ExtApi.tabs.create( { ...base, index: sender.tab.index + 1, openerTabId: sender.tab.id } )
		.catch( () => ExtApi.tabs.create( { ...base, windowId: sender.tab.windowId } ) )
		.then( () => sendResponse( { success: true } ), () => sendResponse( { success: false } ) );

	return true;
} );
