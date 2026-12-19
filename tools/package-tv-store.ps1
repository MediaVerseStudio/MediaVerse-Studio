<#
.SYNOPSIS
  Builds, signs, and pre-test verifies the Samsung Smart TV Seller Office submission bundle (.wgt + PDF + screenshots).
.DESCRIPTION
  Performs all local packaging and Samsung Seller Office Pre-Test checks in one command:
    1. Builds web/app/dist-tv (`npm.cmd run tv:build`, unless -SkipBuild).
    2. Captures live 1920x1080 JPG screenshots & exports MediaVerse-Samsung-TV-UI-Description.pdf via Electron (unless -SkipDocs).
    3. Auto-detects the Tizen Studio certificate profile from C:\tizen-studio-data\profile\profiles.xml (or uses -CertificateProfile).
    4. Packages and signs Samsung-TV-Store\MediaVerseStudio.wgt using Tizen Studio's CLI (`tizen.bat`).
    5. Runs automated Samsung Seller Office Pre-Test verification on the .wgt archive and all store image assets.
    6. Optionally installs the signed .wgt on one or more local Samsung TVs in Developer Mode (-Install).
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File "c:\Users\kriss\Developer\MediaVerse\MediaVerse-Studio\tools\package-tv-store.ps1"
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File "c:\Users\kriss\Developer\MediaVerse\MediaVerse-Studio\tools\package-tv-store.ps1" -Install 192.168.68.77
#>
param(
  [string]$CertificateProfile = "",
  [string[]]$Install = @(),
  [string]$TizenStudio = "C:\tizen-studio",
  [string]$TizenData = "C:\tizen-studio-data",
  [string]$StoreDir = "",
  [switch]$SkipBuild,
  [switch]$SkipDocs
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Drawing

$repo = Split-Path -Parent $PSScriptRoot
$web = Join-Path $repo "web\app"
if (-not $StoreDir) {
  $StoreDir = Join-Path (Split-Path -Parent $repo) "Samsung-TV-Store"
}
$assetsDir = Join-Path $StoreDir "assets"
New-Item -ItemType Directory -Force -Path $StoreDir, $assetsDir | Out-Null

$tizen = Join-Path $TizenStudio "tools\ide\bin\tizen.bat"
$sdb = Join-Path $TizenStudio "tools\sdb.exe"
$electron = Join-Path $web "node_modules\electron\dist\electron.exe"

Write-Host "=== 1. Building TV production bundle ===" -ForegroundColor Cyan
if (-not $SkipBuild) {
  Push-Location $web
  try {
    & npm.cmd run tv:build
    if ($LASTEXITCODE -ne 0) { throw "npm run tv:build failed." }
  } finally { Pop-Location }
}

$built = Join-Path $web "dist-tv"
if (-not (Test-Path (Join-Path $built "config.xml"))) {
  throw "dist-tv/config.xml not found. Run without -SkipBuild."
}

Write-Host "`n=== 2. Exporting UI Description PDF & live TV screenshots ===" -ForegroundColor Cyan
if (-not $SkipDocs -and (Test-Path $electron)) {
  $pdfHelper = Join-Path ([System.IO.Path]::GetTempPath()) ("mv-tv-store-docs-" + [guid]::NewGuid().ToString("N") + ".cjs")
  $uiHtml = Join-Path $StoreDir "MediaVerse-Samsung-TV-UI-Description.html"
  $uiPdf = Join-Path $StoreDir "MediaVerse-Samsung-TV-UI-Description.pdf"
  $distIndex = Join-Path $built "index.html"
  $helperCode = @'
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const uiHtml = process.argv[2];
const uiPdf = process.argv[3];
const distIndex = process.argv[4];
const assetsDir = process.argv[5];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (win, code) => win.webContents.executeJavaScript(code);
async function waitFor(win, expr, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await run(win, expr)) return;
    await wait(150);
  }
  throw new Error("Timed out waiting for " + label);
}
async function saveJpg(win, name) {
  await wait(450);
  let img = await win.webContents.capturePage();
  const sz = img.getSize();
  if (sz.width !== 1920 || sz.height !== 1080) {
    img = img.resize({ width: 1920, height: 1080, quality: "best" });
  }
  let q = 88;
  let jpg = img.toJPEG(q);
  while (jpg.length > 480 * 1024 && q > 55) { q -= 5; jpg = img.toJPEG(q); }
  fs.writeFileSync(path.join(assetsDir, name), jpg);
  console.log("Captured " + name + " (" + Math.round(jpg.length / 1024) + " KB)");
}

