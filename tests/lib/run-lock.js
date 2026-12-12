// @ts-check
'use strict';

// One test run at a time in a checkout. build.ps1 removes dist/extension and the old ZIP before it builds, so a second
// run started in the same folder would delete the files the first run's tests are loading. The run that starts first
// leaves a lock file in dist/, and the second stops at once and says so, instead of breaking the first. Another
// worktree has its own dist/, so it isn't affected.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { ROOT } = require( './sandbox' );

const RUN_LOCK = path.join( ROOT, 'dist', '.test-run.lock' );

/** @param {number} pid whether a process with this id is running right now */
const IsRunning = ( pid ) =>
{
	try
	{
		process.kill( pid, 0 );
		return true;
	}
	catch( error )
	{
		// Not allowed to signal it, which means it exists
		return /** @type {NodeJS.ErrnoException} */ ( error ).code === 'EPERM';
	}
};

/**
 * Takes the lock for this run, or throws when another run, still going, has it. A lock left by a run that is no longer
 * there (stopped hard, so it never cleaned up) is taken over.
 * @param {string} [file] @param {number} [pid] this run's process id
 */
const TakeRunLock = ( file = RUN_LOCK, pid = process.pid ) =>
{
	fs.mkdirSync( path.dirname( file ), { recursive: true } );

	for( let attempt = 0; attempt < 3; attempt++ )
	{
		try
		{
			// 'wx' creates the file only if it isn't there, in one step, so two runs can't both get it
			fs.writeFileSync( file, JSON.stringify( { pid, started: new Date().toISOString() } ), { flag: 'wx' } );
			return;
		}
		catch( error )
		{
			if( /** @type {NodeJS.ErrnoException} */ ( error ).code !== 'EEXIST' )
			{
				throw error;
			}
		}

		/** @type {{pid?: number, started?: string}} */
		let other = {};

		try
		{
			other = JSON.parse( fs.readFileSync( file, 'utf8' ) );
		}
		catch
		{
			// Unreadable or half written: treat it as left over
		}

		if( other.pid && other.pid !== pid && IsRunning( other.pid ) )
		{
			throw new Error( `Another test run is using dist/ (started ${other.started ?? 'a moment ago'}, process ${other.pid}). Wait for it to finish, or stop it, then run the tests again.` );
		}

		fs.rmSync( file, { force: true } );
	}

	throw new Error( `Couldn't take the test run lock, ${file}` );
};

/** Gives the lock back, if it's this run's @param {string} [file] @param {number} [pid] */
const ReleaseRunLock = ( file = RUN_LOCK, pid = process.pid ) =>
{
	try
	{
		if( JSON.parse( fs.readFileSync( file, 'utf8' ) ).pid === pid )
		{
			fs.rmSync( file, { force: true } );
		}
	}
	catch
	{
		// Already gone
	}
};

module.exports = { TakeRunLock, ReleaseRunLock };
