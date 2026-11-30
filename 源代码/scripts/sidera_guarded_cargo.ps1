param(
  [Parameter(Mandatory)]
  [ValidateSet('ResearchScopeTests', 'AgentEvidenceLifecycleTests', 'InstitutionAgentTests', 'DocumentAgentTests', 'DocumentDerivedTests', 'DocumentEvidenceTests', 'ProjectEvidenceTests', 'WhuRecordNavigationTests', 'WhuStructuredDiscoveryTests', 'InstitutionSearchTests', 'ResearchSearchTests', 'SingleFullTextTests', 'PaperLookupTests', 'DocumentStoreTests', 'ImportReviewTests', 'ImportCommitTests', 'DocumentProtocolTests', 'DevelopmentBuild', 'DevelopmentBuildLowMemory')]
  [string] $Action
)

$ErrorActionPreference = 'Stop'
$workspaceDirectory = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$cargoExecutable = (Get-Command cargo.exe -ErrorAction Stop).Source
$minimumAvailableMiB = 2048
$coreNavigationTests = @('InstitutionAgentTests', 'DocumentAgentTests', 'DocumentDerivedTests', 'DocumentEvidenceTests', 'WhuRecordNavigationTests', 'WhuStructuredDiscoveryTests', 'InstitutionSearchTests', 'ResearchSearchTests', 'SingleFullTextTests', 'PaperLookupTests', 'DocumentStoreTests', 'ImportReviewTests', 'ImportCommitTests', 'DocumentProtocolTests')
$cargoJobCount = if ($Action -in @('DevelopmentBuildLowMemory', 'AgentEvidenceLifecycleTests', 'ProjectEvidenceTests') -or $Action -in $coreNavigationTests) { 1 } else { 2 }
$initialAvailableMiB = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024
# No 4/6 GiB admission threshold: the user removed fixed development-start
# gates. Keep only the existing emergency stop, including before adding load.
if ($initialAvailableMiB -lt $minimumAvailableMiB) {
  throw 'RESOURCE_STOP: below the existing 2 GiB emergency stop line; no new load started'
}
$otherCompilers = @(Get-Process -Name cargo,rustc -ErrorAction SilentlyContinue)
if ($otherCompilers.Count -gt 0) {
  throw 'RESOURCE_GUARD: another Cargo/Rust compiler is active; no parallel build started'
}

