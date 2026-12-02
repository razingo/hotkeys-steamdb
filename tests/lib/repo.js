// @ts-check
'use strict';

// The repository's own files as the package checks read them: the manifest, files as text, and what the scripts share

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { ROOT, LoadScripts } = require( './sandbox' );

const manifest = JSON.parse( fs.readFileSync( path.join( ROOT, 'manifest.json' ), 'utf8' ) );
const Read = ( file ) => fs.readFileSync( path.join( ROOT, file ), 'utf8' );

/** Runs these scripts together in Node and gives back what they share, so the checks use the real lists */
const Shared = ( ...files ) => LoadScripts( files, { dir: ROOT } );

// What the ZIP should hold, written out by hand on purpose: build.ps1 works the list out from manifest.json and
// options.html, and this checks it got exactly this. A new file means adding it here too, which is the point.
const SHIPPED = [
	'LICENSE',
	'background.js',
	'content.js',
	'diagnostics.js',
	'hover-target.js',
	'icons/icon-128.png',
	'icons/icon-16.png',
	'icons/icon-32.png',
	'icons/icon-48.png',
	'key-press.js',
	'key-recorder.js',
	'manifest.json',
	'options.css',
	'options.html',
	'options.js',
	'page-bridge.js',
	'rulebook.js',
	'settings-page.js',
	'shared.js',
	'steam-page-click.js',
	'store.js',
	'tabs.js',
];

module.exports = { manifest, Read, Shared, SHIPPED };
