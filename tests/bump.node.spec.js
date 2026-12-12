// @ts-check
'use strict';

// bump.ps1, run on copies of the files it changes in a temporary folder, so the repository is never touched.
// No browser needed, so it runs once.

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { ROOT, RunPowerShell } = require( './helpers' );

const FORM = '.github/ISSUE_TEMPLATE/bug_report.yml';
let copies = 0;

/**
 * A folder with bump.ps1 and the files it changes, at version 1.7.5, optionally with a local hook. It's in the test's
 * own output folder (test-results/, emptied at the start of the next run), numbered when a test makes several.
 * @param {import('@playwright/test').TestInfo} testInfo @param {{hook?: boolean}} [options]
 */
const Copy = ( testInfo, { hook = false } = {} ) =>
{
	const dir = testInfo.outputPath( `bump-${copies++}` );
	fs.mkdirSync( dir, { recursive: true } );
	const Write = ( file, text ) =>
	{
		fs.mkdirSync( path.dirname( path.join( dir, file ) ), { recursive: true } );
		fs.writeFileSync( path.join( dir, file ), text );
	};

	fs.copyFileSync( path.join( ROOT, 'bump.ps1' ), path.join( dir, 'bump.ps1' ) );
	Write( 'manifest.json', '{\n\t"manifest_version": 3,\n\t"version": "1.7.5",\n\t"name": "Test"\n}\n' );
	Write( FORM, 'body:\n  - type: input\n    attributes:\n      label: Extension version\n      placeholder: 1.7.5\n' );
	Write( 'CHANGELOG.md', '# Changelog\n\nWhat changed in each version.\n\n## 1.7.5\n\n### Fixed\n\n- Something.\n' );

	// A stand-in for a local hook: notes what it was given, using a helper from bump.ps1
	if( hook )
	{
		Write( 'bump.local.ps1', [
			'param( [string] $Current, [string] $New )',
			'Write-Text \'hook.txt\' "$Current -> $New, next $( Get-Next $New \'patch\' )"',
			'',
		].join( '\n' ) );
	}

	return {
		dir,
		Bump: ( to ) => RunPowerShell( path.join( dir, 'bump.ps1' ), [ to ], { cwd: dir, quiet: true } ),
		Read: ( file ) => fs.readFileSync( path.join( dir, file ), 'utf8' ),
	};
};

for( const [ kind, expected ] of [ [ 'patch', '1.7.6' ], [ 'minor', '1.8.0' ], [ 'major', '2.0.0' ] ] )
{
	test( `${kind} works the number out from the manifest: 1.7.5 becomes ${expected}`, async( {}, testInfo ) =>
	{
		const copy = Copy( testInfo );
		copy.Bump( kind );
		expect( JSON.parse( copy.Read( 'manifest.json' ) ).version ).toBe( expected );
	} );
}

test( 'it writes the version everywhere and adds an empty changelog section to fill in', async( {}, testInfo ) =>
{
	const copy = Copy( testInfo );
	copy.Bump( '1.9.0' );

	// Only the version line changes, and the file stays UTF-8 without a BOM
	expect( copy.Read( 'manifest.json' ) ).toBe( '{\n\t"manifest_version": 3,\n\t"version": "1.9.0",\n\t"name": "Test"\n}\n' );
	expect( copy.Read( FORM ) ).toContain( 'placeholder: 1.9.0\n' );
	expect( copy.Read( 'CHANGELOG.md' ) ).toBe( '# Changelog\n\nWhat changed in each version.\n\n## 1.9.0\n\n### Added\n\n- \n\n## 1.7.5\n\n### Fixed\n\n- Something.\n' );
} );

