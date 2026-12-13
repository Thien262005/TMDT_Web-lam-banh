# setup-mysql.ps1 – Cài MySQL 8 và khởi tạo database Tiệm Bánh Mây
# Chạy với quyền Administrator: Right-click -> "Run as Administrator"
# Hoặc: Start-Process powershell -Verb RunAs -ArgumentList "-File setup-mysql.ps1"

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$DatabaseDir = Join-Path $ProjectRoot "database"
$MySQLInstallerUrl = "https://dev.mysql.com/get/Downloads/MySQL-8.0/mysql-8.0.40-winx64.zip"
$MySQLZip  = "$env:TEMP\mysql-8.0.40-winx64.zip"
$MySQLDir  = "C:\mysql-8.0"
$MySQLBin  = "$MySQLDir\bin"
$MySQLExe  = "$MySQLBin\mysql.exe"
$MySQLdExe = "$MySQLBin\mysqld.exe"

Write-Host ""
Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "  Tiệm Bánh Mây – Setup MySQL 8 + Database" -ForegroundColor Cyan
Write-Host "====================================================" -ForegroundColor Cyan
Write-Host ""

# --- Bước 1: Kiểm tra MySQL đã có chưa ---
$mysqlInPath = Get-Command mysql -ErrorAction SilentlyContinue
if ($mysqlInPath) {
    Write-Host "[OK] MySQL đã có trong PATH: $($mysqlInPath.Source)" -ForegroundColor Green
    $MySQLExe = $mysqlInPath.Source
} elseif (Test-Path $MySQLExe) {
    Write-Host "[OK] MySQL có tại $MySQLDir" -ForegroundColor Green
    $env:Path += ";$MySQLBin"
} else {
    # --- Bước 2: Tải MySQL portable ---
    Write-Host "[...] Đang tải MySQL 8.0 portable (~450MB)..." -ForegroundColor Yellow
    if (-not (Test-Path $MySQLZip)) {
        try {
            Invoke-WebRequest -Uri $MySQLInstallerUrl -OutFile $MySQLZip -UseBasicParsing -TimeoutSec 300
        } catch {
            Write-Host ""
            Write-Host "[FAIL] Không tải được MySQL. Hãy tải thủ công:" -ForegroundColor Red
            Write-Host "  $MySQLInstallerUrl" -ForegroundColor White
            Write-Host "  Giải nén vào C:\mysql-8.0 rồi chạy lại script này." -ForegroundColor White
            exit 1
        }
    }

    Write-Host "[...] Đang giải nén..." -ForegroundColor Yellow
    Expand-Archive -Path $MySQLZip -DestinationPath "C:\" -Force
    # Thư mục giải nén có thể là mysql-8.0.40-winx64, cần đổi tên
    $extracted = Get-ChildItem "C:\" -Directory | Where-Object { $_.Name -like "mysql-8.0*" } | Select-Object -First 1
    if ($extracted -and $extracted.FullName -ne $MySQLDir) {
        Rename-Item $extracted.FullName $MySQLDir -ErrorAction SilentlyContinue
    }

    # Khởi tạo MySQL (data directory)
    Write-Host "[...] Khởi tạo MySQL data directory..." -ForegroundColor Yellow
    $dataDir = "$MySQLDir\data"
    if (-not (Test-Path $dataDir)) {
        & "$MySQLBin\mysqld.exe" --initialize-insecure --basedir="$MySQLDir" --datadir="$dataDir" 2>&1
    }

    # Thêm vào PATH tạm
    $env:Path += ";$MySQLBin"
    Write-Host "[OK] MySQL đã được cài vào $MySQLDir" -ForegroundColor Green
}

# --- Bước 3: Khởi động MySQL nếu chưa chạy ---
$port3306 = netstat -ano 2>$null | Select-String ":3306 "
if (-not $port3306) {
    Write-Host "[...] Khởi động MySQL server..." -ForegroundColor Yellow
    if (Test-Path $MySQLdExe) {
        Start-Process -FilePath $MySQLdExe -ArgumentList "--standalone" -WindowStyle Hidden
        Start-Sleep -Seconds 5
    } else {
        Write-Host "[WARN] Không tìm thấy mysqld.exe. Hãy khởi động MySQL thủ công." -ForegroundColor Yellow
    }
} else {
    Write-Host "[OK] MySQL đang chạy trên port 3306." -ForegroundColor Green
}

# --- Bước 4: Lấy thông tin kết nối từ .env ---
$envFile = Join-Path $ProjectRoot "backend\.env"
$dbUser = "root"
$dbPassword = ""
$dbName = "tiem_banh_may"

if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        if ($_ -match "^DB_USER=(.+)$")     { $dbUser     = $Matches[1].Trim() }
        if ($_ -match "^DB_PASSWORD=(.+)$") { $dbPassword = $Matches[1].Trim() }
        if ($_ -match "^DB_NAME=(.+)$")     { $dbName     = $Matches[1].Trim() }
    }
}

Write-Host ""
Write-Host "Kết nối: user=$dbUser db=$dbName" -ForegroundColor Cyan
Write-Host ""

$MySQLArgs = @("-u", $dbUser)
if ($dbPassword -ne "") { $MySQLArgs += @("-p$dbPassword") }
$MySQLArgs += @("--default-character-set=utf8mb4")

# --- Bước 5: Nạp schema và seed ---
$scripts = @(
    @{ File = "01_schema.sql"; Label = "Schema (tạo bảng)" },
    @{ File = "02_seed.sql";   Label = "Seed (dữ liệu mẫu)" },
    @{ File = "03_views.sql";  Label = "Views" }
)

foreach ($s in $scripts) {
    $sqlFile = Join-Path $DatabaseDir $s.File
    if (-not (Test-Path $sqlFile)) {
        Write-Host "[SKIP] Không tìm thấy $($s.File)" -ForegroundColor Yellow
        continue
    }
    Write-Host "[...] Nạp $($s.Label)..." -ForegroundColor Yellow
    $allArgs = $MySQLArgs + @("--execute", "source $sqlFile")
    # mysql không nhận --execute source, dùng pipe thay thế
    $content = Get-Content $sqlFile -Raw
    $content | & $MySQLExe @MySQLArgs
    if ($LASTEXITCODE -eq 0) {
        Write-Host "[OK] $($s.Label) OK" -ForegroundColor Green
    } else {
        Write-Host "[FAIL] Lỗi khi nạp $($s.File)" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "  Hoàn tất! Chạy backend:" -ForegroundColor Cyan
Write-Host "    cd backend" -ForegroundColor White
Write-Host "    npm start" -ForegroundColor White
Write-Host "  Rồi mở: http://localhost:4000" -ForegroundColor White
Write-Host "====================================================" -ForegroundColor Cyan
