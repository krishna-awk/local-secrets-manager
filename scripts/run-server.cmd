@echo off
setlocal

set "ROOT=%~dp0.."
cd /d "%ROOT%"

if not exist logs mkdir logs

REM Use node from PATH or NODE_EXE if provided
if defined NODE_EXE (
    "%NODE_EXE%" server.js >> "logs\server.log" 2>&1
) else (
    node server.js >> "logs\server.log" 2>&1
)