$diagnosticDirectory = Join-Path $workspaceDirectory '.diagnostics/agent-research-workspace-r1'
New-Item -ItemType Directory -Path $diagnosticDirectory -Force | Out-Null
$logLabel = '{0}-{1}' -f $Action, (Get-Date -Format 'yyyyMMdd-HHmmss')
$outputLog = Join-Path $diagnosticDirectory ($logLabel + '.stdout.log')
$errorLog = Join-Path $diagnosticDirectory ($logLabel + '.stderr.log')
$cargoArguments = if ($Action -eq 'ResearchScopeTests') {
  @('test', '--manifest-path', 'src-tauri/Cargo.toml', '--offline', '-p',
    'sidera-conversation-store-test-harness', 'research_scope', '-j', '2', '--', '--nocapture')
} elseif ($Action -eq 'AgentEvidenceLifecycleTests') {
  @('test', '--manifest-path', 'src-tauri/Cargo.toml', '--offline', '-p',
    'sidera-conversation-store-test-harness', '-j', '1', '--', '--test-threads=1')
} elseif ($Action -eq 'ProjectEvidenceTests') {
  @('test', '--manifest-path', 'src-tauri/Cargo.toml', '--offline', '-p',
    'research-hotspots-core', '--lib', 'project_evidence_tests', '-j', '1', '--', '--test-threads=1')
} elseif ($Action -in $coreNavigationTests) {
  $testFilter = switch ($Action) {
    'InstitutionAgentTests' { 'institution_agent::tests' }
    'DocumentAgentTests' { 'document_agent::tests' }
    'DocumentDerivedTests' { 'document_derived::tests' }
    'DocumentEvidenceTests' { 'document_evidence::tests' }
    'WhuRecordNavigationTests' { 'whu_record_navigation' }
    'WhuStructuredDiscoveryTests' { 'whu_structured_discovery' }
    'InstitutionSearchTests' { 'institution_search::tests' }
    'ResearchSearchTests' { 'research_search::tests' }
    'SingleFullTextTests' { 'single_acquisition' }
    'PaperLookupTests' { 'paper_lookup::tests' }
    'DocumentStoreTests' { 'document_store::tests' }
    'ImportReviewTests' { 'import_review::tests' }
    'ImportCommitTests' { 'import_commit::tests' }
    'DocumentProtocolTests' { 'document_protocol::tests' }
  }
  @('test', '--manifest-path', 'src-tauri/Cargo.toml', '--offline', '-p',
    'research-hotspots-core', '--lib', $testFilter, '-j', '1', '--', '--test-threads=1')
} elseif ($Action -eq 'DevelopmentBuildLowMemory') {
  # Command-line package override only: keep dependency caches, development
  # assertions and persistent Cargo configuration unchanged.
  @('build', '--manifest-path', 'src-tauri/Cargo.toml', '--offline',
    '--bin', 'research-hotspots-desktop', '--config',
    'profile.dev.package.research-hotspots-desktop.debug=0', '-j', '1')
} else {
  @('build', '--manifest-path', 'src-tauri/Cargo.toml', '--offline',
    '--bin', 'research-hotspots-desktop', '-j', '2')
}
$env:CARGO_BUILD_JOBS = [string] $cargoJobCount
$cargoProcess = Start-Process -FilePath $cargoExecutable -ArgumentList $cargoArguments `
  -WorkingDirectory $workspaceDirectory -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput $outputLog -RedirectStandardError $errorLog
$startedAt = Get-Date
$lowestAvailableMiB = $initialAvailableMiB
$lastReportAt = $startedAt
$stoppedForMemory = $false
Write-Output ([pscustomobject]@{
  Action = $Action; CargoPid = $cargoProcess.Id; Jobs = $cargoJobCount; Offline = $true
  AvailableGiB = [math]::Round($initialAvailableMiB / 1024, 2)
} | ConvertTo-Json -Compress)

while (-not $cargoProcess.HasExited) {
  $availableMiB = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024
  $lowestAvailableMiB = [math]::Min($lowestAvailableMiB, $availableMiB)
  if ($availableMiB -lt $minimumAvailableMiB) {
    $stoppedForMemory = $true
    # Stop only the process tree created by this invocation. Never select by
    # executable name or terminate unrelated compilers/apps.
    $processInventory = @(Get-CimInstance Win32_Process)
    $ownedIds = [System.Collections.Generic.HashSet[int]]::new()
    [void] $ownedIds.Add($cargoProcess.Id)
    do {
      $addedChild = $false
      foreach ($candidate in $processInventory) {
        if ($ownedIds.Contains([int] $candidate.ParentProcessId) `
          -and $candidate.CreationDate -ge $cargoProcess.StartTime `
          -and $ownedIds.Add([int] $candidate.ProcessId)) { $addedChild = $true }
      }
    } while ($addedChild)
    foreach ($ownedId in $ownedIds) {
      $ownedProcess = Get-Process -Id $ownedId -ErrorAction SilentlyContinue
      if ($ownedProcess -and $ownedProcess.StartTime -ge $cargoProcess.StartTime) {
        Stop-Process -InputObject $ownedProcess -ErrorAction SilentlyContinue
      }
    }
    Write-Output 'RESOURCE_GUARD: stopped this Cargo invocation below 2 GiB available'
    break
  }
  if (((Get-Date) - $lastReportAt).TotalSeconds -ge 15) {
    Write-Output ([pscustomobject]@{
      Action = $Action; ElapsedSeconds = [math]::Round(((Get-Date) - $startedAt).TotalSeconds)
      AvailableGiB = [math]::Round($availableMiB / 1024, 2)
    } | ConvertTo-Json -Compress)
    Get-Content -LiteralPath $errorLog -Tail 2 -ErrorAction SilentlyContinue
    $lastReportAt = Get-Date
  }
  [void] $cargoProcess.WaitForExit(1000)
}
$cargoProcess.WaitForExit()
$cargoProcess.Refresh()
Get-Content -LiteralPath $outputLog -Tail 80
Get-Content -LiteralPath $errorLog -Tail 80
Write-Output ([pscustomobject]@{
  Action = $Action; ExitCode = $cargoProcess.ExitCode; StoppedForMemory = $stoppedForMemory
  ElapsedSeconds = [math]::Round(((Get-Date) - $startedAt).TotalSeconds, 2)
  LowestAvailableGiB = [math]::Round($lowestAvailableMiB / 1024, 2)
  Logs = @(".diagnostics/agent-research-workspace-r1/$logLabel.stdout.log",
    ".diagnostics/agent-research-workspace-r1/$logLabel.stderr.log")
} | ConvertTo-Json -Compress)
if ($stoppedForMemory) { exit 197 }
exit $cargoProcess.ExitCode
