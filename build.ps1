# Builds the ZIP to upload to the Chrome Web Store, Firefox Add-ons and Edge Add-ons.
# Usage: powershell -ExecutionPolicy Bypass -File build.ps1
# Output: dist/popup-hotkeys-for-steamdb-<version>.zip, with manifest.json at the top level,
# and the same files unpacked in dist/extension, for Firefox's validator, the tests and "Load unpacked".
# Older builds in dist/ are removed first, so the only ZIP there is the one to upload.
# The same files give the same ZIP whenever and wherever they are built with the same PowerShell and .NET (sorted entries, fixed times and permissions). Another zip library may compress differently, so the ZIP that gets attested is the one CI builds.
# The tests run this first (tests/global-setup.js), so they always check what this builds.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$root = $PSScriptRoot
$manifest = Get-Content -Raw -Encoding UTF8 ( Join-Path $root 'manifest.json' ) | ConvertFrom-Json
$version = $manifest.version

# Exactly what the extension loads, worked out from the manifest and the settings page, plus the license.
# So a new script only needs adding where it's loaded. README, docs/, tests, build files and .git stay out,
# and so does any stray image in icons/ that the manifest doesn't name. tests/package-build.node.spec.js checks the result.
$files = @( 'manifest.json' )
$files += $manifest.icons.PSObject.Properties.Value
$files += $manifest.action.default_icon.PSObject.Properties.Value
$files += $manifest.action.default_popup
$files += $manifest.options_ui.page
$files += $manifest.background.service_worker
$files += $manifest.background.scripts
$files += $manifest.content_scripts | ForEach-Object { $_.js }

# Everything the settings page loads itself: scripts, stylesheet, and any image or font added later. Links to other
# sites (https:, mailto:) and to places on the page (#) don't count.
$optionsPage = Get-Content -Raw -Encoding UTF8 ( Join-Path $root $manifest.options_ui.page )
$files += [regex]::Matches( $optionsPage, '(?:src|href)="(?![a-z][a-z0-9+.-]*:|#|//)([^"?#]+)"' ) | ForEach-Object { $_.Groups[ 1 ].Value }

$files += 'LICENSE'
# Sorted the same way everywhere, so the order of the entries never depends on the machine
$files = @( $files | Select-Object -Unique )
[Array]::Sort( $files, [StringComparer]::Ordinal )

$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zipPath = Join-Path $dist "popup-hotkeys-for-steamdb-$version.zip"

# Clear out earlier builds: old ZIPs, folders they were unzipped into, and the unpacked copy the checks use.
# Only names this script (or its checks) create are touched, anything else in dist/ stays.
Get-ChildItem -Path $dist -Filter 'popup-hotkeys-for-steamdb-*' | ForEach-Object {
	Remove-Item -Recurse -Force -LiteralPath $_.FullName

	# The current version's ZIP is rebuilt right below, so it isn't really an old build
	if( $_.FullName -ne $zipPath )
	{
		Write-Host "Removed old build: $( $_.Name )"
	}
}

$unpacked = Join-Path $dist 'extension'

if( Test-Path $unpacked )
{
	Remove-Item -Recurse -Force -LiteralPath $unpacked
}

$zip = [System.IO.Compression.ZipFile]::Open( $zipPath, 'Create' )
$finished = $false

try
{
	foreach( $file in $files )
	{
		$source = Join-Path $root $file

		if( -not ( Test-Path $source -PathType Leaf ) )
		{
			throw "Missing file: $file"
		}

		# Entry names use forward slashes; Firefox rejects ZIPs with backslash paths. The time and the permissions are
		# fixed (they would otherwise be the file's own), so building the same files twice gives the same ZIP.
		$entry = $zip.CreateEntry( $file, 'Optimal' )
		$entry.LastWriteTime = [DateTimeOffset]::new( 2020, 1, 1, 0, 0, 0, [TimeSpan]::Zero )
		$entry.ExternalAttributes = 0x81A4 -shl 16

		$out = $entry.Open()

		try
		{
			$bytes = [System.IO.File]::ReadAllBytes( $source )
			$out.Write( $bytes, 0, $bytes.Length )
		}
		finally
		{
			$out.Dispose()
		}
	}

	$finished = $true
}
finally
{
	$zip.Dispose()

	# A build that stopped halfway leaves a ZIP that looks finished but has files missing. Don't keep it around.
	if( -not $finished )
	{
		Remove-Item -LiteralPath $zipPath -ErrorAction SilentlyContinue
	}
}

# The same files unpacked, straight from the ZIP, so what gets checked is exactly what gets uploaded
[System.IO.Compression.ZipFile]::ExtractToDirectory( $zipPath, $unpacked )

Write-Host "Built $zipPath ($( $files.Count ) files), unpacked in dist/extension"
