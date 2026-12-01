// @ts-check
'use strict';

// Takes the README's picture of the settings popup (docs/settings-popup.png). It isn't part of the normal
// test run: playwright.config.js leaves this file out unless it's started with `npm run readme-image`.

const path = require( 'path' );
const { test } = require( '@playwright/test' );
const { OpenOptionsPage } = require( './helpers' );

// The popup's real size, at double resolution so it stays sharp on high-DPI screens
test.use( { viewport: { width: 400, height: 600 }, deviceScaleFactor: 2 } );

test( 'the settings popup, as it first opens', async( { page, browserName } ) =>
{
	test.skip( browserName !== 'chromium', 'One picture is enough' );

	await OpenOptionsPage( page );
	await page.addStyleTag( { content: '*, *::before, *::after { transition: none !important; animation: none !important; }' } );
	await page.screenshot( { path: path.join( __dirname, '..', 'docs', 'settings-popup.png' ) } );
} );
