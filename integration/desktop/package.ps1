param([Parameter(Mandatory)][string]$Revision)
$ErrorActionPreference = 'Stop'
if ($Revision -notmatch '^[0-9a-f]{40}$') { throw 'Expected a full Git revision' }
$package = (Resolve-Path package).Path
Copy-Item target/x86_64-pc-windows-msvc/release/stremio-shell-ng.exe package/HelloView.exe
Copy-Item libmpv-2.dll, server.js, LICENSE.md package/
Copy-Item bin/* package/ -Recurse
Copy-Item integration/desktop/local-ui.cjs package/helloview-local-ui.cjs
Copy-Item docs/HELLOVIEW-5.0.md package/LEGGIMI.md
Copy-Item docs/THIRD-PARTY.md package/
Set-Content package/SHELL-SOURCE.txt "https://github.com/Animenio/stremio-shell-ng/tree/$Revision" -Encoding ascii
if ((& ./package/stremio-runtime.exe -v) -ne 'v18.12.1') { throw 'Check bundled runtime and license' }
Invoke-WebRequest -Uri https://raw.githubusercontent.com/nodejs/node/v18.12.1/LICENSE -OutFile package/NODE-LICENSE.txt
& ./package/ffmpeg.exe -L 2>&1 | Out-File package/FFMPEG-LICENSE.txt -Encoding utf8
if ($LASTEXITCODE -ne 0) { throw 'FFmpeg dependency check failed' }
& ./package/ffprobe.exe -version | Select-Object -First 1
if ($LASTEXITCODE -ne 0) { throw 'ffprobe dependency check failed' }
$hashes = Get-ChildItem package -Recurse -File -Force | Sort-Object FullName | ForEach-Object {
    $relative = $_.FullName.Substring($package.Length + 1)
    if ($relative -ne 'SHA256SUMS.txt') {
        "$((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLower())  $relative"
    }
}
Set-Content package/SHA256SUMS.txt $hashes -Encoding utf8
New-Item -ItemType Directory -Force dist | Out-Null
$zip = Join-Path $PWD 'dist/HelloView-5.0-Windows-x64.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($package, $zip)
$clean = Join-Path $env:RUNNER_TEMP ('HelloView clean ' + [guid]::NewGuid())
[IO.Compression.ZipFile]::ExtractToDirectory($zip, $clean)
foreach ($line in (Get-Content "$clean/SHA256SUMS.txt")) {
    $expected, $relative = $line -split '  ', 2
    if ((Get-FileHash -LiteralPath (Join-Path $clean $relative) -Algorithm SHA256).Hash -ne $expected) {
        throw "Invalid checksum for $relative"
    }
}
Write-Output "Verified $($hashes.Count) extracted files"
node integration/desktop/check-server.mjs "$clean"
if ($LASTEXITCODE -ne 0) { throw 'Server CORS regression' }
& "$PSScriptRoot/smoke.ps1" -Directory $clean
& "$PSScriptRoot/smoke.ps1" -Directory $clean
& "$PSScriptRoot/smoke.ps1" -Directory $clean -Conflict
$compiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (Test-Path -LiteralPath $compiler) {
    & $compiler /Qp setup/HelloView.iss
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup compilation failed' }
    $destination = Join-Path $env:RUNNER_TEMP ('HelloView installed ' + [guid]::NewGuid())
    $install = Start-Process -FilePath "$PWD/dist/HelloView-5.0-Setup-x64.exe" -WindowStyle Hidden -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR=`"$destination`"" -Wait -PassThru
    if ($install.ExitCode -ne 0) { throw 'Installer failed' }
    & "$PSScriptRoot/smoke.ps1" -Directory $destination
} else { Write-Warning 'Inno Setup unavailable, portable only' }
$artifacts = Get-ChildItem dist -File -Include '*.exe','*.zip' -Recurse
$artifacts | ForEach-Object {
    "$((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLower())  $($_.Name)"
} | Tee-Object -FilePath dist/SHA256SUMS.txt
