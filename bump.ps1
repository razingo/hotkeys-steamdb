# Raises the extension's version everywhere it's written down.
# Usage: powershell -ExecutionPolicy Bypass -File bump.ps1 patch   (1.7.5 to 1.7.6, a bug fix)
#                                                     minor   (to 1.8.0, something new)
#                                                     major   (to 2.0.0)
#                                                     1.9.0   (an exact version)
#
# Writes the version to manifest.json and the bug report form, and adds a section for it at the top of
# CHANGELOG.md with one empty heading to start from: "Fixed" for a patch, "Added" for anything bigger. Fill it in and
# add the other headings you need (Added, Changed, Fixed, For developers). tests/package-build.node.spec.js fails
# while the newest section still has an empty line in it.
# If there's a bump.local.ps1 next to this script (for files kept outside git), it runs last. See the end.
# The stores refuse a version that isn't higher than the published one, so this refuses those as well.
#
# If a run stopped half way (manifest.json is written first), give the exact version again: the files that are
# already at that version are left as they are, and the ones that still have the old version are changed.
# patch, minor and major always make a new version, since the words can't say it's a re-run.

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

# The same version as the manifest's, given exactly, is a re-run of a bump that stopped half way
$again = [version] $new -eq [version] $current -and $To -match '^\d+\.\d+\.\d+$'

if( [version] $new -lt [version] $current -or ( [version] $new -eq [version] $current -and -not $again ) )
{
	throw "$new isn't higher than the current version, $current. The stores would refuse it."
}

$changelog = Read-Text 'CHANGELOG.md'
$hasSection = $changelog -match "(?m)^## $( [regex]::Escape( $new ) )$"

# The version before this one: the manifest's, or on a re-run the next heading in the changelog below the new one,
# since the manifest has already moved
$from = $current

if( $again )
{
	$from = $new

	foreach( $match in [regex]::Matches( $changelog, '(?m)^## (\d+\.\d+\.\d+)$' ) )
	{
		if( $match.Groups[ 1 ].Value -ne $new )
		{
			$from = $match.Groups[ 1 ].Value
			break
		}
	}
}

# Everything is worked out and checked first, and only then written. A failed check changes nothing; the writes themselves go one file after another.

# manifest.json: only the version line changes, the rest keeps its formatting
$manifestNew = $manifestText

if( -not $again )
{
	$manifestNew = $manifestText -replace "`"version`": `"$( [regex]::Escape( $current ) )`"", "`"version`": `"$new`""

	# A -replace that matches nothing changes nothing and says nothing, so check it really did what it should
	if( $manifestNew -eq $manifestText -or ( $manifestNew | ConvertFrom-Json ).version -ne $new )
	{
		throw "Couldn't change the version line in manifest.json from $current to $new"
	}
}

# The bug report form's example for "Extension version"
$formFile = '.github/ISSUE_TEMPLATE/bug_report.yml'
$form = Read-Text $formFile
$formNew = $form

if( $form -notmatch "placeholder: $( [regex]::Escape( $new ) )`n" )
{
	$formLine = "placeholder: $( [regex]::Escape( $from ) )`n"

	if( $form -notmatch $formLine )
	{
		throw "Couldn't find 'placeholder: $from' in $formFile"
	}

	$formNew = $form -replace $formLine, "placeholder: $new`n"
}

# A new section at the top of the changelog, unless there is one already
$changelogNew = $null

if( -not $hasSection )
{
	$heading = if( $To -eq 'patch' ) { 'Fixed' } else { 'Added' }
	$section = "## $new`n`n### $heading`n`n- `n`n"
	$first = $changelog.IndexOf( "`n## " )

	if( $first -lt 0 )
	{
		throw "Couldn't find where the versions start in CHANGELOG.md"
	}

	$changelogNew = $changelog.Insert( $first + 1, $section )
}

if( $manifestNew -ne $manifestText )
{
	Write-Text 'manifest.json' $manifestNew
	Write-Host "manifest.json: $current -> $new"
}
else
{
	Write-Host "manifest.json already at $new, left as it is"
}

if( $formNew -ne $form )
{
	Write-Text $formFile $formNew
	Write-Host "${formFile}: $from -> $new"
}
else
{
	Write-Host "$formFile already at $new, left as it is"
}

if( $changelogNew )
{
	Write-Text 'CHANGELOG.md' $changelogNew
	Write-Host "CHANGELOG.md: added a section for $new. Fill it in before releasing."
}
else
{
	Write-Host "CHANGELOG.md already has a section for $new, left as it is"
}

# Anything else that keeps a version locally, outside git, can be updated by an optional hook next to this
# script. It gets the old and the new version, and can use Get-Next, Read-Text and Write-Text from here.
$hook = Join-Path $root 'bump.local.ps1'

if( Test-Path $hook )
{
	. $hook -Current $from -New $new
}
