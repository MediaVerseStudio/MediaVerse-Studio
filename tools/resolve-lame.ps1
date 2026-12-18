<#
.SYNOPSIS
  Returns the pinned LAME revision, source archive path, build script, and built lame.exe path
  from third_party/provenance.toml so LAME upgrades only need to update one place.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$provenance = Join-Path $root 'third_party\provenance.toml'
$text = Get-Content -LiteralPath $provenance -Raw

if ($text -notmatch '(?ms)\[\[source\]\]\s*name\s*=\s*"LAME\s+([^"]+)"(.*?)(?=\[\[source\]\]|\z)') {
    throw "Could not find a LAME [[source]] entry in '$provenance'."
}
$revision = $Matches[1].Trim()
$block = $Matches[2]
$archive = if ($block -match 'source_archive\s*=\s*"([^"]+)"') { $Matches[1] } else { "lame-$revision.tar.gz" }
$artifactRel = if ($block -match 'artifact\s*=\s*"([^"]+)"') { $Matches[1] } else { "third_party/build/lame-$revision/x64/Release/lame.exe" }

[pscustomobject]@{
    Revision      = $revision
    SourceArchive = $archive
    SourcePath    = Join-Path $root ("third_party\source\" + $archive)
    ExePath       = Join-Path $root ($artifactRel -replace '/', '\')
    BuildScript   = "tools\build-lame-$revision.ps1"
}
