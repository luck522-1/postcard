param(
    [Parameter(Mandatory)][string] $Keystore,
    [string] $Alias = 'postcards',
    [string] $BuildToolsVersion = '36.0.0'
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
$tools = Join-Path $sdk "build-tools/$BuildToolsVersion"
$root = (Get-Location).Path
$key = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Keystore)
if ($key.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep the release keystore outside the project folder.'
}
function Invoke-Step {
    param([string] $Command, [string[]] $Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed ($LASTEXITCODE)" }
}
if (!(Test-Path -LiteralPath $key)) {
    New-Item -ItemType Directory -Force (Split-Path -Parent $key) | Out-Null
    $keytool = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin/keytool.exe' } else { 'keytool.exe' }
    Invoke-Step $keytool @('-genkeypair','-v','-keystore',$key,'-storetype','PKCS12','-alias',$Alias,'-keyalg','RSA','-keysize','3072','-validity','10000')
}
Push-Location android
try { Invoke-Step .\gradlew.bat @('assembleRelease') } finally { Pop-Location }
$out = Join-Path $root 'apk-output'
New-Item -ItemType Directory -Force $out | Out-Null
$unsigned = Join-Path $root 'android/app/build/outputs/apk/release/app-release-unsigned.apk'
$aligned = Join-Path $out 'postcards-aligned.apk'
$signed = Join-Path $out 'postcards-release.apk'
Invoke-Step (Join-Path $tools 'zipalign.exe') @('-f','-P','16','4',$unsigned,$aligned)
Invoke-Step (Join-Path $tools 'apksigner.bat') @('sign','--ks',$key,'--ks-key-alias',$Alias,'--out',$signed,$aligned)
Invoke-Step (Join-Path $tools 'apksigner.bat') @('verify','--verbose','--print-certs',$signed)
Write-Host $signed

