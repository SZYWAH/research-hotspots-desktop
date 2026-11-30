param([Parameter(Mandatory)][string] $Root)
$ErrorActionPreference = 'Stop'
# Create only a new, explicitly named root. Never copy a profile or credential.
if (-not [System.IO.Path]::IsPathFullyQualified($Root)) { throw 'Acceptance root must be absolute.' }
if (Test-Path -LiteralPath $Root) { throw 'Root already exists; do not overwrite or reuse unknown contents.' }
$parent = Split-Path -Parent $Root
if (-not (Test-Path -LiteralPath $parent -PathType Container)) { throw 'Parent must already exist.' }
$directory = New-Item -ItemType Directory -Path $Root
New-Item -ItemType File -Path (Join-Path $directory.FullName '.sidera-dev-acceptance') -Value 'sidera-dev-acceptance-v1' | Out-Null
foreach ($letter in @('a', 'b')) {
  $library = New-Item -ItemType Directory -Path (Join-Path $directory.FullName ('library-' + $letter))
  New-Item -ItemType File -Path (Join-Path $library.FullName '.sidera-dev-acceptance-library') -Value $letter | Out-Null
}
Write-Output ('Prepared marked root: ' + $directory.FullName)
Write-Output 'The debug app initializes two tiny synthetic libraries; model connection must be configured manually.'
Write-Output 'Do not also set SIDERA_DEV_ISOLATED_LIBRARY_DIR. No app has been launched.'
