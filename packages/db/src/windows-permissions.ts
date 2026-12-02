import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { StoreError } from './errors.js';
const execute = promisify(execFile);
/** Native ACLs, not ineffective POSIX chmod claims on Windows. No external install. */
export async function windowsPermissions(paths: string[], secureNewDirectory = false): Promise<void> {
    if (process.platform !== 'win32' || !paths.length)
        return;
    const input = Buffer.from(JSON.stringify(paths), 'utf8').toString('base64');
    const program = String.raw `$ErrorActionPreference = 'Stop'
$paths = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('INPUT')) | ConvertFrom-Json
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$trusted = @($user.Value, 'S-1-5-18', 'S-1-5-32-544')
foreach ($target in $paths) {
  if (SECURE) {
    $acl = New-Object System.Security.AccessControl.DirectorySecurity
    $acl.SetOwner($user)
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($sid in $trusted) {
      $identity = New-Object System.Security.Principal.SecurityIdentifier($sid)
      $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
      $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $target -AclObject $acl
  }
  $acl = Get-Acl -LiteralPath $target
  $owner = $acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
  if ($trusted -notcontains $owner) { throw 'Unsafe owner' }
  foreach ($rule in $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])) {
    if ($rule.AccessControlType -eq 'Allow' -and $trusted -notcontains $rule.IdentityReference.Value -and ([int]$rule.FileSystemRights -band 2097151) -ne 0) { throw 'Untrusted access' }
  }
}
[Console]::Write('PRIVATE')
`.replace('INPUT', input).replace('SECURE', secureNewDirectory ? '$true' : '$false');
    try {
        const result = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(program, 'utf16le').toString('base64')], { windowsHide: true, timeout: 10000, maxBuffer: 8192 });
        if (result.stdout.trim() !== 'PRIVATE')
            throw new Error('ACL result');
    }
    catch {
        throw new StoreError('UNSAFE_PERMISSIONS', 'Windows runtime ACL must grant access only to its owner, SYSTEM and local Administrators; explicit private directory setup is required.');
    }
}

