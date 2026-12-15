@echo off
title LEGO Collection Manager - start
echo ==========================================
echo   LEGO Collection Manager - serwer lokalny
echo ==========================================
echo.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo BLAD: Node.js nie jest zainstalowany lub brak go w PATH.
    echo Zainstaluj Node.js ze strony https://nodejs.org i sprobuj ponownie.
    pause
    exit /b 1
)

echo Uruchamiam serwer aplikacji (port 8765) w osobnym oknie...
start "LEGO - aplikacja (8765)" cmd /k npx -y http-server . -p 8765 -c-1 --cors

timeout /t 3 /nobreak >nul
echo.
echo ==========================================
echo   Gotowe! Aplikacja: http://localhost:8765
echo   Baza, logowanie i Auto-Fill dzialaja przez Supabase (chmura).
echo ==========================================
echo.
start http://localhost:8765
timeout /t 10 >nul
