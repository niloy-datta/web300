# Imports partner-directory Excel workbooks into the local SHL Operations stack
# through the existing Partner Intelligence pipeline:
#   detect template -> staging -> normalisation -> duplicate detection -> review queue.
# Talks to the API inside its container, so large workbooks are not cut off by
# the web proxy's 30 s timeout. Requires `docker compose up` to be running.
param(
    [string]$Folder = 'E:\shl\Directory Excel',
    [switch]$PreviewOnly
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

# docker cp misreads Windows drive letters ("C:\x" looks like container "C"),
# so copy from inside the file's folder using a relative name.
function Copy-ToApi([string]$LocalPath, [string]$RemotePath) {
    Push-Location -LiteralPath (Split-Path -Parent $LocalPath)
    try { docker cp "./$(Split-Path -Leaf $LocalPath)" "${container}:$RemotePath" | Out-Null; $ok = $LASTEXITCODE -eq 0 }
    finally { Pop-Location }
    if (-not $ok) { throw "Could not copy $(Split-Path -Leaf $LocalPath) into the API container." }
}

function Get-EnvValue([string]$Name) {
    $line = Get-Content -LiteralPath (Join-Path $repo '.env') |
        Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -First 1
    if (-not $line) { throw "$Name is missing from .env" }
    return ($line -split '=', 2)[1].Trim().Trim('"')
}

if (-not (Test-Path -LiteralPath $Folder)) { throw "Folder not found: $Folder" }
$files = Get-ChildItem -LiteralPath $Folder -File -Include *.xlsx, *.xls -Recurse |
    Where-Object { $_.Name -notlike '~$*' }
if (-not $files) { throw "No .xlsx/.xls files in $Folder" }

$state = docker compose ps api --format '{{.Status}}'
if ($state -notmatch 'healthy') { throw "API is not healthy ($state). Run: docker compose up --build -d" }

$remoteDir = '/tmp/partner-import'
docker compose exec -T api sh -c "rm -rf $remoteDir && mkdir -p $remoteDir" | Out-Null
$container = docker compose ps -q api

# Log in as the bootstrap admin. Credentials travel in a short-lived file, never the command line.
$login = @{ username = (Get-EnvValue 'BOOTSTRAP_ADMIN_USERNAME'); password = (Get-EnvValue 'BOOTSTRAP_ADMIN_PASSWORD') } |
    ConvertTo-Json -Compress
$loginFile = New-TemporaryFile
try {
    [System.IO.File]::WriteAllText($loginFile.FullName, $login, (New-Object System.Text.UTF8Encoding($false)))
    Copy-ToApi $loginFile.FullName "$remoteDir/login.json"
} finally { Remove-Item -LiteralPath $loginFile.FullName -Force }
$auth = docker compose exec -T api sh -c "curl -sS --fail -X POST -H 'content-type: application/json' --data-binary @$remoteDir/login.json http://localhost:8080/api/auth/sessions; rc=`$?; rm -f $remoteDir/login.json; exit `$rc"
if ($LASTEXITCODE -ne 0) { throw 'Admin login failed (check BOOTSTRAP_ADMIN_PASSWORD, or MFA may be enforced).' }
$token = ($auth | ConvertFrom-Json).token

$results = @()
try {
    foreach ($file in $files) {
        # Shell-safe name: the WSL docker shim re-parses arguments, so spaces and ';' break curl.
        # The name is kept as the batch's source provenance, so it stays recognisable.
        $safeName = ($file.BaseName -replace '[^A-Za-z0-9._-]', '_') + $file.Extension
        $remote = "$remoteDir/$safeName"
        Copy-ToApi $file.FullName $remote
        $form = "file=@$remote"
        Write-Host "`n== $($file.Name)" -ForegroundColor Cyan

        $preview = docker compose exec -T api curl -sS -X POST -H "authorization: Bearer $token" `
            -F $form http://localhost:8080/api/partner-intelligence/import/preview
        Write-Host "   Preview: $preview"
        if ($PreviewOnly) { continue }

        $raw = docker compose exec -T api curl -sS --max-time 900 -X POST -H "authorization: Bearer $token" `
            -F $form http://localhost:8080/api/partner-intelligence/import/upload
        try { $batch = $raw | ConvertFrom-Json } catch { $batch = $null }
        if ($batch -and $batch.id) {
            Write-Host "   Imported: batch $($batch.id) status $($batch.status)" -ForegroundColor Green
            $results += [pscustomobject]@{ File = $file.Name; Batch = $batch.id; Status = $batch.status }
        } else {
            Write-Host "   FAILED: $raw" -ForegroundColor Red
            $results += [pscustomobject]@{ File = $file.Name; Batch = ''; Status = 'FAILED' }
        }
    }
}
finally {
    docker compose exec -T api rm -rf $remoteDir | Out-Null
    docker compose exec -T api curl -sS -X DELETE -H "authorization: Bearer $token" `
        http://localhost:8080/api/auth/sessions/current *> $null
}

if ($results) { $results | Format-Table -AutoSize }
Write-Host 'Review duplicates and verify partners in the web app: Partner Intelligence -> Reviews.'
