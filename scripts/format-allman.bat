@echo off
setlocal
cd /d "%~dp0\.."
if "%~1"=="" (
    python scripts\format-allman.py apps\api\src
) else (
    python scripts\format-allman.py %1
)
endlocal