// The version now is 1.7.5: a lower one, and something that isn't a version. (The same one is a re-run, below.)
for( const [ given, error ] of [
	[ '1.0.0', /isn't higher/ ],
	[ 'bigger', /Give patch, minor, major or a version/ ],
] )
{
	test( `it refuses "${given}" and changes nothing`, async( {}, testInfo ) =>
	{
		const copy = Copy( testInfo );

		expect( () => copy.Bump( given ) ).toThrow( error );
		expect( JSON.parse( copy.Read( 'manifest.json' ) ).version ).toBe( '1.7.5' );
	} );
}

test( 'a changelog section that\'s already there is left alone', async( {}, testInfo ) =>
{
	const copy = Copy( testInfo );
	fs.writeFileSync( path.join( copy.dir, 'CHANGELOG.md' ), '# Changelog\n\n## 1.7.6\n\n- Already written.\n\n## 1.7.5\n\n- Something.\n' );

	copy.Bump( 'patch' );

	expect( copy.Read( 'CHANGELOG.md' ) ).toBe( '# Changelog\n\n## 1.7.6\n\n- Already written.\n\n## 1.7.5\n\n- Something.\n' );
} );

test( 'a local hook runs last with the old and new version, when there is one', async( {}, testInfo ) =>
{
	const copy = Copy( testInfo, { hook: true } );
	copy.Bump( 'patch' );

	expect( copy.Read( 'hook.txt' ) ).toBe( '1.7.5 -> 1.7.6, next 1.7.7' );

	// Without one, nothing else happens
	const plain = Copy( testInfo );
	plain.Bump( 'patch' );
	expect( fs.existsSync( path.join( plain.dir, 'hook.txt' ) ) ).toBe( false );
} );

test( 'a patch starts with a Fixed heading only', async( {}, testInfo ) =>
{
	const copy = Copy( testInfo );
	copy.Bump( 'patch' );

	expect( copy.Read( 'CHANGELOG.md' ) ).toContain( '## 1.7.6\n\n### Fixed\n\n- \n\n## 1.7.5' );
} );

test( 'it stops if the version line in manifest.json can\'t be changed', async( {}, testInfo ) =>
{
	const copy = Copy( testInfo );
	fs.writeFileSync( path.join( copy.dir, 'manifest.json' ), '{\n\t"version" : "1.7.5"\n}\n' );

	expect( () => copy.Bump( 'patch' ) ).toThrow( /Couldn't change the version line/ );
	expect( copy.Read( FORM ) ).toContain( 'placeholder: 1.7.5' );
} );

// It used to write manifest.json before checking the form, so a failed bump left the manifest one version ahead
test( 'when a check fails, no file is changed', async( {}, testInfo ) =>
{
	const copy = Copy( testInfo );
	fs.writeFileSync( path.join( copy.dir, FORM ), 'body:\n  - type: input\n' );
	fs.writeFileSync( path.join( copy.dir, 'CHANGELOG.md' ), '# Changelog\n' );

	expect( () => copy.Bump( 'patch' ) ).toThrow( /Couldn't find 'placeholder: 1\.7\.5'/ );
	expect( JSON.parse( copy.Read( 'manifest.json' ) ).version ).toBe( '1.7.5' );

	// Same when the changelog is the problem
	const second = Copy( testInfo );
	fs.writeFileSync( path.join( second.dir, 'CHANGELOG.md' ), '# Changelog\n' );

	expect( () => second.Bump( 'patch' ) ).toThrow( /Couldn't find where the versions start/ );
	expect( JSON.parse( second.Read( 'manifest.json' ) ).version ).toBe( '1.7.5' );
	expect( second.Read( FORM ) ).toContain( 'placeholder: 1.7.5' );
} );

// A run that stopped after writing manifest.json (a full disk, Ctrl+C) leaves the manifest ahead of the other files
// and "patch" can't tell that from a new bump. Giving the exact version again finishes the job.
test( 'giving the exact version again finishes a run that stopped after the manifest', async( {}, testInfo ) =>
{
	const copy = Copy( testInfo, { hook: true } );
	fs.writeFileSync( path.join( copy.dir, 'manifest.json' ), copy.Read( 'manifest.json' ).replace( '1.7.5', '1.7.6' ) );

	const output = copy.Bump( '1.7.6' );

	expect( JSON.parse( copy.Read( 'manifest.json' ) ).version ).toBe( '1.7.6' );
	expect( copy.Read( FORM ) ).toContain( 'placeholder: 1.7.6\n' );
	expect( copy.Read( 'CHANGELOG.md' ) ).toContain( '## 1.7.6\n\n### Added\n\n- \n\n## 1.7.5' );
	expect( output ).toMatch( /manifest\.json already at 1\.7\.6/ );

	// The local hook gets the version before, found from the changelog, and the new one
	expect( copy.Read( 'hook.txt' ) ).toBe( '1.7.5 -> 1.7.6, next 1.7.7' );
} );

test( 'giving the exact version again when every file already has it changes nothing, and says so', async( {}, testInfo ) =>
{
	const copy = Copy( testInfo );
	copy.Bump( '1.7.6' );
	const files = [ 'manifest.json', FORM, 'CHANGELOG.md' ];
	const before = files.map( ( file ) => copy.Read( file ) );

	const output = copy.Bump( '1.7.6' );

	expect( files.map( ( file ) => copy.Read( file ) ) ).toEqual( before );
	expect( output ).toMatch( /already at 1\.7\.6/ );

	// "patch" is still a new bump, since the words can't say it's a re-run
	copy.Bump( 'patch' );
	expect( JSON.parse( copy.Read( 'manifest.json' ) ).version ).toBe( '1.7.7' );
} );

test( 'the version in the manifest is also the one to give again when nothing was changed yet', async( {}, testInfo ) =>
{
	// Files that all say 1.7.5, one of them with no earlier section to name the version before: nothing to do
	const copy = Copy( testInfo );
	const output = copy.Bump( '1.7.5' );

	expect( output ).toMatch( /already at 1\.7\.5/ );
	expect( copy.Read( FORM ) ).toContain( 'placeholder: 1.7.5\n' );
} );
