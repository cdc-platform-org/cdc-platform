# Creates the tutorial recorder as an Azure Container Apps Job and lets the backend start it. Creates BILLABLE resources and changes
# a production app setting: run it only with the owner's explicit go-ahead. Every step prints what it will do first; nothing is deleted.
# Secrets are read from this shell's environment ($env:GEMINI_API_KEY, $env:AZURE_SPEECH_KEY, ...) and are never echoed. They are
# passed to `az` as arguments, so run this on a machine where no one else can list your processes (or move them to Key Vault refs).
# Usage (from the repository root, after `az login`):
#   ./workers/tutorial-recorder/provision.ps1 -ImageTag <commit-sha> [-Location westeurope]
param(
  [Parameter(Mandatory = $true)][string]$ImageTag,
  [string]$ResourceGroup = 'CDC-Prod-RG',
  [string]$Registry = 'cdcplatformacr',
  [string]$Location = 'westeurope',
  [string]$Environment = 'cdc-jobs-env',
  [string]$JobName = 'cdc-tutorial-recorder',
  [string]$BackendApp = 'cdc-api-prod',
  [string]$BackendUrl = 'https://api.cdc.org.ge',
  [string]$SiteUrl = 'https://www.cdc.org.ge'
)
$ErrorActionPreference = 'Stop'
foreach ($name in 'GEMINI_API_KEY', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION') {
  if (-not [Environment]::GetEnvironmentVariable($name)) { throw "Set `$env:$name in this shell first (it becomes a job secret)." }
}

# 1. Image, from a staged context (never the repo root: node_modules and env files would be uploaded).
$context = Join-Path ([IO.Path]::GetTempPath()) "recorder-context-$ImageTag"
Write-Host "1/5 Building $Registry.azurecr.io/tutorial-recorder:$ImageTag from $context"
node workers/tutorial-recorder/build-context.mjs $context
az acr build -r $Registry -t "tutorial-recorder:$ImageTag" -f "$context/workers/tutorial-recorder/Dockerfile" $context --no-logs | Out-Null

# 2. A Container Apps environment for jobs (consumption plan: billed only while a recording runs).
Write-Host "2/5 Container Apps environment $Environment in $Location"
if (-not (az containerapp env show -n $Environment -g $ResourceGroup --query id -o tsv 2>$null)) {
  az containerapp env create -n $Environment -g $ResourceGroup -l $Location | Out-Null
}

# 3. The job: manual trigger, one replica, 60 min max (the worker stops recording at 52 and uploads; the backend gives a recording up
#    after 65), 2 vCPU / 4 GiB (Chromium + 1080p encode), no retries (a retry would pay the voice twice).
$workerKey = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
Write-Host "3/5 Job $JobName (secrets: worker key, Gemini, Azure Speech)"
az containerapp job create -n $JobName -g $ResourceGroup --environment $Environment `
  --trigger-type Manual --replica-timeout 3600 --replica-retry-limit 0 --parallelism 1 --replica-completion-count 1 `
  --image "$Registry.azurecr.io/tutorial-recorder:$ImageTag" --registry-server "$Registry.azurecr.io" --registry-identity system `
  --cpu 2 --memory 4Gi `
  --secrets "worker-key=$workerKey" "gemini-key=$env:GEMINI_API_KEY" "speech-key=$env:AZURE_SPEECH_KEY" `
  --env-vars "TUTORIAL_RECORDER_BACKEND_URL=$BackendUrl" "TUTORIAL_SITE_URL=$SiteUrl" "AZURE_SPEECH_REGION=$env:AZURE_SPEECH_REGION" `
             "TUTORIAL_RECORDER_WORKER_KEY=secretref:worker-key" "GEMINI_API_KEY=secretref:gemini-key" "AZURE_SPEECH_KEY=secretref:speech-key" | Out-Null
$jobId = az containerapp job show -n $JobName -g $ResourceGroup --query id -o tsv

# 4. The backend's managed identity may start (and read) this one job, nothing else.
Write-Host "4/5 Role for $BackendApp's identity: start this job only"
$roleName = 'CDC Tutorial Recorder Starter'
if (-not (az role definition list --name $roleName --query '[0].id' -o tsv)) {
  $sub = az account show --query id -o tsv
  $role = @{ Name = $roleName; Description = 'Start and read the tutorial recorder Container Apps Job.'; Actions = @('Microsoft.App/jobs/read', 'Microsoft.App/jobs/start/action', 'Microsoft.App/jobs/executions/read'); AssignableScopes = @("/subscriptions/$sub") } | ConvertTo-Json
  $roleFile = New-TemporaryFile; Set-Content $roleFile $role; az role definition create --role-definition "@$roleFile" | Out-Null; Remove-Item $roleFile
}
$principal = az webapp identity show -n $BackendApp -g $ResourceGroup --query principalId -o tsv
az role assignment create --assignee-object-id $principal --assignee-principal-type ServicePrincipal --role $roleName --scope $jobId | Out-Null

# 5. Backend settings (production app setting: restarts the API).
Write-Host "5/5 Backend app settings on $BackendApp (the API restarts)"
az webapp config appsettings set -n $BackendApp -g $ResourceGroup --settings "TUTORIAL_RECORDER_JOB_RESOURCE_ID=$jobId" "TUTORIAL_RECORDER_WORKER_KEY=$workerKey" | Out-Null
Write-Host "Done. Job: $jobId. The admin button on /admin/tutorials can start recordings once the backend with this feature is deployed."
