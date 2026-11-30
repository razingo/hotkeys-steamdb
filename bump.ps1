# Raises the extension's version everywhere it's written down.
# Usage: powershell -ExecutionPolicy Bypass -File bump.ps1 patch   (1.7.5 to 1.7.6, a bug fix)
#                                                     minor   (to 1.8.0, something new)
#                                                     major   (to 2.0.0)
#                                                     1.9.0   (an exact version)
#
# Writes the version to manifest.json and the bug report form, and adds a section for it at the top of
# CHANGELOG.md with empty "Fixed" and "For developers" parts. Fill those in, and remove a part you don't need:
# tests/package.spec.js fails while the newest section still has an empty line in it.
# If store/PUBLISHING.md is there (it's kept locally, not in git), its version examples move along too.
# The stores refuse a version that isn't higher than the published one, so this refuses those as well.

param(
	[Parameter( Mandatory = $true )]
	[string] $To
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

# Read and written as UTF-8 without a BOM, with the files' own LF line endings, so git sees only the real changes
$utf8 = New-Object System.Text.UTF8Encoding $false
function Read-Text( $file ) { [System.IO.File]::ReadAllText( ( Join-Path $root $file ), $utf8 ) }
function Write-Text( $file, $text ) { [System.IO.File]::WriteAllText( ( Join-Path $root $file ), $text, $utf8 ) }

function Get-Next( [version] $from, [string] $part )
{
	switch( $part )
	{
		'patch' { "$( $from.Major ).$( $from.Minor ).$( $from.Build + 1 )" }
		'minor' { "$( $from.Major ).$( $from.Minor + 1 ).0" }
		'major' { "$( $from.Major + 1 ).0.0" }
	}
}

$manifestText = Read-Text 'manifest.json'
$current = ( $manifestText | ConvertFrom-Json ).version

if( $To -in 'patch', 'minor', 'major' )
{
	$new = Get-Next $current $To
}
elseif( $To -match '^\d+\.\d+\.\d+$' )
{
	$new = $To
}
else
{
	throw "Give patch, minor, major or a version like 1.9.0, not '$To'"
}

if( [version] $new -le [version] $current )
{
	throw "$new isn't higher than the current version, $current. The stores would refuse it."
}

# manifest.json: only the version line changes, the rest keeps its formatting
Write-Text 'manifest.json' ( $manifestText -replace "`"version`": `"$( [regex]::Escape( $current ) )`"", "`"version`": `"$new`"" )
Write-Host "manifest.json: $current -> $new"

# The bug report form's example for "Extension version"
$formFile = '.github/ISSUE_TEMPLATE/bug_report.yml'
$form = Read-Text $formFile
$formLine = "placeholder: $( [regex]::Escape( $current ) )`n"

if( $form -notmatch $formLine )
{
	throw "Couldn't find 'placeholder: $current' in $formFile"
}

Write-Text $formFile ( $form -replace $formLine, "placeholder: $new`n" )
Write-Host "${formFile}: $current -> $new"

# A new section at the top of the changelog, unless there is one already
$changelog = Read-Text 'CHANGELOG.md'

if( $changelog -match "(?m)^## $( [regex]::Escape( $new ) )$" )
{
	Write-Host "CHANGELOG.md already has a section for $new, left as it is"
}
else
{
	$section = "## $new`n`n### Fixed`n`n- `n`n### For developers`n`n- `n`n"
	$first = $changelog.IndexOf( "`n## " )

	if( $first -lt 0 )
	{
		throw "Couldn't find where the versions start in CHANGELOG.md"
	}

	Write-Text 'CHANGELOG.md' $changelog.Insert( $first + 1, $section )
	Write-Host "CHANGELOG.md: added a section for $new. Fill it in before releasing."
}

# The local publishing guide: the version examples and the release notes heading
$guideFile = 'store/PUBLISHING.md'

if( Test-Path ( Join-Path $root $guideFile ) )
{
	$guide = Read-Text $guideFile
	$nextPatch = Get-Next $new 'patch'
	$nextMinor = Get-Next $new 'minor'

	# The arrow is written as its character code: Windows PowerShell 5.1 misreads non-ASCII in a script saved without a BOM
	$arrow = [char] 0x2192
	$guide = $guide -replace "Bug fix: ``[\d.]+`` $arrow ``[\d.]+``", "Bug fix: ``$new`` $arrow ``$nextPatch``"
	$guide = $guide -replace "New feature: ``[\d.]+`` $arrow ``[\d.]+``", "New feature: ``$new`` $arrow ``$nextMinor``"

	# "For 1.7.5, which also covers 1.7.0 to 1.7.4", and the version on the first line of those notes
	$guide = $guide -replace "For $( [regex]::Escape( $current ) ), which also covers ([\d.]+) to [\d.]+", "For $new, which also covers `$1 to $current"
	$guide = $guide -replace "(?m)(``````text\n)$( [regex]::Escape( $current ) )\n", "`${1}$new`n"

	# The "later versions" example names the version after this one
	$guide = $guide -replace "(?m)(For later versions, the same layout:\n\n``````text\n)[\d.]+\n", "`${1}$nextPatch`n"

	Write-Text $guideFile $guide
	Write-Host "${guideFile}: version examples moved to $new. Add its release notes there by hand."
}
