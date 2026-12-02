$ErrorActionPreference='Stop'
Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'node|schema-engine|query-engine' -and $_.CommandLine -match 'prisma|schema-engine' } | ForEach-Object { [pscustomobject]@{Pid=$_.ProcessId;ParentPid=$_.ParentProcessId;Name=$_.Name;Created=$_.CreationDate;Command=$_.CommandLine} } | ConvertTo-Json -Compress
