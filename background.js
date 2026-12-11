'use strict';

// Needs: IsStoreRequest, IsSteamStoreLink, ExtApi, LOG_PREFIX and WELCOME_QUERY from shared.js
//
// Firefox loads shared.js first through the manifest's background scripts; Chrome's service worker only runs this
// file, so it loads shared.js itself.
if( typeof importScripts === 'function' )
{
	importScripts( 'shared.js' );
}

/**
 * Adds the extension's scripts to steamdb.info and Steam store tabs that were already open, on install and on updates.
 * Chrome only adds content scripts to pages loaded after installing, so the first Q in the tab you installed from did
 * nothing. After an update, the old copy in an open tab is cut off from the extension (Q opens in front, settings
 * changes don't reach it, nothing is kept for the bug report), and the new copy added here takes over from it: see
 * the top of content.js and steam-page-click.js. Firefox adds them to open tabs by itself, so it's left alone there
 * (it has getBrowserInfo, Chrome doesn't). The files are the manifest's own list, so they can't drift. A tab that
 * can't take them (discarded, or an error page) is skipped, with a note in this script's console. Finding the tabs
 * and adding scripts to them needs host permissions for the two sites: Chrome doesn't count the content scripts'
 * sites for that (1.11.0 found no tabs). A script's exclude_matches are skipped here too, as the browser skips them
 * for new pages. tests/background.node.spec.js and tests/extension.spec.js check it.
 */
/** Whether a link fits a manifest match pattern such as https://store.steampowered.com/login/* */
const FitsPattern = ( url, pattern ) => new RegExp( `^${pattern.replace( /[.+?^${}()|[\]\\]/g, '\\$&' ).replace( /\*/g, '.*' )}$` ).test( url );

const AddToOpenTabs = async() =>
{
	if( !ExtApi.scripting || typeof ExtApi.runtime.getBrowserInfo === 'function' )
	{
		return;
	}

	const adding = [];

	for( const { matches, exclude_matches: excluded = [], js, world = 'ISOLATED' } of ExtApi.runtime.getManifest().content_scripts )
	{
		const tabs = await ExtApi.tabs.query( { url: matches } ).catch( ( error ) =>
		{
			console.debug( LOG_PREFIX, `Couldn't look for open tabs on ${matches.join( ', ' )}`, error );
			return [];
		} );

		for( const tab of tabs.filter( ( { url } ) => !excluded.some( ( pattern ) => FitsPattern( url, pattern ) ) ) )
		{
			adding.push( ExtApi.scripting.executeScript( { target: { tabId: tab.id }, files: js, world } )
				.catch( ( error ) => console.debug( LOG_PREFIX, `Couldn't add ${js.join( ', ' )} to ${tab.url}`, error ) ) );
		}
	}

	// Done once every tab has its scripts, or has been skipped (tests/extension.spec.js waits for this)
	await Promise.all( adding );
};

// The first version whose copy in an open tab stands aside for a newer one (content.js, steam-page-click.js). Older
// copies keep handling keys, so adding a new copy next to them would make every press count twice: after an update
// from one of those, open tabs keep the old copy until they're reloaded, as they always did.
const FIRST_TO_STAND_ASIDE = [ 1, 11, 19 ];

/** Whether a version such as "1.11.18" is at least FIRST_TO_STAND_ASIDE */
const StandsAside = ( version ) =>
{
	const parts = String( version ).split( '.' ).map( Number );
	const differs = FIRST_TO_STAND_ASIDE.findIndex( ( part, i ) => ( parts[ i ] || 0 ) !== part );
	return differs === -1 || ( parts[ differs ] || 0 ) > FIRST_TO_STAND_ASIDE[ differs ];
};

// On install and on updates, the scripts go into tabs that were already open. On a fresh install the settings page
// also opens with a short welcome. The install time is noted first, so the welcome page already knows to wait for
// synced settings: until they're seen, changes stay in this browser instead of uploading the defaults over the ones
// from your other computers (store.js).
ExtApi.runtime.onInstalled.addListener( async( { reason, previousVersion } ) =>
{
	if( reason !== 'install' && !( reason === 'update' && StandsAside( previousVersion ) ) )
	{
		return;
	}

	const adding = AddToOpenTabs();

	if( reason === 'install' )
	{
		await ExtApi.storage.local.set( { syncWaitSince: Date.now() } ).catch( ( error ) =>
		{
			console.debug( LOG_PREFIX, 'Couldn\'t note the install time, so the first change goes straight to sync', error );
		} );

		ExtApi.tabs.create( { url: ExtApi.runtime.getURL( `options.html?${WELCOME_QUERY}` ) } );
	}

	await adding;
} );

// Opens the store page in a new tab, by default without switching to it.
// content.js sends a StoreRequest (shared.js) from PageBridge.OpenStore() (page-bridge.js). The link was already checked before it was sent,
// this checks again so nothing else can make the extension open other sites.
ExtApi.runtime.onMessage.addListener( ( message, sender, sendResponse ) =>
{
	if( !IsStoreRequest( message ) || !sender.tab )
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
