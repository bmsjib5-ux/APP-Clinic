@echo off
rem Clinic: NORMAL window (print dialog shown) for receipts and A4 pages.
rem Set CLINIC_URL to the server address shown in Settings > Database.
rem Thai instructions: docs/kiosk-setup.md
set "CLINIC_URL=http://192.168.1.10:3000"

set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" goto nochrome

start "" "%CHROME%" --user-data-dir="%LocalAppData%\ClinicMain" --app="%CLINIC_URL%/"
exit /b 0

:nochrome
echo Google Chrome was not found. Please install Chrome first.
pause
exit /b 1
