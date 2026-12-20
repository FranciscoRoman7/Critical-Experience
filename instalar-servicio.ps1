# Arranca Hoguera automaticamente al encender el servidor Windows y abre el puerto en el cortafuegos.
# Uso: clic derecho -> "Ejecutar con PowerShell" (como administrador), o desde una consola de administrador:
#   powershell -ExecutionPolicy Bypass -File .\instalar-servicio.ps1

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host 'Hace falta abrir PowerShell como administrador.' -ForegroundColor Red
  Start-Sleep 4; exit 1
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Write-Host 'No encuentro Node.js. Instala la version LTS desde https://nodejs.org' -ForegroundColor Red; Start-Sleep 4; exit 1 }

Set-Location $here
if (-not (Test-Path (Join-Path $here 'node_modules'))) {
  Write-Host 'Instalando dependencias...'
  npm install --omit=dev
}

# Puerto: el de .env (PORT=...) o 3000
$port = 3000
$envFile = Join-Path $here '.env'
if (Test-Path $envFile) {
  $line = Select-String -Path $envFile -Pattern '^\s*PORT\s*=\s*(\d+)' | Select-Object -First 1
  if ($line) { $port = [int]$line.Matches[0].Groups[1].Value }
}

$taskName = 'Hoguera'
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
$action = New-ScheduledTaskAction -Execute $node -Argument 'server\index.js' -WorkingDirectory $here
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Tablero virtual Hoguera' | Out-Null

if (-not (Get-NetFirewallRule -DisplayName 'Hoguera' -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName 'Hoguera' -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Private,Domain | Out-Null
}

Start-ScheduledTask -TaskName $taskName
Write-Host ''
Write-Host "Hoguera arrancara sola al encender el equipo. Ya esta en marcha en http://localhost:$port" -ForegroundColor Green
Write-Host "La contrasena de administrador esta en: $here\data\admin-password.txt"
Write-Host ''
Start-Sleep 6
