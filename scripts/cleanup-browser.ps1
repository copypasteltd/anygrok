param([int]$OwnedPid,[string]$Profile)
$p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$OwnedPid) -ErrorAction SilentlyContinue
if($p -and $p.Name -eq 'msedge.exe' -and $p.CommandLine.Contains($Profile) -and $p.CommandLine.Contains('--headless=new')){ & taskkill.exe /PID $OwnedPid /T /F | Out-Null }
