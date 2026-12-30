param([Parameter(Mandatory)][string]$Directory, [switch]$Conflict)
$ErrorActionPreference = 'Stop'
$directory = (Resolve-Path -LiteralPath $Directory).Path
$exe = Join-Path $directory 'HelloView.exe'
foreach ($file in 'HelloView.exe','server.js','libmpv-2.dll','stremio-runtime.exe','ffmpeg.exe','ffprobe.exe','web/index.html','helloview-local-ui.cjs') {
    if (!(Test-Path -LiteralPath (Join-Path $directory $file) -PathType Leaf)) { throw "Missing $file" }
}
$logs = Join-Path ([IO.Path]::GetTempPath()) ('HV-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $logs | Out-Null
$stderr = Join-Path $logs 'stderr.log'
$stdout = Join-Path $logs 'stdout.log'
$p = $null
if ($Conflict) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,11470)
    $listener.ExclusiveAddressUse = $true
    $listener.Start()
}
try {
    $p = Start-Process -FilePath $exe -ArgumentList '--helloview-desktop --helloview-desktop-smoke --no-splash' -WindowStyle Hidden -WorkingDirectory $logs -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    if (!$p.WaitForExit(150000)) { throw 'Desktop startup timed out' }
    $p.WaitForExit()
    if ($p.ExitCode -ne 0) { throw "Desktop startup failed ($($p.ExitCode))" }
    foreach ($marker in 'IPC handshake, local server = true','app-ready received','WebView2 GET /settings status=200 json=true schema=true','Core settings = Ready, selected local server matches = true','HELLOVIEW_DESKTOP_SMOKE_PASS') {
        if (!(Select-String -LiteralPath $stderr -SimpleMatch $marker -Quiet)) { throw "Missing $marker" }
    }
} finally {
    if ($Conflict) { $listener.Stop() }
    if ($p -and !$p.HasExited) { $p.Kill($true); $p.WaitForExit() }
    # Never publish unfiltered upstream runtime output.
    Get-Content $stderr | Where-Object { $_ -match '^(Desktop smoke:|HELLOVIEW_DESKTOP_SMOKE_PASS)' }
}
foreach ($port in 11479,11470,11471) {
    for ($i=0; $i -lt 30; $i++) {
        $client = [Net.Sockets.TcpClient]::new()
        try { $client.Connect('127.0.0.1',$port) } catch { break } finally { $client.Dispose() }
        Start-Sleep -Milliseconds 200
    }
    if ($i -eq 30) { throw "Listener still open on $port" }
}
