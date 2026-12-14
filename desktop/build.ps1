param(
    [string]$Go = 'go',
    [string]$Destination = (Join-Path (Split-Path -Parent $PSScriptRoot) 'release/windows')
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$destinationPath = [IO.Path]::GetFullPath($Destination)
$buildPath = Join-Path $destinationPath ('build-' + [Guid]::NewGuid().ToString('N'))
$contents = Join-Path $buildPath 'NAI-Pocket-Library'
$web = Join-Path $contents 'web'
$exeName = 'NAI-Pocket-Library.exe'
$zipName = 'NAI-Pocket-Library-Windows-x64.zip'
$visualTagsDefaultPath = Join-Path (Join-Path $project 'web') 'visual-tags-default.json.gz'
New-Item -ItemType Directory -Path $web -Force | Out-Null

$previousGoos = $env:GOOS
$previousGoarch = $env:GOARCH
$previousCgo = $env:CGO_ENABLED
Push-Location $PSScriptRoot
try {
    $env:GOOS = 'windows'
    $env:GOARCH = 'amd64'
    $env:CGO_ENABLED = '0'
    & $Go build -buildvcs=false -trimpath -ldflags '-s -w' -o (Join-Path $contents $exeName) .
    if ($LASTEXITCODE) { throw 'Windows 程序编译失败。' }
} finally {
    $env:GOOS = $previousGoos
    $env:GOARCH = $previousGoarch
    $env:CGO_ENABLED = $previousCgo
    Pop-Location
}

# 保持现有文件名列表不变：旧版 Windows 更新器的 ZIP 路径白名单只接受这些入口。
# 默认字典不新增 ZIP 文件，而是在下方注入打包后的 core-state.js。
$assets = @('index.html', 'sources.js', 'core-state.js', 'chain-workbench.js', 'image-parser.js', 'app.js',
    'gallery.js', 'tag-gallery.js', 'online-pack.js', 'style.css', 'gallery.css', 'tag-gallery.css', 'online-pack.css',
    'korean-index.json', 'korean-33000-index.json', 'korean-55000-index.json', 'community-style-models.json')
foreach ($file in $assets) {
    Copy-Item -LiteralPath (Join-Path (Join-Path $project 'web') $file) -Destination $web
}
if (-not (Test-Path -LiteralPath $visualTagsDefaultPath -PathType Leaf)) {
    throw '缺少 web/visual-tags-default.json.gz，无法打包内置画面标签字典。'
}
$visualTagsDefault = [Convert]::ToBase64String([IO.File]::ReadAllBytes($visualTagsDefaultPath))
$packagedCoreStatePath = Join-Path $web 'core-state.js'
$packagedCoreState = [IO.File]::ReadAllText($packagedCoreStatePath)
$indexPath = Join-Path $web 'index.html'
$packagedIndex = [IO.File]::ReadAllText($indexPath)
foreach ($script in @('fanwork-atlas-store.js', 'fanwork-atlas.js', 'artist-similarity.js', 'artist-discovery.js', 'hf-studies.js', 'style-words.js')) {
    $source = Join-Path (Join-Path $project 'web') $script
    $packagedCoreState += [Environment]::NewLine + [IO.File]::ReadAllText($source)
    $scriptTag = '  <script src="./' + $script + '" defer></script>'
    $packagedIndex = [regex]::Replace($packagedIndex, [regex]::Escape($scriptTag) + '\r?\n', '')
}
# Older updaters enforce an exact ZIP allowlist. Keep the separate source assets in existing bundle entries.
$packagedIndex = $packagedIndex.Replace('  <link rel="stylesheet" href="./artist-discovery.css">', '')
$baseStyles = Join-Path $web 'style.css'
[IO.File]::AppendAllText($baseStyles, [Environment]::NewLine + [IO.File]::ReadAllText((Join-Path $project 'web/artist-discovery.css')))
$vision = [IO.File]::ReadAllText((Join-Path $project 'web/artist-vision.json'))
$packagedCoreState += [Environment]::NewLine + 'window.PocketApp.artistVision = ' + $vision + ';'
[IO.File]::WriteAllText($indexPath, $packagedIndex)
$injection = [Environment]::NewLine + "window.PocketApp.visualTagsDefault = '" +
    $visualTagsDefault + "';" + [Environment]::NewLine
[IO.File]::WriteAllText($packagedCoreStatePath, $packagedCoreState + $injection,
    (New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false))
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'README.md') -Destination $contents
Copy-Item -LiteralPath (Join-Path $project 'docs/ffdkj-MIT.txt') -Destination $contents
$zipPath = Join-Path $buildPath $zipName
Compress-Archive -LiteralPath $contents -DestinationPath $zipPath -CompressionLevel Optimal
$output = Join-Path $destinationPath $zipName
Move-Item -LiteralPath $zipPath -Destination $output -Force
Get-Item -LiteralPath $output
