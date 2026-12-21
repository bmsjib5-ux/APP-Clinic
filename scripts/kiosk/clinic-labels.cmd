@echo off
rem Clinic: LABEL window for the dispensing computer.
rem Prints drug labels at once, with no print dialog (Chrome --kiosk-printing).
rem Set CLINIC_URL to the server address shown in Settings > Database.
rem Thai instructions: docs/kiosk-setup.md
set "CLINIC_URL=http://192.168.1.10:3000"

set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" goto nochrome

rem Own profile: the printer chosen once in this window (the label printer) is used every time.
start "" "%CHROME%" --kiosk-printing --user-data-dir="%LocalAppData%\ClinicLabels" --app="%CLINIC_URL%/?print=label"
exit /b 0

:nochrome
echo Google Chrome was not found. Please install Chrome first.
pause
exit /b 1
