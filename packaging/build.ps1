# Windows build host. Run after building the Next.js export with build.bat.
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
    $deps = Join-Path $work 'requirements-mac.txt'
    Get-Content requirements.txt | Where-Object {$_ -notlike 'pythonnet*'} | Set-Content -Encoding ascii $deps
    Add-Content -Encoding ascii -Path $deps -Value @('pyobjc-core==13.1','bottle==0.13.5','proxy-tools==0.1.0')
    foreach ($arch in 'aarch64','x86_64') {
        Invoke-RelayBuildCommand $uv @('pip','install','--only-binary=:all:','--python-version','3.13',
            '--find-links','.local/wheels','--python-platform',"$arch-apple-darwin",
            '--target',"$work/$arch/site",'-r',$deps)
    }
    Invoke-RelayBuildCommand python @('packaging/macos.py')
    Invoke-RelayBuildCommand python @('packaging/checksums.py')
    Get-Content dist/downloads/SHA256SUMS.txt
} finally {
    Pop-Location
}