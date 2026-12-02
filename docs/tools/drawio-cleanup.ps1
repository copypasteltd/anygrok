$ErrorActionPreference = 'Stop'
$all = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'")
$owned = @($all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('docs\diagrams\drawio\.profiles') })
$before = @($owned | ForEach-Object { @{ pid=$_.ProcessId; parent=$_.ParentProcessId; name=$_.Name; ownership='exact drawio docs profile marker' } })
$actions = @()
foreach ($p in $owned) {
  $result = & taskkill.exe /PID $p.ProcessId /T /F 2>&1
  $actions += @{ pid=$p.ProcessId; exit=$LASTEXITCODE; output=($result -join "`n") }
}
$remaining = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('docs\diagrams\drawio\.profiles') } | ForEach-Object { @{pid=$_.ProcessId; name=$_.Name} })
@{ before=$before; actions=$actions; remaining=$remaining; scope='Only drawio-owned profiles; user and parent profiles untouched' } | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 'D:\dev\copypaste\anygrok\docs\qa\drawio-browser-cleanup.json'
@{ matched=$before.Count; remaining=$remaining.Count } | ConvertTo-Json
