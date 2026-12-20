# Quita el arranque automatico de Hoguera y la regla del cortafuegos. No borra tus datos (carpeta data).
$ErrorActionPreference = 'SilentlyContinue'
Stop-ScheduledTask -TaskName 'Hoguera'
Unregister-ScheduledTask -TaskName 'Hoguera' -Confirm:$false
Remove-NetFirewallRule -DisplayName 'Hoguera'
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like '*server\index.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Write-Host 'Arranque automatico quitado. Tus campanas siguen en la carpeta data.' -ForegroundColor Green
Start-Sleep 4
