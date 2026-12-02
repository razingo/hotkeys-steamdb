// @ts-check
'use strict';

// Pieces the settings page specs share (options-shortcuts, options-settings, options-about)

const StoredSync = ( page ) => page.evaluate( () => window.__storage.sync.settings );
const StoredLocal = ( page ) => page.evaluate( () => window.__storage.local );

const Row = ( page, name ) => page.locator( '.row' )
	.filter( { has: page.locator( '.row-name', { hasText: new RegExp( `^${name}$` ) } ) } );

// The key button's accessible name changes while recording, so find it through its row
const KeyButton = ( page, name ) => Row( page, name ).locator( '.key' );

module.exports = { StoredSync, StoredLocal, Row, KeyButton };
