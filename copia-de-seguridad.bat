@echo off
chcp 65001 >nul
cd /d "%~dp0"
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm"') do set STAMP=%%i
if not exist copias mkdir copias
powershell -NoProfile -Command "Compress-Archive -Path 'data\*' -DestinationPath 'copias\hoguera-%STAMP%.zip' -Force"
echo Copia guardada en copias\hoguera-%STAMP%.zip
pause
