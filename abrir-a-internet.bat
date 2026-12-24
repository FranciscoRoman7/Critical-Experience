@echo off
chcp 65001 >nul
title CRITICAL EXPERIENCE - abrir a internet con Tailscale Funnel
cd /d "%~dp0"

rem Puerto del tablero: el de .env (PORT=...) o 3000
set "PORT=3000"
if exist .env for /f "tokens=1,* delims==" %%a in ('findstr /b /c:"PORT=" .env') do set "PORT=%%b"

rem Localizar tailscale.exe
set "TS="
where tailscale >nul 2>nul && set "TS=tailscale"
if not defined TS if exist "%ProgramFiles%\Tailscale\tailscale.exe" set "TS=%ProgramFiles%\Tailscale\tailscale.exe"
if not defined TS (
  echo.
  echo  No encuentro Tailscale. Instalalo desde https://tailscale.com/download/windows e inicia sesion.
  echo.
  pause
  exit /b 1
)

echo.
echo  Comprobando que CRITICAL EXPERIENCE esta en marcha en el puerto %PORT%...
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 4 http://localhost:%PORT%/ | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  echo.
  echo  CRITICAL EXPERIENCE no responde en http://localhost:%PORT%
  echo  Abre iniciar.bat ^(o reinicia el servicio^) y vuelve a ejecutar este archivo.
  echo.
  pause
  exit /b 1
)
echo  CRITICAL EXPERIENCE responde.
echo.
echo  Lo que Tailscale ya tenia publicado en este equipo:
echo  ---------------------------------------------------------------
"%TS%" serve status
echo  ---------------------------------------------------------------
echo.
echo  Activando Tailscale Funnel. Si es la primera vez, Tailscale mostrara un enlace
echo  para permitir Funnel y HTTPS en tu cuenta: abrelo, aceptalo y vuelve aqui.
echo.
rem Funnel solo admite los puertos publicos 443, 8443 y 10000. Si uno ya lo usa otra
rem cosa, se prueba el siguiente; lo que ya estuviera configurado no se toca.
set "PUB="
"%TS%" funnel --bg %PORT% && set "PUB=443"
if not defined PUB (
  echo.
  echo  El 443 ya lo usa otra cosa. Probando con el puerto 8443...
  "%TS%" funnel --bg --https=8443 %PORT% && set "PUB=8443"
)
if not defined PUB (
  echo.
  echo  Probando con el puerto 10000...
  "%TS%" funnel --bg --https=10000 %PORT% && set "PUB=10000"
)
if not defined PUB (
  echo.
  echo  No se pudo activar Funnel. Revisa los mensajes de arriba.
  echo  Si dice "access denied", ejecuta este archivo con clic derecho - Ejecutar como administrador.
  echo.
  pause
  exit /b 1
)
echo.
echo  ===============================================================
if "%PUB%"=="443" (
  echo   Listo. La direccion para tus jugadores es la https://....ts.net de abajo.
) else (
  echo   Listo. La direccion para tus jugadores es la https://....ts.net:%PUB% de abajo.
)
echo  ===============================================================
"%TS%" funnel status
echo.
echo  Se mantiene activo aunque reinicies el equipo. Para cerrarlo:
echo     tailscale funnel --https=%PUB% off
echo.
pause
