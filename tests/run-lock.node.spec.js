// @ts-check
'use strict';

// The lock that keeps two test runs in one checkout from deleting each other's build (tests/lib/run-lock.js). It works
// on a lock file in the test's own folder and made-up process ids, so it never touches the real dist/.

const fs = require( 'node:fs' );
const childProcess = require( 'node:child_process' );
const { test, expect } = require( '@playwright/test' );
const { TakeRunLock, ReleaseRunLock } = require( './lib/run-lock' );

/** The id of a process that has already ended */
const FinishedPid = () => childProcess.spawnSync( process.execPath, [ '-e', '' ] ).pid;

test( 'a run takes the lock, and gives it back at the end', ( {}, testInfo ) =>
{
	const file = testInfo.outputPath( 'dist', '.test-run.lock' );

	TakeRunLock( file, process.pid );
	expect( JSON.parse( fs.readFileSync( file, 'utf8' ) ).pid ).toBe( process.pid );

	ReleaseRunLock( file, process.pid );
	expect( fs.existsSync( file ) ).toBe( false );
} );

test( 'a second run, while the first is still going, is refused and says which run has it', ( {}, testInfo ) =>
{
	const file = testInfo.outputPath( 'dist', '.test-run.lock' );

	// The first run is this process; the second has some other id
	TakeRunLock( file, process.pid );
	expect( () => TakeRunLock( file, process.pid + 1 ) ).toThrow( new RegExp( `Another test run is using dist/ \\(started .*, process ${process.pid}\\)` ) );

	// The refused run didn't take the lock from the first, and can't give it back either
	ReleaseRunLock( file, process.pid + 1 );
	expect( JSON.parse( fs.readFileSync( file, 'utf8' ) ).pid ).toBe( process.pid );
} );

test( 'a lock left by a run that is no longer there is taken over', ( {}, testInfo ) =>
{
	const file = testInfo.outputPath( 'dist', '.test-run.lock' );
	const gone = FinishedPid();
	TakeRunLock( file, gone );

	TakeRunLock( file, process.pid );
	expect( JSON.parse( fs.readFileSync( file, 'utf8' ) ).pid ).toBe( process.pid );
} );

test( 'a lock file that can\'t be read is taken over too', ( {}, testInfo ) =>
{
	const file = testInfo.outputPath( 'dist', '.test-run.lock' );
	fs.mkdirSync( testInfo.outputPath( 'dist' ), { recursive: true } );
	fs.writeFileSync( file, 'half writ' );

	TakeRunLock( file, process.pid );
	expect( JSON.parse( fs.readFileSync( file, 'utf8' ) ).pid ).toBe( process.pid );
} );
