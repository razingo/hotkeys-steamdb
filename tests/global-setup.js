// @ts-check
'use strict';

// Runs once before any test: builds the extension with build.ps1, so the tests check exactly what ships.
// That includes running a single test file. The build takes about a second.

const { RunPowerShell } = require( './helpers' );

module.exports = () =>
{
	RunPowerShell( 'build.ps1', [], { quiet: true } );
};
