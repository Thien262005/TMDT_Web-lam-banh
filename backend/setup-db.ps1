# setup-db.ps1 – Nạp schema + seed vào MySQL đã cài sẵn
# Chạy từ thư mục backend/: .\setup-db.ps1
# Yêu cầu: MySQL 8.0 đang chạy, mysql.exe trong PATH
# Dùng thông tin kết nối từ backend/.env

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DatabaseDir = Join-Path $ProjectRoot "database"
$EnvFile = Join-Path $PSScriptRoot ".env"

# Đọc .env
$dbHost = "127.0.0.1"; $dbPort = "3306"
$dbUser = "root";      $dbPassword = ""; $dbName = "tiem_banh_may"
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        if ($_ -match "^DB_HOST=(.+)$")     { $dbHost     = $Matches[1].Trim() }
        if ($_ -match "^DB_PORT=(.+)$")     { $dbPort     = $Matches[1].Trim() }
        if ($_ -match "^DB_USER=(.+)$")     { $dbUser     = $Matches[1].Trim() }
        if ($_ -match "^DB_PASSWORD=(.+)$") { $dbPassword = $Matches[1].Trim() }
        if ($_ -match "^DB_NAME=(.+)$")     { $dbName     = $Matches[1].Trim() }
    }
}

Write-Host "DB: $dbUser@$dbHost:$dbPort / $dbName" -ForegroundColor Cyan

# Kiểm tra mysql.exe
$mysqlCmd = Get-Command mysql -ErrorAction SilentlyContinue
if (-not $mysqlCmd) {
    Write-Host "[FAIL] Không tìm thấy lệnh 'mysql'. Hãy cài MySQL 8.0 và thêm vào PATH." -ForegroundColor Red
    Write-Host "       Tải: https://dev.mysql.com/downloads/mysql/" -ForegroundColor Yellow
    exit 1
}

$BaseArgs = @("-h", $dbHost, "-P", $dbPort, "-u", $dbUser, "--default-character-set=utf8mb4")
if ($dbPassword) { $BaseArgs += "-p$dbPassword" }

$Scripts = @(
    "00_reset_dev.sql",
    "01_schema.sql",
    "02_seed.sql",
    "03_views.sql"
)

foreach ($f in $Scripts) {
    $path = Join-Path $DatabaseDir $f
    if (-not (Test-Path $path)) { Write-Host "[SKIP] $f không tồn tại"; continue }
    Write-Host "[...] Nạp $f ..." -ForegroundColor Yellow
    Get-Content $path -Raw | & mysql @BaseArgs
    if ($LASTEXITCODE -eq 0) {
        Write-Host "[OK]  $f" -ForegroundColor Green
    } else {
        Write-Host "[ERR] $f thất bại (exit $LASTEXITCODE)" -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

Write-Host ""
Write-Host "Database đã sẵn sàng. Chạy server:" -ForegroundColor Green
Write-Host "  npm start" -ForegroundColor White
