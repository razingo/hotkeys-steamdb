// @ts-check
const { defineConfig, devices } = require( '@playwright/test' );

// Specs named *.node.spec.js test plain scripts and run once, in Node, with no browser (LoadScripts or NodePage in
// tests/helpers.js). Every other spec runs in Chromium and Firefox, with the fake extension API from
// tests/fake-extension-api.js, so the same tests cover both. tests/extension.spec.js loads the real, built extension
// into Chromium, which is the only browser Playwright can do that with, so it has a project of its own and the
// other two leave it out (nothing is skipped in Firefox).
const NODE_SPECS = '**/*.node.spec.js';
const EXTENSION_SPEC = '**/extension.spec.js';

// The README's picture is only taken by `npm run readme-image` (npm names the script it's running)
const LEAVE_OUT = process.env.npm_lifecycle_event === 'readme-image' ? [] : [ '**/readme-image.spec.js' ];

module.exports = defineConfig( {
	testDir: 'tests',
	testIgnore: LEAVE_OUT,

	// Takes the run lock and builds the extension first (build.ps1), so tests/extension.spec.js and the package checks use
	// the real build. The teardown gives the lock back.
	globalSetup: require.resolve( './tests/global-setup.js' ),
	globalTeardown: require.resolve( './tests/global-teardown.js' ),
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,

	// A test that only passed on its retry still fails the run, so flaky tests can't hide behind the retry
	failOnFlakyTests: !!process.env.CI,
	reporter: process.env.CI ? [ [ 'list' ], [ 'github' ] ] : 'list',
	use: { trace: 'retain-on-failure' },
	projects: [
		{ name: 'node', testMatch: NODE_SPECS },
		{ name: 'chromium', use: { ...devices[ 'Desktop Chrome' ] }, testIgnore: [ NODE_SPECS, EXTENSION_SPEC, ...LEAVE_OUT ] },
		{ name: 'firefox', use: { ...devices[ 'Desktop Firefox' ] }, testIgnore: [ NODE_SPECS, EXTENSION_SPEC, ...LEAVE_OUT ] },
		{ name: 'chromium-extension', use: { ...devices[ 'Desktop Chrome' ] }, testMatch: EXTENSION_SPEC },
	],
} );
