param([switch]$Production, [switch]$LocalVerification, [switch]$Online, [ValidatePattern('^(arm64-v8a|x86_64)(,(arm64-v8a|x86_64))*$')][string]$Architectures = 'arm64-v8a')
$ErrorActionPreference = 'Stop'
$mobile = (Resolve-Path (Join-Path $PSScriptRoot '..')).ProviderPath
$oldRequirements = $env:EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED
$releaseBuild = $Production -or $LocalVerification
if ($Production -and $LocalVerification) { throw 'Production and local verification builds must remain separate.' }
if ($LocalVerification -and ($env:FG_MOBILE_TEST_CONFIRM -cne 'yes' -or $env:EXPO_PUBLIC_API_URL -cne 'https://localhost:5443/api' -or !$env:FOODGUARD_LOCAL_TLS_CERT -or !(Test-Path -LiteralPath $env:FOODGUARD_LOCAL_TLS_CERT))) { throw 'Explicitly confirm the isolated loopback target and supply its existing TLS certificate.' }
if ($releaseBuild) {
  foreach ($name in @('EXPO_PUBLIC_API_URL', 'FOODGUARD_ANDROID_MAPS_API_KEY', 'FOODGUARD_GOOGLE_SERVICES_FILE', 'FOODGUARD_ANDROID_KEYSTORE', 'FOODGUARD_ANDROID_STORE_PASSWORD', 'FOODGUARD_ANDROID_KEY_ALIAS', 'FOODGUARD_ANDROID_KEY_PASSWORD')) {
    if (![Environment]::GetEnvironmentVariable($name, 'Process')) { throw "Supply $name explicitly in the build process before creating a production APK." }
  }
  if ($Production -and $env:EXPO_PUBLIC_API_URL -cne 'https://food-guard-iot-temp.onrender.com/api') { throw 'The production API must match the verified website Render API.' }
  if (!(Test-Path -LiteralPath $env:FOODGUARD_GOOGLE_SERVICES_FILE) -or !(Test-Path -LiteralPath $env:FOODGUARD_ANDROID_KEYSTORE)) { throw 'The Firebase Android configuration and release keystore files must exist.' }
  if ($env:FOODGUARD_ANDROID_KEY_ALIAS -eq 'androiddebugkey' -or [IO.Path]::GetFileName($env:FOODGUARD_ANDROID_KEYSTORE) -eq 'debug.keystore') { throw 'A debug signing key cannot create a production APK.' }
}
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }
if (!$sdk) { throw 'Set ANDROID_HOME or ANDROID_SDK_ROOT to the existing Android SDK.' }
$sourceCmake = Join-Path $sdk 'cmake\3.22.1'
$tools = Join-Path $mobile '.expo\mobile-tools'
$archive = Join-Path $tools 'ninja-1.12.1\ninja-win.zip'
$localCmake = Join-Path $tools 'cmake-3.22.1-ninja-1.12.1'
$expectedArchive = 'F550FEC705B6D6FF58F2DB3C374C2277A37691678D6ABA463ADCBB129108467A'
$expectedNinja = '68865C3276D449D746CEA5065FDEC2BAF755D7813E161AB04205B0907B2629B8'
if (!(Test-Path (Join-Path $sourceCmake 'bin\cmake.exe'))) { throw 'Android SDK CMake 3.22.1 is required.' }
if (!(Test-Path $archive) -or (Get-FileHash $archive -Algorithm SHA256).Hash -ne $expectedArchive) {
  throw 'The verified Ninja archive is missing or invalid. Download the official ninja-win.zip for v1.12.1 into mobile/.expo/mobile-tools/ninja-1.12.1 and verify its SHA-256.'
}
if (!(Test-Path (Join-Path $localCmake 'bin\cmake.exe'))) {
  New-Item -ItemType Directory -Path $localCmake -Force | Out-Null
  Copy-Item -Path (Join-Path $sourceCmake '*') -Destination $localCmake -Recurse -Force
}
$ninja = Join-Path $localCmake 'bin\ninja.exe'
if (!(Test-Path $ninja) -or (Get-FileHash $ninja -Algorithm SHA256).Hash -ne $expectedNinja) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($archive)
  try {
    $entry = $zip.GetEntry('ninja.exe')
    if (!$entry) { throw 'Ninja archive has no ninja.exe.' }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $ninja, $true)
  } finally { $zip.Dispose() }
}
if ((Get-FileHash $ninja -Algorithm SHA256).Hash -ne $expectedNinja) { throw 'Ninja binary checksum mismatch.' }
$properties = Join-Path $mobile 'android\local.properties'
$existing = if (Test-Path -LiteralPath $properties) { [IO.File]::ReadAllBytes($properties) } else { $null }
if ($existing -and [Text.Encoding]::UTF8.GetString($existing) -match '(?m)^\s*cmake\.dir\s*[:=]') { throw 'Existing local.properties sets cmake.dir; preserve it and use a separate checkout.' }
$prefix = if ($existing) { [Text.Encoding]::UTF8.GetString($existing) + "`r`n" } else { '' }
$content = $prefix + 'cmake.dir=' + $localCmake.Replace('\', '/') + "`r`n"
$oldRelease = $env:FOODGUARD_RELEASE
$oldVerification = $env:FOODGUARD_LOCAL_VERIFICATION
$oldDotenv = $env:EXPO_NO_DOTENV
$oldCertificate = $env:FOODGUARD_LOCAL_TLS_CERT
try {
  # Match the existing production website feature; the API still enforces its flag.
  if ($Production -and !$env:EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED) { $env:EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED = 'true' }
  [IO.File]::WriteAllText($properties, $content, [Text.UTF8Encoding]::new($false))
  if ($releaseBuild) {
      $env:FOODGUARD_RELEASE = if ($Production) { '1' } else { '0' }
      $env:FOODGUARD_LOCAL_VERIFICATION = if ($LocalVerification) { '1' } else { '0' }
      $env:EXPO_NO_DOTENV = '1'
      if ($Production) { Remove-Item Env:FOODGUARD_LOCAL_TLS_CERT -ErrorAction SilentlyContinue }
      Push-Location $mobile
      try {
        $nativeErrorAction = $ErrorActionPreference
        try {
          $ErrorActionPreference = 'Continue'
          & node node_modules/expo/bin/cli prebuild --platform android --no-install --no-clean 2>&1 | ForEach-Object { Write-Output "$_" }
          $prebuildCode = $LASTEXITCODE
        } finally { $ErrorActionPreference = $nativeErrorAction }
      } finally { Pop-Location }
      if ($prebuildCode -ne 0) { throw 'Production native configuration failed.' }
  }
  Push-Location (Join-Path $mobile 'android')
  $oldBundleDotenv = $env:EXPO_NO_DOTENV
  try {
    if ($releaseBuild) { $env:EXPO_NO_DOTENV = '1' }
    $task = if ($releaseBuild) { ':app:assembleRelease' } else { ':app:assembleDebug' }
    $buildArguments = @($task, "-PreactNativeArchitectures=$Architectures", '--max-workers=2', '--console=plain')
    if (!$Online) { $buildArguments += '--offline' }
    $nativeErrorAction = $ErrorActionPreference
    try {
      # Windows PowerShell treats redirected native stderr as ErrorRecord even
      # for successful tools. Preserve the text and use the actual exit code.
      $ErrorActionPreference = 'Continue'
      & .\gradlew.bat @buildArguments 2>&1 | ForEach-Object { Write-Output "$_" }
      $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $nativeErrorAction }
  } finally { $env:EXPO_NO_DOTENV = $oldBundleDotenv; Pop-Location }
  if ($code -ne 0) { throw "Android build failed ($code)." }
  if ($releaseBuild) {
    $releaseConfig = Get-Content -LiteralPath (Join-Path $mobile 'app.json') -Raw | ConvertFrom-Json
    $releaseVersion = $releaseConfig.expo.version
    if ($releaseVersion -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid release version for APK filename.' }
    $releaseDirectory = Join-Path $mobile 'android\app\build\outputs\apk\release'
    $suffix = if ($LocalVerification) { '-local-verification' } else { '' }
    $versionedApk = Join-Path $releaseDirectory "FoodGuard-v$releaseVersion$suffix.apk"
    Copy-Item -LiteralPath (Join-Path $releaseDirectory 'app-release.apk') -Destination $versionedApk -Force
    Write-Output "Signed APK: $versionedApk"
  }
} finally {
  $env:EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED = $oldRequirements
  $env:FOODGUARD_RELEASE = $oldRelease
  $env:FOODGUARD_LOCAL_VERIFICATION = $oldVerification
  $env:EXPO_NO_DOTENV = $oldDotenv
  $env:FOODGUARD_LOCAL_TLS_CERT = $oldCertificate
  if ((Test-Path -LiteralPath $properties) -and [IO.File]::ReadAllText($properties) -ceq $content) {
    if ($null -ne $existing) { [IO.File]::WriteAllBytes($properties, $existing) } else { Remove-Item -LiteralPath $properties }
  } else { Write-Warning 'local.properties changed during the build; it was left untouched.' }
}
