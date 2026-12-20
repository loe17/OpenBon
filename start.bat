@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

for /f "usebackq tokens=2 delims=:," %%v in (`findstr /r /c:"\"version\"" package.json`) do (
  set RAWVER=%%v
  goto :gotver
)
:gotver
set APPVER=!RAWVER: =!
set APPVER=!APPVER:"=!
if "!APPVER!"=="" set APPVER=unbekannt

title OpenBon Kassensystem (v!APPVER!)
echo ========================================================
echo   OPENBON KASSENSYSTEM - VERSION v!APPVER!
echo ========================================================
echo.

if not defined PORT set PORT=3000
if /i "%~1"=="--prod" set NODE_ENV=production

echo [1/3] Pruefe und synchronisiere Datenbank-Schema...
call npx prisma db push --skip-generate > "%TEMP%\openbon_dbpush.out" 2>&1
if !ERRORLEVEL! neq 0 (
  findstr /i /c:"data loss" "%TEMP%\openbon_dbpush.out" >nul 2>&1
  if !ERRORLEVEL! equ 0 (
    type "%TEMP%\openbon_dbpush.out"
    echo.
    if /i "!OPENBON_ALLOW_DATA_LOSS!"=="1" (
      echo   Freigabe aktiv - Schema-Abgleich wird ausgefuehrt...
      call npx prisma db push --accept-data-loss --skip-generate
    ) else (
      echo   ABBRUCH: Schema-Update wuerde veraltete Spalten/Tabellen entfernen.
      echo   Bitte zuerst Backup sichern und dann mit Freigabe starten:
      echo     set OPENBON_ALLOW_DATA_LOSS=1
      if exist "%TEMP%\openbon_dbpush.out" del "%TEMP%\openbon_dbpush.out" >nul 2>&1
      pause
      exit /b 1
    )
  ) else (
    type "%TEMP%\openbon_dbpush.out"
    echo.
    echo   FEHLER beim Initialisieren der Datenbank!
    if exist "%TEMP%\openbon_dbpush.out" del "%TEMP%\openbon_dbpush.out" >nul 2>&1
    pause
    exit /b 1
  )
) else (
  echo       Datenbank-Schema ist aktuell.
)
if exist "%TEMP%\openbon_dbpush.out" del "%TEMP%\openbon_dbpush.out" >nul 2>&1

echo [2/3] Pruefe Sitzungsschluessel...
call node scripts\ensure-secret.js

echo.
echo [3/3] Starte OpenBon Server auf Port !PORT!...
echo ========================================================
echo   Lokal im Browser:    http://localhost:!PORT!
echo   Tablets / Mobil:     http://[DEINE-IP]:!PORT!
echo   Hinweis: Mit "start.bat --prod" im Produktionsmodus starten.
echo ========================================================
echo.

node server.js
pause
