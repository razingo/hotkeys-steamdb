// @ts-check
'use strict';

// What the tests share, in six files under tests/lib/, so a spec takes everything from here:
//  - sandbox.js: running the extension's plain scripts in Node, and the defaults and timings read from them
//  - build.js: the built extension's files and the repository's PowerShell scripts
//  - pages.js: opening Steam and SteamDB pages with the content scripts, and the settings page, with the fake
//    extension API (tests/fake-extension-api.js)
//  - counters.js: what the mock pages in tests/pages/ count
//  - repo.js: the repository's own files as the package checks read them (the manifest, text files, what the scripts share)
//  - background.js: background.js in Node, and the browser telling it the extension was installed or updated
// The mock Steam and SteamDB pages themselves are in tests/pages/, one file per layout.

module.exports = {
	...require( './lib/sandbox' ),
	...require( './lib/build' ),
	...require( './lib/pages' ),
	...require( './lib/counters' ),
	...require( './lib/repo' ),
	...require( './lib/background' ),
};
