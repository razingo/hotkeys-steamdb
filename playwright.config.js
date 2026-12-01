// @ts-check
const { defineConfig, devices } = require( '@playwright/test' );

// The extension's scripts are loaded into test pages with a fake extension API (see tests/helpers.js),
// so the same tests run in Chromium and Firefox. tests/extension.spec.js also loads the real extension in Chromium.
// Tests of plain scripts, run in Node with LoadScripts or NodePage (tests/helpers.js)
const NODE_TESTS = [ 'bump', 'diagnostics', 'key-log', 'key-press', 'key-recorder', 'package', 'page-bridge', 'rulebook', 'settings-page', 'settings-store' ].map( ( name ) => `**/${name}.spec.js` );

// The browsers get everything else (the project-level list replaces the one above, so the picture's rule is repeated)
const BROWSER_IGNORE = [ ...NODE_TESTS, ...( process.env.npm_lifecycle_event === 'readme-image' ? [] : [ '**/readme-image.spec.js' ] ) ];

module.exports = defineConfig( {
	testDir: 'tests',

	// The README's picture is only taken by `npm run readme-image` (npm names the script it's running)
	testIgnore: process.env.npm_lifecycle_event === 'readme-image' ? [] : [ '**/readme-image.spec.js' ],

	// Builds the extension first (build.ps1), so tests/extension.spec.js and the package checks use the real build
	globalSetup: require.resolve( './tests/global-setup.js' ),
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,

	// A test that only passed on its retry still fails the run, so flaky tests can't hide behind the retry
	failOnFlakyTests: !!process.env.CI,
	reporter: process.env.CI ? [ [ 'list' ], [ 'github' ] ] : 'list',
	use: { trace: 'retain-on-failure' },
	projects: [
		// The scripts that never touch a page run once, in Node, without a browser
		{ name: 'node', testMatch: NODE_TESTS },
		{ name: 'chromium', use: { ...devices[ 'Desktop Chrome' ] }, testIgnore: BROWSER_IGNORE },
		{ name: 'firefox', use: { ...devices[ 'Desktop Firefox' ] }, testIgnore: BROWSER_IGNORE },
	],
} );
