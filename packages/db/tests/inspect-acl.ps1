$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetTempPath()
$acl = Get-Acl -LiteralPath $root
[PSCustomObject]@{
  Current = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  Owner = $acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
  Rules = @($acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) | ForEach-Object { [PSCustomObject]@{ Sid = $_.IdentityReference.Value; Allow = ($_.AccessControlType -eq 'Allow'); Rights = [int]$_.FileSystemRights } })
} | ConvertTo-Json -Depth 5 -Compress
