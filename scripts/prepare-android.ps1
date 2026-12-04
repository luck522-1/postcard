$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Invoke-Step {
    param([string] $Command, [string[]] $Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed ($LASTEXITCODE)" }
}

$gift = Get-Content -Raw -Encoding utf8 gift.json | ConvertFrom-Json
$config = Get-Content -Raw -Encoding utf8 capacitor.config.json | ConvertFrom-Json
$config.appName = $gift.appName
[IO.File]::WriteAllText((Resolve-Path capacitor.config.json).Path, ($config | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
$runtime = @('@capacitor/core@8.0.0', '@capacitor/android@8.0.0', '@capacitor/filesystem@8.0.0', '@capacitor/share@8.0.0', '@capacitor/app@8.0.0')
Invoke-Step npm.cmd (@('install', '--save-exact') + $runtime)
Invoke-Step npm.cmd @('install', '--save-dev', '--save-exact', '@capacitor/cli@8.0.0')
Invoke-Step npm.cmd @('run', 'build:android')
if (!(Test-Path android)) { Invoke-Step npx.cmd @('cap', 'add', 'android') }
Invoke-Step npx.cmd @('cap', 'sync', 'android')

$nativeRoot = 'android/app/src/main'
$activity = "$nativeRoot/java/io/github/luck5221/postcards/MainActivity.java"
if (!(Test-Path -LiteralPath $activity)) { throw 'MainActivity does not match the configured application ID.' }
Copy-Item android-res/styles.xml "$nativeRoot/res/values/styles.xml" -Force
Copy-Item android-res/postcard_launcher.xml "$nativeRoot/res/drawable/postcard_launcher.xml" -Force
Copy-Item android-res/file_paths.xml "$nativeRoot/res/xml/file_paths.xml" -Force
$stringsPath = "$nativeRoot/res/values/strings.xml"
[xml]$strings = Get-Content -Raw -Encoding utf8 $stringsPath
foreach ($entry in $strings.resources.string) {
    if ($entry.name -in 'app_name','title_activity_main') { $entry.InnerText = $gift.appName }
}
$strings.Save((Resolve-Path $stringsPath).Path)
Copy-Item android-res/GiftInfo.java (Join-Path (Split-Path $activity) 'GiftInfo.java') -Force
Copy-Item android-res/MainActivity.java $activity -Force
$manifestPath = "$nativeRoot/AndroidManifest.xml"
$manifest = Get-Content -Raw -Encoding utf8 $manifestPath
$manifest = $manifest.Replace('@mipmap/ic_launcher_round','@drawable/postcard_launcher').Replace('@mipmap/ic_launcher','@drawable/postcard_launcher')
$manifest = $manifest.Replace('android:allowBackup="true"', 'android:allowBackup="false"')
Set-Content -LiteralPath $manifestPath -Encoding utf8 $manifest
Write-Host 'Android project prepared.'

