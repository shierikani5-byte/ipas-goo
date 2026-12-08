@echo off
cd /d "%~dp0"
echo Starting IT Passport de GO! Server...
start "" http://localhost:3000/
server\Server.exe --port 3000
pause
