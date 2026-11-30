$ErrorActionPreference = 'Stop'
$guardPath = Join-Path $PSScriptRoot 'sidera_guarded_cargo.ps1'
$parseTokens = $null
$parseErrors = $null
$guardAst = [System.Management.Automation.Language.Parser]::ParseFile($guardPath, [ref]$parseTokens, [ref]$parseErrors)
if ($parseErrors.Count -ne 0) { throw 'Production development helper has syntax errors' }
$actions = @($guardAst.ParamBlock.Parameters[0].Attributes |
  Where-Object { $_.TypeName.Name -eq 'ValidateSet' } |
  ForEach-Object { $_.PositionalArguments.Value })
if ($actions.Count -ne 19) { throw 'Review the changed production action set before running this fixture' }

# Run the actual production script up to its process-start boundary. All
# system/resource/process-creation effects below are deterministic fixtures;
# no Cargo, compiler, desktop, filesystem write or real process stop occurs.
$global:sideraPolicyFixture = @{}
function Get-Command {
  param([string]$Name, $ErrorAction)
  if ($Name -ne 'cargo.exe') { throw 'Unexpected command discovery in fixture' }
  [pscustomobject]@{ Source = 'fixture-cargo-never-launched.exe' }
}
function Get-CimInstance {
  param([string]$ClassName)
  if ($ClassName -ne 'Win32_OperatingSystem') { throw 'Unexpected resource query in fixture' }
  [pscustomobject]@{ FreePhysicalMemory = $global:sideraPolicyFixture.AvailableMiB * 1024 }
}
function Get-Process {
  param([string[]]$Name, $ErrorAction)
  if ($global:sideraPolicyFixture.OtherCompiler) { [pscustomobject]@{ Id = 123; ProcessName = 'fixture-existing-cargo' } }
}
function New-Item { }
function Start-Process {
  param($FilePath, [string[]]$ArgumentList, $WorkingDirectory, $WindowStyle,
    [switch]$PassThru, $RedirectStandardOutput, $RedirectStandardError)
  $global:sideraPolicyFixture.StartCalls++
  $global:sideraPolicyFixture.Arguments = $ArgumentList
  throw 'FIXTURE_PROCESS_START_BOUNDARY'
}

$checks = [System.Collections.Generic.List[object]]::new()
function Test-ProductionBoundary {
  param([string]$Action, [double]$AvailableMiB, [bool]$OtherCompiler, [string]$Expected)
  $global:sideraPolicyFixture = @{
    AvailableMiB = $AvailableMiB; OtherCompiler = $OtherCompiler
    StartCalls = 0; Arguments = @()
  }
  $message = ''
  try { & $guardPath -Action $Action }
  catch { $message = $_.Exception.Message }
  $result = if ($message -eq 'FIXTURE_PROCESS_START_BOUNDARY') { 'START_BOUNDARY' }
    elseif ($message -like 'RESOURCE_STOP:*') { 'EMERGENCY_STOP' }
    elseif ($message -like 'RESOURCE_GUARD: another Cargo*') { 'EXISTING_COMPILER' }
    else { 'UNEXPECTED: ' + $message }
  $passed = $result -eq $Expected -and $global:sideraPolicyFixture.StartCalls -eq [int]($Expected -eq 'START_BOUNDARY')
  if ($Expected -eq 'START_BOUNDARY') {
    $passed = $passed -and $global:sideraPolicyFixture.Arguments -contains '--offline'
  }
  $checks.Add([pscustomobject]@{
    Action = $Action; AvailableMiB = $AvailableMiB; OtherCompiler = $OtherCompiler
    Expected = $Expected; Actual = $result; Passed = $passed
  })
}

foreach ($action in $actions) {
  Test-ProductionBoundary $action 3072 $false 'START_BOUNDARY'
}
Test-ProductionBoundary 'DevelopmentBuild' 2048 $false 'START_BOUNDARY'
Test-ProductionBoundary 'DevelopmentBuild' 2047 $false 'EMERGENCY_STOP'
Test-ProductionBoundary 'AgentEvidenceLifecycleTests' 2047 $false 'EMERGENCY_STOP'
Test-ProductionBoundary 'DevelopmentBuild' 3072 $true 'EXISTING_COMPILER'
$failed = @($checks | Where-Object { -not $_.Passed })
[pscustomobject]@{
  Audit = 'sidera-development-resource-policy-v1'
  Status = $(if ($failed.Count -eq 0) { 'PASS' } else { 'FAIL' })
  Checks = $checks.Count; Failed = $failed.Count; Results = @($checks)
  ActualCargoOrDesktopProcessesStarted = 0
  ActualProcessesStopped = 0
  ProductionExecution = 'Actual helper executed with resource and process-boundary fixtures; compilation and runtime stop loop not executed'
} | ConvertTo-Json -Depth 6
if ($failed.Count -ne 0) { exit 1 }
