// @ts-check
'use strict';

// Runs once after the last test: gives the run lock back (tests/global-setup.js took it)

const { ReleaseRunLock } = require( './lib/run-lock' );

module.exports = () =>
{
	ReleaseRunLock();
};
