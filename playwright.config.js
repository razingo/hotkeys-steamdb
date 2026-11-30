// @ts-check
const { defineConfig, devices } = require( '@playwright/test' );

// The extension's scripts are loaded into test pages with a fake extension API (see tests/helpers.js),
// so the same tests run in Chromium and Firefox. tests/extension.spec.js also loads the real extension in Chromium.
module.exports = defineConfig( {
	testDir: 'tests',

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
		{ name: 'chromium', use: { ...devices[ 'Desktop Chrome' ] } },
		{ name: 'firefox', use: { ...devices[ 'Desktop Firefox' ] } },
	],
} );
