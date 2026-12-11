// @ts-check
'use strict';

// Opening the extension's pages in a test browser: Steam and SteamDB pages with the content scripts, and the settings
// page. Both get the fake extension API (tests/fake-extension-api.js) and a pretend clock.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { BUILT } = require( './sandbox' );
const { InstallFakeExtensionApi } = require( '../fake-extension-api' );

// The built manifest, read the first time a page is opened (the build isn't there yet when this file is loaded)
let builtManifest;
const BuiltManifest = () => builtManifest ??= JSON.parse( fs.readFileSync( path.join( BUILT, 'manifest.json' ), 'utf8' ) );

/** The content scripts the manifest runs on this address, in order, leaving out those it excludes here */
const ContentScriptsFor = ( url ) =>
{
	const Matches = ( pattern ) => new RegExp( `^${pattern.replace( /[.?+^$()[\]{}|\\]/g, '\\$&' ).replaceAll( '*', '.*' )}$` ).test( url );

	return BuiltManifest().content_scripts
		.filter( ( entry ) => entry.matches.some( Matches ) && !( entry.exclude_matches ?? [] ).some( Matches ) )
		.flatMap( ( entry ) => entry.js );
};

/** Waits until the settings have been read and handed over more than `before` times */
const SettingsDelivered = ( page, before ) => page.waitForFunction( ( before ) => window.__settingsReads > before, before, { polling: 10 } );

/**
 * Opens a fake page at a real-looking address and runs the manifest's content scripts on it, as the extension would.
 * They all run in the page's own context here; tests/extension.spec.js covers the real separation.
 * @param {import('@playwright/test').Page} page
 * @param {{url: string, html: string, storage?: {sync?: object, local?: object, contextInvalidated?: boolean, replyLost?: boolean, firefox?: boolean}}} options
 */
const OpenWithContentScript = async( page, { url, html, storage = {} } ) =>
{
	// A pretend clock that runs normally, so tests can skip ahead past the cooldown with page.clock.runFor
	// instead of waiting for it. The content scripts' cooldown reads the page's clock, so this covers it.
	await page.clock.install();
	await page.addInitScript( InstallFakeExtensionApi, { ...storage, contentScripts: BuiltManifest().content_scripts } );
	await page.route( url, ( route ) => route.fulfill( { contentType: 'text/html', body: html } ) );
	await page.goto( url );

	for( const script of ContentScriptsFor( url ) )
	{
		await page.addScriptTag( { path: path.join( BUILT, script ) } );
	}

	// The real background script, which opens store tabs. shared.js is already on the page from the content scripts.
	await page.addScriptTag( { path: path.join( BUILT, 'background.js' ) } );

	// The content script loads its settings asynchronously before it starts listening for keys
	await SettingsDelivered( page, 0 );
};

/**
 * Opens the settings page with the fake extension API. The extension's files are served from https://extension.test/.
 * @param {import('@playwright/test').Page} page
 * @param {{sync?: object, local?: object}} [storage]
 * @param {string} [search] added to the address, such as '?welcome'
 */
const OpenOptionsPage = async( page, storage = {}, search = '' ) =>
{
	// The same pretend clock as the content script pages, so tests can skip ahead past Reset's or a message's timeout
	await page.clock.install();
	await page.addInitScript( InstallFakeExtensionApi, storage );
	await page.route( 'https://extension.test/**', ( route ) =>
	{
		const file = path.join( BUILT, new URL( route.request().url() ).pathname );
		const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

		if( !file.startsWith( BUILT ) || !fs.existsSync( file ) )
		{
			return route.fulfill( { status: 404 } );
		}

		return route.fulfill( { contentType: types[ path.extname( file ) ], body: fs.readFileSync( file ) } );
	} );
	await page.goto( `https://extension.test/options.html${search}` );
	await page.locator( '#shortcuts .row' ).first().waitFor();
};

module.exports = { OpenWithContentScript, OpenOptionsPage, SettingsDelivered };
