# Start Next.js on port 3001 (change $Port if needed)
param([int]$Port = 3001)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$env:PORT = $Port
Write-Host "Starting frontend on http://0.0.0.0:$Port ..." -ForegroundColor Cyan
npm run dev
