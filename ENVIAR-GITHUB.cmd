@echo off
cd /d "%~dp0"
"%ProgramFiles%\Git\cmd\git.exe" push -u origin main
pause
