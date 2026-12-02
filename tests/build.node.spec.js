// @ts-check
'use strict';

// build.ps1, run on a copy of the files in a temporary folder, so the repository's own dist/ isn't touched while other
// tests are reading it. No browser needed, so it runs once.

const fs = require( 'node:fs' );
const os = require( 'node:os' );
const path = require( 'node:path' );
const crypto = require( 'node:crypto' );
const { test, expect } = require( '@playwright/test' );
const { ROOT, RunPowerShell, SHIPPED } = require( './helpers' );

test( 'the same files build the same ZIP, whatever their modified times are', () =>
{
	const dir = fs.mkdtempSync( path.join( os.tmpdir(), 'hotkeys-build-' ) );

	for( const file of [ ...SHIPPED, 'build.ps1' ] )
	{
		fs.mkdirSync( path.dirname( path.join( dir, file ) ), { recursive: true } );
		fs.copyFileSync( path.join( ROOT, file ), path.join( dir, file ) );
	}

	const version = JSON.parse( fs.readFileSync( path.join( dir, 'manifest.json' ), 'utf8' ) ).version;
	const zip = path.join( dir, 'dist', `popup-hotkeys-for-steamdb-${version}.zip` );
	const Build = () =>
	{
		RunPowerShell( path.join( dir, 'build.ps1' ), [], { cwd: dir, quiet: true } );
		return crypto.createHash( 'sha256' ).update( fs.readFileSync( zip ) ).digest( 'hex' );
	};

	const first = Build();

	// Every file looks edited a day later, as it would after a fresh checkout on another machine
	const later = new Date( Date.now() + 24 * 60 * 60 * 1000 );

	for( const file of SHIPPED )
	{
		fs.utimesSync( path.join( dir, file ), later, later );
	}

	expect( Build() ).toBe( first );
} );