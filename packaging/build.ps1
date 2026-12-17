# Windows build host. Run after building the Next.js export with build.bat.
param([switch]$WindowsOnly)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    function Invoke-RelayBuildCommand([string]$Tool, [string[]]$Arguments) {
        & $Tool @Arguments
        if ($LASTEXITCODE -ne 0) { throw "Build failed in $Tool ($LASTEXITCODE)" }
    }
    $work = Join-Path (Get-Location) '.local/release'
    New-Item -ItemType Directory -Force -Path $work | Out-Null
    if (-not (Test-Path 'frontend/out/index.html')) { throw 'Run build.bat first.' }
    $uv = if (Test-Path '.local/tools/bin/uv.exe') { '.local/tools/bin/uv.exe' } else { 'uv' }
    Get-Command $uv, go, python | Out-Null
    $wix = Join-Path $work 'wix3.zip'
    if (-not (Test-Path $wix)) {
        Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip' -OutFile $wix
    }
    if ((Get-FileHash $wix).Hash -ne '6AC824E1642D6F7277D0ED7EA09411A508F6116BA6FAE0AA5F2C7DAA2FF43D31') {
        throw 'WiX checksum mismatch'
    }
    Expand-Archive -LiteralPath $wix -DestinationPath (Join-Path $work 'wix3') -Force
    Invoke-RelayBuildCommand node @('packaging/icons.cjs')
    Invoke-RelayBuildCommand python @('package.py')
    Invoke-RelayBuildCommand python @('packaging/windows.py')
    if ($WindowsOnly) { return }
    $signer = 'apple-codesign-0.29.0-x86_64-pc-windows-msvc'
    $archive = Join-Path $work "$signer.zip"
    if (-not (Test-Path $archive)) {
        Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/0.29.0/$signer.zip" -OutFile $archive
    }
    if ((Get-FileHash $archive).Hash -ne '54BB500E2DA7A8DE02FCAE0F331D1CAC6E6D7173B4281042FF9C528BA3159AAA') {
        throw 'rcodesign checksum mismatch'
    }
    Expand-Archive -LiteralPath $archive -DestinationPath $work -Force
    Invoke-RelayBuildCommand python @('packaging/macos.py','--uv',$uv,'--rcodesign',"$work/$signer/rcodesign.exe")
    Invoke-RelayBuildCommand python @('packaging/checksums.py')
    Get-Content dist/downloads/SHA256SUMS.txt
} finally {
    Pop-Location
}