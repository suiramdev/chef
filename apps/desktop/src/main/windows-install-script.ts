export const windowsInstallScript = String.raw`
$ErrorActionPreference = 'Stop'
$parent = [int]$env:CHEF_UPDATE_PID
$app = $env:CHEF_UPDATE_APP
$new = Join-Path $env:CHEF_UPDATE_STAGING 'new'
$old = Join-Path $env:CHEF_UPDATE_STAGING 'old'
$executable = $env:CHEF_UPDATE_EXECUTABLE
$arguments = $env:CHEF_UPDATE_ARGUMENTS
$failureFile = $env:CHEF_UPDATE_FAILURE_FILE
$failure = $env:CHEF_UPDATE_FAILURE
Get-ChildItem Env: | Where-Object { $_.Name -match '^CHEF_(UPDATE_(PID|APP|STAGING|EXECUTABLE|ARGUMENTS|FAILURE|FAILURE_FILE)|BACKGROUND_\d+)$' } | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }

function Move-Entry([string]$from, [string]$to) {
  for ($attempt = 1; ; $attempt++) {
    try {
      [System.IO.Directory]::Move($from, $to)
      return
    } catch {
      if ($attempt -ge 40) { throw }
      Start-Sleep -Milliseconds 500
    }
  }
}

Wait-Process -Id $parent -Timeout 60 -ErrorAction SilentlyContinue
$replaced = New-Object System.Collections.ArrayList

try {
  foreach ($entry in @(Get-ChildItem -LiteralPath $new -Force)) {
    $target = Join-Path $app $entry.Name
    $kept = Join-Path $old $entry.Name
    if (Test-Path -LiteralPath $target) { Move-Entry $target $kept }
    [void]$replaced.Add(@{ Target = $target; Kept = $kept; New = $entry.FullName })
    Move-Entry $entry.FullName $target
  }
} catch {
  [System.IO.File]::WriteAllText($failureFile, $failure)
  for ($index = $replaced.Count - 1; $index -ge 0; $index--) {
    $step = $replaced[$index]
    if (Test-Path -LiteralPath $step.Target) { Move-Entry $step.Target $step.New }
    if (Test-Path -LiteralPath $step.Kept) { Move-Entry $step.Kept $step.Target }
  }
} finally {
  $start = @{ FilePath = $executable; WorkingDirectory = $app }
  if ($arguments) { $start.ArgumentList = $arguments }
  Start-Process @start
}
`;
