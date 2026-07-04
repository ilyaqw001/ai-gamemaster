@echo off
title AI Gamemaster Orchestrator
echo ===================================================
echo             AI GAMEMASTER ORCHESTRATOR
echo ===================================================
echo.

:: Clear conflicting ports before starting
echo Clearing ports 3000 (Express) and 5173 (Vite)...
powershell -Command "$conn = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue; if ($conn) { Stop-Process -Id $conn.OwningProcess -Force }"
powershell -Command "$conn = Get-NetTCPConnection -LocalPort 5173 -ErrorAction SilentlyContinue; if ($conn) { Stop-Process -Id $conn.OwningProcess -Force }"
echo Ports cleared!
echo.

:: Start MCP Server in a separate window
echo [1/2] Starting MCP Server...
start "AI GM MCP Server" cmd /k "cd /d C:\Users\LIPHEN\.gemini\antigravity\scratch\ai-gamemaster-antigravity\mcp-server && node index.js"

:: Start Frontend UI in a separate window
echo [2/2] Starting Frontend UI (Vite)...
start "AI GM UI" cmd /k "cd /d C:\Users\LIPHEN\.gemini\antigravity\scratch\ai-gamemaster-antigravity\antigravity-ui-mod && npm run dev"

echo.
echo ===================================================
echo Both services have been launched in separate windows!
echo ===================================================
timeout /t 5
exit
