// @ts-check
'use strict';

// The built extension and the repository's PowerShell scripts

const fs = require( 'node:fs' );
const path = require( 'node:path' );
const childProcess = require( 'node:child_process' );
const { ROOT, BUILT } = require( './sandbox' );

/** The files in the built extension, as paths with forward slashes, exactly as in the ZIP */
const ExtensionFiles = () =>
{
	if( !fs.existsSync( BUILT ) )
	{
		throw new Error( 'dist/extension is missing. The tests build it first; run them with npx playwright test.' );
	}

	return fs.readdirSync( BUILT, { recursive: true, withFileTypes: true } )
		.filter( ( entry ) => entry.isFile() )
		.map( ( entry ) => path.relative( BUILT, path.join( entry.parentPath, entry.name ) ).split( path.sep ).join( '/' ) );
};

/**
 * Runs one of the repository's PowerShell scripts: with pwsh where it's installed (GitHub's Linux runners),
 * otherwise with Windows PowerShell. Throws with the script's output if it fails.
 * @param {string} script path from the repository root, or an absolute path
 * @param {string[]} args
 * @param {{cwd?: string, quiet?: boolean}} [options]
 * @returns {string} what it printed
 */
const RunPowerShell = ( script, args, { cwd = ROOT, quiet = false } = {} ) =>
{
	const file = path.isAbsolute( script ) ? script : path.join( ROOT, script );

	for( const shell of [ 'pwsh', 'powershell' ] )
	{
		const result = childProcess.spawnSync( shell, [ '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args ], { cwd, encoding: 'utf8' } );

		// Not installed: try the next one
		if( result.error && /** @type {NodeJS.ErrnoException} */ ( result.error ).code === 'ENOENT' )
		{
			continue;
		}

		const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;

		if( result.status !== 0 )
		{
			throw new Error( `${path.basename( file )} failed:
${output}` );
		}

		if( !quiet )
		{
			process.stdout.write( output );
		}

		return output;
	}

	throw new Error( 'This needs PowerShell: pwsh, or Windows PowerShell on Windows' );
};

module.exports = { ExtensionFiles, RunPowerShell };
