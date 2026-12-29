param([switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
Push-Location $workspace
try {
    $package = Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json
    $tauri = Get-Content -LiteralPath 'src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
    $version = $package.version
    if ($version -ne $tauri.version) { throw 'Package and desktop versions must match.' }
    if (-not $SkipBuild) {
        & cargo tauri build --bundles nsis --ci -- --locked
        if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed.' }
    }

    $prefix = "UTEU-Bullet-Editor-$version"
    $application = Join-Path $workspace 'src-tauri/target/release/uteu-bullet-editor.exe'
    $installer = Join-Path $workspace "src-tauri/target/release/bundle/nsis/$($tauri.productName)_$($version)_x64-setup.exe"
    if (-not (Test-Path -LiteralPath $application) -or -not (Test-Path -LiteralPath $installer)) {
        throw 'Build the Windows x64 application and NSIS installer first.'
    }
    if ((Get-Item -LiteralPath $installer).LastWriteTimeUtc.AddSeconds(2) -lt (Get-Item -LiteralPath $application).LastWriteTimeUtc) {
        throw 'The installer is older than the application. Rebuild before packaging.'
    }

    $destination = Join-Path $workspace 'release'
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    $staging = Join-Path $destination ('stage-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $staging | Out-Null
    Copy-Item -LiteralPath $application -Destination $staging
    Copy-Item -LiteralPath (Join-Path $workspace 'README.md') -Destination $staging
    foreach ($folder in @('docs', 'examples', 'presets')) {
        Copy-Item -LiteralPath (Join-Path $workspace $folder) -Destination $staging -Recurse
    }
    $licenses = Join-Path $staging 'licenses'
    New-Item -ItemType Directory -Path $licenses | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $workspace 'src/assets') -File |
        Where-Object { $_.Name -match 'LICENSE|OFL' } |
        Copy-Item -Destination $licenses

    $setupName = "$prefix-windows-x64-setup.exe"
    $portableName = "$prefix-windows-x64.zip"
    $tutorialName = "$prefix-tutorial.html"
    Copy-Item -LiteralPath $installer -Destination (Join-Path $destination $setupName) -Force
    Copy-Item -LiteralPath (Join-Path $workspace 'docs/tutorial.html') -Destination (Join-Path $destination $tutorialName) -Force
    Compress-Archive -Path (Join-Path $staging '*') -DestinationPath (Join-Path $destination $portableName) -Force
    $artifacts = @($setupName, $portableName, $tutorialName)
    $checksums = foreach ($name in $artifacts) {
        $hash = (Get-FileHash -LiteralPath (Join-Path $destination $name) -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $name"
    }
    [IO.File]::WriteAllText((Join-Path $destination 'SHA256SUMS.txt'), ($checksums -join "`n") + "`n", [Text.UTF8Encoding]::new($false))

    $resolvedStaging = (Resolve-Path -LiteralPath $staging).Path
    $resolvedDestination = (Resolve-Path -LiteralPath $destination).Path + [IO.Path]::DirectorySeparatorChar
    if (-not $resolvedStaging.StartsWith($resolvedDestination, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Refusing to remove a staging directory outside the release folder.'
    }
    Remove-Item -LiteralPath $resolvedStaging -Recurse -Force
    foreach ($name in ($artifacts + 'SHA256SUMS.txt')) {
        Get-Item -LiteralPath (Join-Path $destination $name) | Select-Object Name, Length
    }
} finally {
    Pop-Location
}
