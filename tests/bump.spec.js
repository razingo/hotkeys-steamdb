// @ts-check
'use strict';

// bump.ps1, run on copies of the files it changes in a temporary folder, so the repository is never touched.
// No browser needed, so it runs once.

const fs = require( 'node:fs' );
const os = require( 'node:os' );
const path = require( 'node:path' );
const { test, expect } = require( '@playwright/test' );
const { ROOT, RunPowerShell } = require( './helpers' );

test.skip( ( { browserName } ) => browserName !== 'chromium', 'No browser needed, runs once' );

const FORM = '.github/ISSUE_TEMPLATE/bug_report.yml';

/** A temporary folder with bump.ps1 and the files it changes, at version 1.7.5, optionally with a publishing guide */
const Copy = ( { guide = false } = {} ) =>
{
	const dir = fs.mkdtempSync( path.join( os.tmpdir(), 'hotkeys-bump-' ) );
	const Write = ( file, text ) =>
	{
		fs.mkdirSync( path.dirname( path.join( dir, file ) ), { recursive: true } );
		fs.writeFileSync( path.join( dir, file ), text );
	};

	fs.copyFileSync( path.join( ROOT, 'bump.ps1' ), path.join( dir, 'bump.ps1' ) );
	Write( 'manifest.json', '{\n\t"manifest_version": 3,\n\t"version": "1.7.5",\n\t"name": "Test"\n}\n' );
	Write( FORM, 'body:\n  - type: input\n    attributes:\n      label: Extension version\n      placeholder: 1.7.5\n' );
	Write( 'CHANGELOG.md', '# Changelog\n\nWhat changed in each version.\n\n## 1.7.5\n\n### Fixed\n\n- Something.\n' );

	if( guide )
	{
		Write( 'store/PUBLISHING.md', [
			'   - Bug fix: `1.7.5` → `1.7.6`',
			'   - New feature: `1.7.6` → `1.8.0`',
			'',
			'For 1.7.5, which also covers 1.7.0 to 1.7.4:',
			'',
			'```text',
			'1.7.5',
			'• Fixed: things.',
			'```',
			'',
			'For later versions, the same layout:',
			'',
			'```text',
			'1.7.6',
			'• New: ...',
			'```',
			'',
		].join( '\n' ) );
	}

	return {
		dir,
		Bump: ( to ) => RunPowerShell( path.join( dir, 'bump.ps1' ), [ to ], { cwd: dir, quiet: true } ),
		Read: ( file ) => fs.readFileSync( path.join( dir, file ), 'utf8' ),
	};
};

test( 'patch, minor and major work the number out from the manifest', async() =>
{
	for( const [ kind, expected ] of [ [ 'patch', '1.7.6' ], [ 'minor', '1.8.0' ], [ 'major', '2.0.0' ] ] )
	{
		const copy = Copy();
		copy.Bump( kind );
		expect( JSON.parse( copy.Read( 'manifest.json' ) ).version, kind ).toBe( expected );
	}
} );

test( 'it writes the version everywhere and adds an empty changelog section to fill in', async() =>
{
	const copy = Copy();
	copy.Bump( '1.9.0' );

	// Only the version line changes, and the file stays UTF-8 without a BOM
	expect( copy.Read( 'manifest.json' ) ).toBe( '{\n\t"manifest_version": 3,\n\t"version": "1.9.0",\n\t"name": "Test"\n}\n' );
	expect( copy.Read( FORM ) ).toContain( 'placeholder: 1.9.0\n' );
	expect( copy.Read( 'CHANGELOG.md' ) ).toBe( '# Changelog\n\nWhat changed in each version.\n\n## 1.9.0\n\n### Fixed\n\n- \n\n### For developers\n\n- \n\n## 1.7.5\n\n### Fixed\n\n- Something.\n' );
} );

test( 'it refuses a version that isn\'t higher, or anything it doesn\'t understand, and changes nothing', async() =>
{
	const copy = Copy();

	expect( () => copy.Bump( '1.7.5' ) ).toThrow( /isn't higher than the current version, 1\.7\.5/ );
	expect( () => copy.Bump( '1.0.0' ) ).toThrow( /isn't higher/ );
	expect( () => copy.Bump( 'bigger' ) ).toThrow( /Give patch, minor, major or a version/ );
	expect( JSON.parse( copy.Read( 'manifest.json' ) ).version ).toBe( '1.7.5' );
} );

test( 'a changelog section that\'s already there is left alone', async() =>
{
	const copy = Copy();
	fs.writeFileSync( path.join( copy.dir, 'CHANGELOG.md' ), '# Changelog\n\n## 1.7.6\n\n- Already written.\n\n## 1.7.5\n\n- Something.\n' );

	copy.Bump( 'patch' );

	expect( copy.Read( 'CHANGELOG.md' ) ).toBe( '# Changelog\n\n## 1.7.6\n\n- Already written.\n\n## 1.7.5\n\n- Something.\n' );
} );

test( 'the local publishing guide\'s version examples move along, when it\'s there', async() =>
{
	const copy = Copy( { guide: true } );
	copy.Bump( 'patch' );

	expect( copy.Read( 'store/PUBLISHING.md' ) ).toBe( [
		'   - Bug fix: `1.7.6` → `1.7.7`',
		'   - New feature: `1.7.6` → `1.8.0`',
		'',
		'For 1.7.6, which also covers 1.7.0 to 1.7.5:',
		'',
		'```text',
		'1.7.6',
		'• Fixed: things.',
		'```',
		'',
		'For later versions, the same layout:',
		'',
		'```text',
		'1.7.7',
		'• New: ...',
		'```',
		'',
	].join( '\n' ) );
} );
