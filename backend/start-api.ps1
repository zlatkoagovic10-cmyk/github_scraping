# Recommended way to start the API on Windows (no reload / no spawn issues)

$ErrorActionPreference = "Stop"

Set-Location $PSScriptRoot

$env:PYTHONPATH = "."

Write-Host "Checking Python dependencies..." -ForegroundColor Cyan

# Remove broken partial uninstalls (shows as ~vicorn in site-packages)
$sitePackages = python -c "import site; print(site.getsitepackages()[0])" 2>$null
if ($sitePackages) {
    Get-ChildItem -Path $sitePackages -Filter "~*" -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        Write-Host "Removing invalid package folder: $($_.Name)" -ForegroundColor Yellow
        Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue
    }
}

pip install -r requirements.txt -q
if ($LASTEXITCODE -ne 0) {
    Write-Host "pip install failed. Run: pip install -r requirements.txt" -ForegroundColor Red
    exit 1
}

Write-Host "Verifying app imports..." -ForegroundColor Cyan
python -c "from app.main import app; print('OK:', app.title)"
if ($LASTEXITCODE -ne 0) {
    Write-Host "Import check failed. Fix errors above before starting uvicorn." -ForegroundColor Red
    exit 1
}

Write-Host "Starting GitHub Scraper API on http://0.0.0.0:8000 ..." -ForegroundColor Cyan
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
