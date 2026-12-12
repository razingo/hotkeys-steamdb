// @ts-check
'use strict';

// Runs once before any test: takes the run lock (see tests/lib/run-lock.js), then builds the extension with build.ps1,
// so the tests check exactly what ships. That includes running a single test file. The build takes about a second.

const { RunPowerShell } = require( './helpers' );
const { TakeRunLock } = require( './lib/run-lock' );

module.exports = () =>
{
	TakeRunLock();
	RunPowerShell( 'build.ps1', [], { quiet: true } );
};
