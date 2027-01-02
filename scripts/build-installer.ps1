param(
    [string]$JavaHome = 'C:\Users\Public\wpilib\2026\jdk',
    [string]$InnoCompiler
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$robotDir = Join-Path $root 'roborio'
$appDir = Join-Path $root 'app'

if (-not (Test-Path (Join-Path $JavaHome 'bin\java.exe') -PathType Leaf)) {
    throw "Java not found in $JavaHome"
}

if (-not $InnoCompiler) {
    $command = Get-Command ISCC.exe -ErrorAction SilentlyContinue
    if ($command) {
        $InnoCompiler = $command.Source
    } else {
        $candidates = @(
            "$env:LOCALAPPDATA\Programs\Inno Setup 7\ISCC.exe",
            "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
            "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
        )
        $InnoCompiler = $candidates | Where-Object { Test-Path $_ -PathType Leaf } | Select-Object -First 1
    }
}
if (-not $InnoCompiler -or -not (Test-Path $InnoCompiler -PathType Leaf)) {
    throw 'Inno Setup compiler not found. Supply its path with -InnoCompiler.'
}

# A copied wrapper can execute even when a checkout's batch file lacks execute permission.
$wrapperDir = Join-Path ([System.IO.Path]::GetTempPath()) "xerotest-gradle-$([guid]::NewGuid())"
try {
    $wrapperFiles = Join-Path $wrapperDir 'gradle\wrapper'
    New-Item -ItemType Directory -Path $wrapperFiles -Force | Out-Null
    Copy-Item (Join-Path $robotDir 'gradlew.bat') (Join-Path $wrapperDir 'gradlew.bat')
    Copy-Item (Join-Path $robotDir 'gradle\wrapper\gradle-wrapper.jar') $wrapperFiles
    Copy-Item (Join-Path $robotDir 'gradle\wrapper\gradle-wrapper.properties') $wrapperFiles

    Push-Location $robotDir
    try {
        $wrapper = Join-Path $wrapperDir 'gradlew.bat'
        & $env:ComSpec /d /c "call `"$wrapper`" build -Dorg.gradle.java.home=`"$JavaHome`""
        if ($LASTEXITCODE -ne 0) { throw "Robot build failed with exit code $LASTEXITCODE" }
    } finally {
        Pop-Location
    }
} finally {
    if (Test-Path $wrapperDir) { Remove-Item -LiteralPath $wrapperDir -Recurse -Force }
}

Push-Location $appDir
try {
    & npm.cmd run electron:package:win
    if ($LASTEXITCODE -ne 0) { throw "Electron packaging failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$version = (Get-Content (Join-Path $appDir 'package.json') -Raw | ConvertFrom-Json).version
& $InnoCompiler "/DAppVersion=$version" (Join-Path $PSScriptRoot 'XeroTest.iss')
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed with exit code $LASTEXITCODE" }

Write-Host "Installer: $(Join-Path $appDir 'release\XeroTest-Setup.exe')"
