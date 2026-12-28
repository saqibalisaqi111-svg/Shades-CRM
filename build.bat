@echo off
rem Build the single-page frontend and run both verification test suites.
setlocal
cd /d "%~dp0"

where py >nul 2>nul && (set "PY=py -3") || (set "PY=python")

echo ==^> Checking Python version...
%PY% -c "import sys; assert sys.version_info >= (3, 9), f'Python 3.9+ required, got {sys.version}'; print('Python', sys.version.split()[0])"
if errorlevel 1 exit /b 1

echo ==^> Building app/index.html...
%PY% app\build.py
if errorlevel 1 exit /b 1

echo ==^> Running server integration tests...
%PY% tests\test_server.py
if errorlevel 1 exit /b 1

echo ==^> Running property ^& invariant proof tests...
%PY% tests\test_property_invariants.py
if errorlevel 1 exit /b 1

echo ==^> Build ^& verification passed.
