// @ts-check
'use strict';

// background.js run in Node with the pretend extension API, and the browser's install and update events sent to it

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { BUILT, NodePage } = require( './sandbox' );
const { InstallFakeExtensionApi } = require( '../fake-extension-api' );

/**
 * The real background script, with the built manifest's content scripts and the pretend storage and tabs.
 * openTabs is what tabs.query finds.
 * @param {{storage?: {sync?: object, local?: object, firefox?: boolean}, openTabs?: {id: number, url: string}[]}} [options]
 */
const OpenBackground = ( { storage = {}, openTabs = [] } = {} ) =>
{
	const { content_scripts: contentScripts } = JSON.parse( fs.readFileSync( path.join( BUILT, 'manifest.json' ), 'utf8' ) );
	const page = NodePage( [ 'shared.js', 'background.js' ], { before: [ [ InstallFakeExtensionApi, { ...storage, contentScripts } ] ] } );
	page.sandbox.__openTabs = openTabs;
	return page;
};

/**
 * Tells background.js the extension was just installed or updated, the way the browser does, and waits until it's
 * done with it. An update is from 1.11.19 unless it says which version it was before.
 * @param {{evaluate: Function}} page @param {'install'|'update'} reason @param {string} [previousVersion]
 */
const Install = ( page, reason, previousVersion = '1.11.19' ) => page.evaluate( ( { reason, previousVersion } ) => Promise.all( window.__installedListeners.map( ( listener ) =>
	listener( reason === 'update' ? { reason, previousVersion } : { reason } ) ) ), { reason, previousVersion } );

module.exports = { OpenBackground, Install };
