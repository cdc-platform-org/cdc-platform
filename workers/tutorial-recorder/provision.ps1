# Creates the tutorial recorder as an Azure Container Apps Job and lets the backend start it. Creates BILLABLE resources and changes
# a production app setting: run it only with the owner's explicit go-ahead. Safe to run again (it updates what exists); nothing is
# deleted. Stops at the first failing az command.
# Secrets: with -SecretsFromBackend they are copied from the backend's app settings inside this process and never printed; without it
# they are read from $env:GEMINI_API_KEY, $env:AZURE_SPEECH_KEY, $env:AZURE_SPEECH_REGION. Either way they are passed to `az` as
# arguments, so run this on a machine where no one else can list your processes (or move them to Key Vault references).
# Usage (from the repository root, after `az login`):
#   ./workers/tutorial-recorder/provision.ps1 -ImageTag <commit-sha> -SecretsFromBackend
param(
  [Parameter(Mandatory = $true)][ValidatePattern('^[0-9a-f]{7,40}$')][string]$ImageTag,
  [switch]$SecretsFromBackend,
  [string]$ResourceGroup = 'CDC-Prod-RG',
  [string]$Registry = 'cdcplatformacr',
  [string]$Location = 'westeurope',
  [string]$Environment = 'cdc-jobs-env',
  [string]$JobName = 'cdc-tutorial-recorder',
  [string]$BackendApp = 'cdc-api-prod',
  [string]$BackendUrl = 'https://cdc-api-prod-ffd3e9cma2a4a3f9.westeurope-01.azurewebsites.net',
  [string]$SiteUrl = 'https://www.cdc.org.ge'
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true   # a failing az call stops the script
$env:PYTHONIOENCODING = 'utf-8'                    # az output streaming crashes on cp1252 consoles

$secrets = @{}
if ($SecretsFromBackend) {
  $settings = az webapp config appsettings list -n $BackendApp -g $ResourceGroup -o json | ConvertFrom-Json
  foreach ($name in 'GEMINI_API_KEY', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION') { $secrets[$name] = ($settings | Where-Object name -EQ $name).value }
  Remove-Variable settings
} else {
  foreach ($name in 'GEMINI_API_KEY', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION') { $secrets[$name] = [Environment]::GetEnvironmentVariable($name) }
}
foreach ($name in $secrets.Keys) { if (-not $secrets[$name]) { throw "$name is missing (set it in this shell, or use -SecretsFromBackend)." } }

# 0. Tools and the resource provider Container Apps needs (a one-time registration per subscription).
Write-Host '0/5 containerapp CLI extension and the Microsoft.App provider'
az extension add --name containerapp --upgrade --yes --only-show-errors | Out-Null
if ((az provider show -n Microsoft.App --query registrationState -o tsv) -ne 'Registered') { az provider register -n Microsoft.App --wait | Out-Null }

# 1. Image, from a staged context (never the repo root: node_modules and env files would be uploaded).
$context = Join-Path ([IO.Path]::GetTempPath()) "recorder-context-$ImageTag"
$image = "$Registry.azurecr.io/tutorial-recorder:$ImageTag"
Write-Host "1/5 Building $image"
node workers/tutorial-recorder/build-context.mjs $context
az acr build -r $Registry -t "tutorial-recorder:$ImageTag" -f "$context/workers/tutorial-recorder/Dockerfile" $context --no-logs --only-show-errors | Out-Null
Remove-Item -Recurse -Force $context

# 2. A Container Apps environment for jobs (consumption plan: billed only while a recording runs).
Write-Host "2/5 Container Apps environment $Environment in $Location"
$envIds = az containerapp env list -g $ResourceGroup --query "[?name=='$Environment'].id" -o tsv
if (-not $envIds) { az containerapp env create -n $Environment -g $ResourceGroup -l $Location --only-show-errors | Out-Null }

# 3. The job: manual trigger, one replica, 60 min max (the worker stops recording at 52 and uploads; the backend gives a recording up
#    after 65), 2 vCPU / 4 GiB (Chromium + 1080p encode), no retries (a retry would pay the voice twice). A new worker key each run.
$workerKey = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
$secretArgs = @("worker-key=$workerKey", "gemini-key=$($secrets.GEMINI_API_KEY)", "speech-key=$($secrets.AZURE_SPEECH_KEY)")
$envArgs = @("TUTORIAL_RECORDER_BACKEND_URL=$BackendUrl", "TUTORIAL_SITE_URL=$SiteUrl", "AZURE_SPEECH_REGION=$($secrets.AZURE_SPEECH_REGION)",
  'TUTORIAL_RECORDER_WORKER_KEY=secretref:worker-key', 'GEMINI_API_KEY=secretref:gemini-key', 'AZURE_SPEECH_KEY=secretref:speech-key')
$jobIds = az containerapp job list -g $ResourceGroup --query "[?name=='$JobName'].id" -o tsv
if (-not $jobIds) {
  Write-Host "3/5 Creating job $JobName (secrets: worker key, Gemini, Azure Speech)"
  az containerapp job create -n $JobName -g $ResourceGroup --environment $Environment `
    --trigger-type Manual --replica-timeout 3600 --replica-retry-limit 0 --parallelism 1 --replica-completion-count 1 `
    --image $image --registry-server "$Registry.azurecr.io" --registry-identity system `
    --cpu 2 --memory 4Gi --secrets @secretArgs --env-vars @envArgs --only-show-errors | Out-Null
} else {
  Write-Host "3/5 Updating job $JobName (new image, new worker key)"
  az containerapp job secret set -n $JobName -g $ResourceGroup --secrets @secretArgs --only-show-errors | Out-Null
  az containerapp job update -n $JobName -g $ResourceGroup --image $image --set-env-vars @envArgs --only-show-errors | Out-Null
}
$jobId = az containerapp job show -n $JobName -g $ResourceGroup --query id -o tsv
$secrets.Clear(); Remove-Variable secretArgs

# 4. The backend's managed identity may start (and read) this one job, nothing else.
Write-Host "4/5 Role for $BackendApp's identity: start this job only"
$roleName = 'CDC Tutorial Recorder Starter'
if (-not (az role definition list --name $roleName --query '[0].id' -o tsv)) {
  $sub = az account show --query id -o tsv
  $role = @{ Name = $roleName; Description = 'Start and read the tutorial recorder Container Apps Job.'; Actions = @('Microsoft.App/jobs/read', 'Microsoft.App/jobs/start/action', 'Microsoft.App/jobs/executions/read'); AssignableScopes = @("/subscriptions/$sub") } | ConvertTo-Json
  $roleFile = New-TemporaryFile; Set-Content $roleFile $role; az role definition create --role-definition "@$roleFile" --only-show-errors | Out-Null; Remove-Item $roleFile
}
$principal = az webapp identity show -n $BackendApp -g $ResourceGroup --query principalId -o tsv
# A new custom role takes a while to be visible to assignments: try for up to five minutes.
for ($i = 1; ; $i++) {
  try { az role assignment create --assignee-object-id $principal --assignee-principal-type ServicePrincipal --role $roleName --scope $jobId --only-show-errors | Out-Null; break }
  catch { if ($i -ge 10) { throw }; Write-Host '    role not visible yet, waiting 30 s'; Start-Sleep -Seconds 30 }
}

# 5. Backend settings (production app setting: restarts the API).
Write-Host "5/5 Backend app settings on $BackendApp (the API restarts)"
az webapp config appsettings set -n $BackendApp -g $ResourceGroup --settings "TUTORIAL_RECORDER_JOB_RESOURCE_ID=$jobId" "TUTORIAL_RECORDER_WORKER_KEY=$workerKey" --only-show-errors | Out-Null
Remove-Variable workerKey
Write-Host "Done. Job: $jobId"
