'use strict';

// Builds the Windows update helper. The helper must not be a child of Electron:
// quitting the app kills that process tree before the copy or relaunch can run.

const fs = require('fs');
const path = require('path');

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

function findInstallRoot(dir, exeName, depth) {
  if (!dir || depth > 6) return null;
  let names;
  try { names = fs.readdirSync(dir); } catch (e) { return null; }
  const want = String(exeName || '').toLowerCase();
  const hasWantedExe = want && names.some(n => n.toLowerCase() === want);
  const hasResources = names.some(n => n.toLowerCase() === 'resources');
  const hasAnyExe = names.some(n => n.toLowerCase().endsWith('.exe'));
  if (hasWantedExe) return dir;
  if (!want && hasAnyExe && hasResources) return dir;
  for (const name of names) {
    const child = path.join(dir, name);
    let st;
    try { st = fs.statSync(child); } catch (e) { continue; }
    if (!st.isDirectory()) continue;
    const hit = findInstallRoot(child, exeName, (depth || 0) + 1);
    if (hit) return hit;
  }
  if (hasAnyExe && hasResources) return dir;
  return null;
}

function buildHelperScript(opts) {
  const appPid = Number(opts.appPid);
  const src = psQuote(opts.sourceDir);
  const dest = psQuote(opts.destDir);
  const exeName = psQuote(opts.exeName);
  const logPath = psQuote(opts.logPath);
  const resultPath = psQuote(opts.resultPath);
  return [
    "$ErrorActionPreference = 'Continue'",
    '$targetPid = ' + appPid,
    '$src = ' + src,
    '$dest = ' + dest,
    '$exeName = ' + exeName,
    '$logPath = ' + logPath,
    '$resultPath = ' + resultPath,
    'function Write-Log([string]$m) {',
    "  $line = (Get-Date -Format o) + ' ' + $m",
    '  $dir = Split-Path -Parent $logPath',
    '  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }',
    '  Add-Content -LiteralPath $logPath -Value $line -Encoding utf8',
    '}',
    'function Test-PidAlive($procId) {',
    '  try {',
    '    $n = 0',
    '    if (-not [int]::TryParse([string]$procId, [ref]$n)) { return $false }',
    '    if ($n -le 0) { return $false }',
    '    return $null -ne (Get-Process -Id $n -ErrorAction Stop)',
    '  } catch { return $false }',
    '}',
    'function Write-Result([bool]$ok, [string]$message) {',
    '  $json = @{ ok = $ok; message = $message; at = (Get-Date -Format o) } | ConvertTo-Json -Compress',
    '  $utf8 = New-Object System.Text.UTF8Encoding $false',
    '  [System.IO.File]::WriteAllText($resultPath, $json, $utf8)',
    '}',
    'function Start-App([string]$why) {',
    '  $exePath = Join-Path $dest $exeName',
    '  Write-Log ("relaunch " + $why + " " + $exePath)',
    '  if (-not (Test-Path -LiteralPath $exePath)) { Write-Log "relaunch skipped, exe missing"; return }',
    '  $bat = Join-Path $env:TEMP ("roster-relaunch-" + $targetPid + ".cmd")',
    '  Set-Content -LiteralPath $bat -Value "@echo off`r`nstart `"`" `"$exePath`"`r`n" -Encoding ASCII',
    '  & cmd.exe /d /c $bat',
    '  Write-Log ("relaunch command issued " + $bat)',
    '}',
    'try {',
    '  Write-Log ("helper start waiting for pid " + $targetPid)',
    '  Write-Log ("source " + $src)',
    '  Write-Log ("dest " + $dest)',
    '  $deadline = (Get-Date).AddMinutes(3)',
    '  while (Test-PidAlive $targetPid) {',
    '    if ((Get-Date) -gt $deadline) { throw "timed out waiting for pid $targetPid" }',
    '    Start-Sleep -Milliseconds 400',
    '  }',
    '  Write-Log "app process gone"',
    '  Start-Sleep -Seconds 1',
    '  $exePath = Join-Path $dest $exeName',
    '  if (Test-Path -LiteralPath $exePath) {',
    '    for ($i = 0; $i -lt 40; $i++) {',
    '      try {',
    '        $stream = [System.IO.File]::Open($exePath, "Open", "ReadWrite", "None")',
    '        $stream.Close()',
    '        Write-Log "exe lock released"',
    '        break',
    '      } catch {',
    '        Start-Sleep -Milliseconds 500',
    '      }',
    '    }',
    '  }',
    '  $srcExe = Join-Path $src $exeName',
    '  if (-not (Test-Path -LiteralPath $srcExe)) { throw ("source folder has no " + $exeName + " at " + $src) }',
    '  $copied = $false',
    '  $code = 16',
    '  for ($attempt = 1; $attempt -le 8; $attempt++) {',
    '    Write-Log ("robocopy attempt " + $attempt)',
    '    & robocopy.exe $src $dest /E /R:5 /W:2 /NFL /NDL /NJH /NJS /NP',
    '    $code = $LASTEXITCODE',
    '    Write-Log ("robocopy exit " + $code)',
    '    if ($code -lt 8) { $copied = $true; break }',
    '    Start-Sleep -Seconds 2',
    '  }',
    '  if (-not $copied) {',
    '    Write-Result $false ("copy failed, robocopy exit " + $code)',
    '    Write-Log "copy failed, relaunching the existing app"',
    '    Start-App "after copy failure"',
    '    exit 1',
    '  }',
    '  Write-Result $true "files copied"',
    '  Write-Log "copy ok"',
    '  Start-App "after copy"',
    '  Write-Log "helper done"',
    '} catch {',
    '  $msg = $_.Exception.Message',
    '  Write-Log ("error " + $msg)',
    '  try { Write-Result $false $msg } catch { }',
    '  Start-App "after error"',
    '  exit 1',
    '}'
  ].join('\r\n');
}

// Launch a process that is not a child of this app. WMI Create returns only
// after that process exists, so the caller can then quit safely.
function wmiLaunchCommand(scriptPath) {
  const inner = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + String(scriptPath).replace(/"/g, '') + '"';
  const command = [
    "$ErrorActionPreference = 'Stop'",
    '$cmd = ' + psQuote(inner),
    '$created = Invoke-WmiMethod -Class Win32_Process -Name Create -ArgumentList $cmd',
    'if (-not $created -or $created.ReturnValue -ne 0) { throw "wmi create failed" }',
    'exit 0'
  ].join('; ');
  return {
    file: 'powershell.exe',
    args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command]
  };
}

module.exports = { psQuote, findInstallRoot, buildHelperScript, wmiLaunchCommand };