app.disableHardwareAcceleration();
app.on("window-all-closed", () => {}); // the TV window closes before the PDF is made; do not quit then
app.whenReady().then(async () => {
  try {
    // Capture extra live screenshots (Sources, Visualizer, Settings, Exit popup) & verify QA flows
    const tv = new BrowserWindow({
      width: 1920, height: 1080, useContentSize: true, show: false,
      webPreferences: { offscreen: true, contextIsolation: true, sandbox: true, autoplayPolicy: "no-user-gesture-required" }
    });
    tv.webContents.setAudioMuted(true);
    await tv.loadFile(distIndex);
    await waitFor(tv, "!document.querySelector('#who').hidden", 8000, "who");
    await run(tv, "document.querySelector('#who-skip').click(); true");
    await waitFor(tv, "!document.querySelector('#sources').hidden", 8000, "sources");
    await run(tv, "document.querySelector('#sources-demo').focus(); true");
    await saveJpg(tv, "screenshot-4-sources.jpg");

    await run(tv, "document.querySelector('#sources-demo').click(); true");
    await waitFor(tv, "!document.querySelector('#browse').hidden && document.querySelectorAll('.tile').length === 6", 8000, "sample albums");

    // Visualizer screenshot (Low Orbit, no lyrics) — wait past analyseSoon()'s 3 s head-start so bars animate
    await run(tv, "[...document.querySelectorAll('.tile')].find((t) => t.textContent.includes('Low Orbit')).click(); true");
    await waitFor(tv, "!!document.querySelector('.album-view')", 5000, "album view");
    await run(tv, "document.querySelector('.album-view button.f').click(); true");
    await waitFor(tv, "!document.querySelector('#playing').hidden", 6000, "now playing");
    await run(tv, "document.querySelector('#audio').currentTime = 8; true");
    await wait(4500);
    await saveJpg(tv, "screenshot-5-now-playing-visualizer.jpg");

    // Settings screenshot
    await run(tv, "document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, bubbles: true })); true");
    await waitFor(tv, "!document.querySelector('#browse').hidden", 5000, "browse");
    await run(tv, "document.querySelector('.tab[data-tab=\"settings\"]').click(); true");
    await waitFor(tv, "!!document.querySelector('.settings')", 5000, "settings");
    await saveJpg(tv, "screenshot-6-settings.jpg");

    // Exit confirmation popup check & screenshot
    await run(tv, "document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, bubbles: true })); true");
    await wait(200);
    await run(tv, "document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, repeat: true, bubbles: true })); true");
    await wait(150);
    const repeatIgnored = await run(tv, "document.querySelector('#exit-modal').hidden");
    if (!repeatIgnored) throw new Error("QA FAIL: long-press Return opened exit modal!");
    await run(tv, "document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, bubbles: true })); true");
    await waitFor(tv, "!document.querySelector('#exit-modal').hidden", 4000, "exit modal");
    await saveJpg(tv, "screenshot-7-exit-popup.jpg");
    tv.destroy();

    // Render UI Description HTML to PDF (landscape 16:9 presentation slides)
    if (fs.existsSync(uiHtml)) {
      const docWin = new BrowserWindow({ show: false, width: 1280, height: 720, webPreferences: { offscreen: true, sandbox: true } });
      await docWin.loadFile(uiHtml);
      await wait(600);
      const pdf = await docWin.webContents.printToPDF({
        printBackground: true,
        landscape: false,
        pageSize: { width: 13.333, height: 7.5 },
        margins: { top: 0, bottom: 0, left: 0, right: 0 }
      });
      fs.writeFileSync(uiPdf, pdf);
      console.log("Generated PDF: " + uiPdf + " (" + Math.round(pdf.length / 1024) + " KB)");
      docWin.destroy();
    }
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
'@
  Set-Content -Path $pdfHelper -Value $helperCode -Encoding UTF8
  $startedAt = Get-Date
  try {
    $proc = Start-Process -FilePath $electron -ArgumentList @($pdfHelper, $uiHtml, $uiPdf, $distIndex, $assetsDir) -Wait -PassThru
    if ($proc.ExitCode -ne 0) {
      Write-Warning "Electron screenshot/PDF helper exited with code $($proc.ExitCode). Continuing with packaging..."
    } elseif (-not (Test-Path $uiPdf) -or (Get-Item $uiPdf).LastWriteTime -lt $startedAt) {
      Write-Warning "The UI Description PDF was not exported: $uiPdf is missing or out of date."
    } else {
      Write-Host "Exported UI Description PDF: $uiPdf" -ForegroundColor Green
    }
  } finally {
    Remove-Item $pdfHelper -Force -ErrorAction SilentlyContinue
  }
}

Write-Host "`n=== 3. Resolving Tizen Studio certificate profile ===" -ForegroundColor Cyan
if (-not (Test-Path $tizen)) {
  throw "Tizen Studio CLI not found at $tizen. Install Tizen Studio or pass -TizenStudio <path>."
}

$profilesXml = Join-Path $TizenData "profile\profiles.xml"
$foundProfiles = @()
if (Test-Path $profilesXml) {
  [xml]$px = Get-Content $profilesXml
  $foundProfiles = @($px.profiles.profile | ForEach-Object { $_.name })
  Write-Host ("Available Tizen certificate profiles: " + ($foundProfiles -join ", "))
  if (-not $CertificateProfile) {
    if ($foundProfiles -contains "MediaVerseTV") { $CertificateProfile = "MediaVerseTV" }
    elseif ($foundProfiles.Count -gt 0) { $CertificateProfile = $foundProfiles[0] }
  }
}
if (-not $CertificateProfile) {
  throw "No Tizen certificate profile found in $profilesXml. Create a Samsung certificate profile in Tizen Studio Certificate Manager, or pass -CertificateProfile <name>."
}
Write-Host "Using certificate profile: $CertificateProfile" -ForegroundColor Green

Write-Host "`n=== 4. Packaging & signing MediaVerseStudio.wgt ===" -ForegroundColor Cyan
$stage = Join-Path ([System.IO.Path]::GetTempPath()) ("mediaverse-tv-store-" + [guid]::NewGuid().ToString("N"))
$pkgOut = Join-Path ([System.IO.Path]::GetTempPath()) ("mediaverse-tv-out-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $pkgOut | Out-Null
Copy-Item $built $stage -Recurse
try {
  & $tizen package -t wgt -s $CertificateProfile -o $pkgOut -- $stage
  if ($LASTEXITCODE -ne 0) { throw "tizen package failed with exit code $LASTEXITCODE." }
  $wgt = Get-ChildItem $pkgOut -Filter *.wgt | Select-Object -First 1
  if (-not $wgt) { throw "No .wgt file was generated." }
  $finalWgt = Join-Path $StoreDir "MediaVerseStudio.wgt"
  Copy-Item -Force $wgt.FullName $finalWgt
  $repoOut = Join-Path $repo "dist-tv-package"
  New-Item -ItemType Directory -Force -Path $repoOut | Out-Null
  Copy-Item -Force $wgt.FullName (Join-Path $repoOut "MediaVerseStudio.wgt")
  Write-Host "Signed package: $finalWgt ($([Math]::Round((Get-Item $finalWgt).Length / 1024.0, 1)) KB)" -ForegroundColor Green
} finally {
  Remove-Item $stage, $pkgOut -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "`n=== 5. Samsung Seller Office Pre-Test Verification ===" -ForegroundColor Cyan
$issues = @()
$zip = [System.IO.Compression.ZipFile]::OpenRead($finalWgt)
try {
  $names = $zip.Entries | ForEach-Object { $_.FullName }
  foreach ($req in @("config.xml", "index.html", "icon.png", "keep-awake.mp4", "author-signature.xml", "signature1.xml")) {
    if ($names -contains $req) {
      Write-Host "  [OK] WGT contains $req" -ForegroundColor Green
    } else {
      $issues += "Missing required WGT entry: $req"
    }
  }
  $cfgEntry = $zip.GetEntry("config.xml")
  if ($cfgEntry) {
    $sr = New-Object System.IO.StreamReader($cfgEntry.Open())
    try { [xml]$cfg = $sr.ReadToEnd() } finally { $sr.Dispose() }
    $appName = $cfg.widget.name
    $appVer  = $cfg.widget.version
    Write-Host "  [OK] config.xml <name>: $appName | version: $appVer" -ForegroundColor Green
    if ($appName -ne "MediaVerse Studio") { $issues += "config.xml <name> is '$appName' (expected 'MediaVerse Studio')" }
    if ($appVer -notmatch '^\d+\.\d+\.\d+$') { $issues += "config.xml version '$appVer' is not x.y.z" }
  }
} finally {
  $zip.Dispose()
}

# Verify Seller Office visual asset limits
$assetChecks = @(
  @{ File = "logo-foreground-1920x1080.png"; W = 1920; H = 1080; MaxKB = 300 },
  @{ File = "background-1920x1080.jpg";      W = 1920; H = 1080; MaxKB = 300 },
  @{ File = "icon-512x423.png";              W = 512;  H = 423;  MaxKB = 300 }
)
foreach ($c in $assetChecks) {
  $p = Join-Path $assetsDir $c.File
  if (-not (Test-Path $p)) { $issues += "Missing store asset: $($c.File)"; continue }
  $kb = [Math]::Round((Get-Item $p).Length / 1024.0, 1)
  $im = [System.Drawing.Image]::FromFile($p)
  try {
    if ($im.Width -ne $c.W -or $im.Height -ne $c.H) { $issues += "$($c.File) is $($im.Width)x$($im.Height), expected $($c.W)x$($c.H)" }
    elseif ($kb -gt $c.MaxKB) { $issues += "$($c.File) is $kb KB (max $($c.MaxKB) KB)" }
    else { Write-Host "  [OK] $($c.File): $($im.Width)x$($im.Height), $kb KB" -ForegroundColor Green }
  } finally { $im.Dispose() }
}

Get-ChildItem $assetsDir -Filter "screenshot-*.jpg" | ForEach-Object {
  $kb = [Math]::Round($_.Length / 1024.0, 1)
  $im = [System.Drawing.Image]::FromFile($_.FullName)
  try {
    if (($im.Width -ne 1920 -or $im.Height -ne 1080) -and ($im.Width -ne 1280 -or $im.Height -ne 720)) {
      $issues += "$($_.Name) is $($im.Width)x$($im.Height), expected 1920x1080 or 1280x720"
    } elseif ($kb -gt 500) {
      $issues += "$($_.Name) is $kb KB (max 500 KB)"
    } else {
      Write-Host "  [OK] $($_.Name): $($im.Width)x$($im.Height), $kb KB" -ForegroundColor Green
    }
  } finally { $im.Dispose() }
}

if ($issues.Count -gt 0) {
  Write-Host "`nPre-Test Verification FAILED:" -ForegroundColor Red
  $issues | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  exit 1
}

Write-Host "`nALL SAMSUNG SELLER OFFICE PRE-TEST CHECKS PASSED!" -ForegroundColor Green
Write-Host "Submission folder: $StoreDir"

if ($Install.Count -gt 0) {
  Write-Host "`n=== 6. Installing on local TV(s) ===" -ForegroundColor Cyan
  foreach ($tv in $Install) {
    Write-Host "Installing on $tv ..."
    & $sdb connect $tv | Write-Host
    & $tizen install -n $finalWgt -s "${tv}:26101"
    if ($LASTEXITCODE -ne 0) { Write-Warning "Install on $tv failed." }
  }
}
