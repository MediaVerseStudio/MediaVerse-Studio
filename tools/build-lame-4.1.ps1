[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateNotNullOrEmpty()]
    [string]$ArchivePath
)

$ErrorActionPreference = 'Stop'
$expectedSha256 = '9E429838B6F7D222C1C8B13ABA22ADF51A3DBB5E85EF835A1A9DC3D17967BB11'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$sourceRoot = Join-Path $repositoryRoot 'third_party\source'
$sourceDirectory = Join-Path $sourceRoot 'lame-4.1'
$buildDirectory = Join-Path $repositoryRoot 'third_party\build\lame-4.1\x64\Release'
$project = Join-Path $sourceDirectory 'vc_solution\vs_lame_lame.vcxproj'
$builtExecutable = Join-Path $sourceDirectory 'output\x64\Release\lame.exe'
$visualStudioDeveloperCommand = 'C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\Common7\Tools\VsDevCmd.bat'

& (Join-Path $PSScriptRoot 'verify-native-source.ps1') `
    -ArchivePath $ArchivePath `
    -ExpectedSha256 $expectedSha256

if (Test-Path -LiteralPath $sourceDirectory) {
    throw "Refusing to overwrite existing source at '$sourceDirectory'. Remove it only after inspecting its contents."
}
if (-not (Test-Path -LiteralPath $visualStudioDeveloperCommand)) {
    throw "Visual Studio C++ Build Tools were not found at '$visualStudioDeveloperCommand'."
}

New-Item -ItemType Directory -Force -Path $sourceRoot | Out-Null
tar -xzf $ArchivePath -C $sourceRoot

$buildCommand = "call `"$visualStudioDeveloperCommand`" -arch=x64 -host_arch=x64 >nul && cd /d `"$repositoryRoot`" && msbuild `"$project`" /m /t:Build `"/p:Configuration=Release;Platform=x64;PlatformToolset=v145`" /v:minimal"
& $env:ComSpec /c $buildCommand
if ($LASTEXITCODE -ne 0) {
    throw "LAME 4.1 x64 Release build failed with exit code $LASTEXITCODE."
}
if (-not (Test-Path -LiteralPath $builtExecutable)) {
    throw "LAME build completed without producing '$builtExecutable'."
}

New-Item -ItemType Directory -Force -Path $buildDirectory | Out-Null
$artifact = Join-Path $buildDirectory 'lame.exe'
Copy-Item -LiteralPath $builtExecutable -Destination $artifact -Force
& $artifact --version
if ($LASTEXITCODE -ne 0) {
    throw "The built LAME executable did not report its version successfully."
}

$artifactHash = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash
Write-Host "Built LAME 4.1 x64 encoder: $artifact"
Write-Host "SHA-256: $artifactHash"
