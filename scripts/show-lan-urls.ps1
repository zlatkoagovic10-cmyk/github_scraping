# Print URLs other PCs on your network should use
param([int]$FrontendPort = 3001, [int]$ApiPort = 8000)

$ip = (Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.PrefixOrigin -ne "WellKnown" } |
    Select-Object -First 1 -ExpandProperty IPAddress)

if (-not $ip) {
    $ip = "YOUR_LAN_IP"
}

Write-Host ""
Write-Host "=== GitHub Scraper — LAN server URLs ===" -ForegroundColor Cyan
Write-Host "Your LAN IP: $ip"
Write-Host ""
Write-Host "On THIS PC (server):" -ForegroundColor Yellow
Write-Host "  API:      http://${ip}:${ApiPort}"
Write-Host "  Frontend: http://${ip}:${FrontendPort}"
Write-Host "  Local:    http://localhost:${FrontendPort}"
Write-Host ""
Write-Host "On OTHER PCs — open in browser:" -ForegroundColor Yellow
Write-Host "  http://${ip}:${FrontendPort}"
Write-Host ""
Write-Host "frontend/.env (optional, for explicit HMR allowlist):" -ForegroundColor Green
Write-Host "  DEV_ALLOWED_ORIGINS=${ip},${ip}:${FrontendPort}"
Write-Host ""
Write-Host "frontend uses /backend proxy (API_PROXY_TARGET=http://127.0.0.1:${ApiPort})" -ForegroundColor Green
Write-Host "  Open http://${ip}:${FrontendPort} on other PCs (restart npm run dev after .env changes)"
Write-Host ""
Write-Host "backend/.env CORS_ORIGINS should include:" -ForegroundColor Green
Write-Host "  http://localhost:${FrontendPort},http://${ip}:${FrontendPort}"
Write-Host ""
Write-Host "Supabase Auth → URL Configuration → add redirect:" -ForegroundColor Green
Write-Host "  http://${ip}:${FrontendPort}/**"
Write-Host "  http://localhost:${FrontendPort}/**"
Write-Host ""
Write-Host "Windows Firewall: allow inbound TCP ${FrontendPort} and ${ApiPort}" -ForegroundColor Magenta
Write-Host ""
