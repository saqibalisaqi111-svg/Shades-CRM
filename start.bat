@echo off
rem Windows: double-click to run, then open http://localhost:8000
cd /d "%~dp0"
where py >nul 2>nul && (py -3 server\server.py) || (python server\server.py)
pause
