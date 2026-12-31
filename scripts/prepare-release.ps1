[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$Tag,

  [ValidateSet('check-versions', 'prepare', 'verify-staged', 'check-remote', 'upload-draft', 'verify-draft', 'publish')]
  [string]$Mode = 'prepare',

  [string]$Repository = 'ItsRudraksh/vinyldeck',
  [string]$BundleDir = 'src-tauri/target/release/bundle',
  [string]$OutDir = 'release-artifacts',
  [string]$ChangelogPath = 'CHANGELOG.md',
  [string]$PubDate = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$RepoRoot = (Get-Location).Path
$StrictTagPattern = '^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$'
$RepoPattern = '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'

function Resolve-RepoPath {
  param([Parameter(Mandatory = $true)][string]$Path)
  if ([System.IO.Path]::IsPathRooted($Path)) {
    return [System.IO.Path]::GetFullPath($Path)
  }
  return [System.IO.Path]::GetFullPath((Join-Path $RepoRoot $Path))
}

function Write-Utf8LfFile {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$Content
  )
  $normalized = $Content -replace "`r`n", "`n" -replace "`r", "`n"
  if (-not $normalized.EndsWith("`n")) {
    $normalized += "`n"
  }
  [System.IO.File]::WriteAllText($Path, $normalized, $Utf8NoBom)
}

function Read-Utf8LfText {
  param([Parameter(Mandatory = $true)][string]$Path)
  return ([System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8) -replace "`r`n", "`n" -replace "`r", "`n")
}

function Get-ValidatedVersion {
  param([Parameter(Mandatory = $true)][string]$ReleaseTag)
  if ($ReleaseTag -cnotmatch $StrictTagPattern) {
    throw "Invalid stable release tag '$ReleaseTag'. Expected strict semver format vX.Y.Z (no prerelease or build metadata)."
  }
  return $ReleaseTag.Substring(1)
}

function Sort-Ordinal {
  param([Parameter(Mandatory = $true)][string[]]$Items)
  $arr = [string[]]@($Items)
  [System.Array]::Sort($arr, [System.StringComparer]::Ordinal)
  return $arr
}

function Get-ExpectedArtifactNames {
  param([Parameter(Mandatory = $true)][string]$Version)
  $nsisExe = "VinylDeck_${Version}_x64-setup.exe"
  $msiFile = "VinylDeck_${Version}_x64_en-US.msi"
  return [ordered]@{
    NsisExe      = $nsisExe
    NsisSig      = "$nsisExe.sig"
    MsiFile      = $msiFile
    MsiSig       = "$msiFile.sig"
    Manifest     = 'latest.json'
    Checksums    = 'SHA256SUMS'
    AllAssets    = @($nsisExe, "$nsisExe.sig", $msiFile, "$msiFile.sig", 'latest.json', 'SHA256SUMS')
    HashedAssets = (Sort-Ordinal -Items @($nsisExe, "$nsisExe.sig", $msiFile, "$msiFile.sig", 'latest.json'))
  }
}

function Get-LowerSha256 {
  param([Parameter(Mandatory = $true)][string]$Path)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    $bytes = $sha.ComputeHash($stream)
    return ([System.BitConverter]::ToString($bytes) -replace '-', '').ToLowerInvariant()
  } finally {
    $stream.Dispose()
    $sha.Dispose()
  }
}

function Assert-VersionsSynced {
  param([Parameter(Mandatory = $true)][string]$Version)

  $mismatches = New-Object System.Collections.Generic.List[string]

  # 1. package.json
  $pkgPath = Resolve-RepoPath 'package.json'
  $pkg = (Read-Utf8LfText $pkgPath) | ConvertFrom-Json
  if ($pkg.version -ne $Version) {
    $mismatches.Add("package.json: expected '$Version', got '$($pkg.version)'")
  }

  # 2. package-lock.json (supports empty-string "" key in both PS 5.1 and pwsh 7+)
  $lockPath = Resolve-RepoPath 'package-lock.json'
  $lockText = Read-Utf8LfText $lockPath
  if ($PSVersionTable.PSVersion.Major -ge 6) {
    $lock = $lockText | ConvertFrom-Json -AsHashtable
  } else {
    Add-Type -AssemblyName System.Web.Extensions
    $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $serializer.MaxJsonLength = [int]::MaxValue
    $lock = $serializer.DeserializeObject($lockText)
  }
  $lockTopVer = if ($lock.ContainsKey('version')) { [string]$lock['version'] } else { '<missing>' }
  if ($lockTopVer -ne $Version) {
    $mismatches.Add("package-lock.json (.version): expected '$Version', got '$lockTopVer'")
  }
  $lockRootVer = if ($lock.ContainsKey('packages') -and $null -ne $lock['packages'] -and $lock['packages'].ContainsKey('')) {
    [string]$lock['packages']['']['version']
  } else {
    '<missing>'
  }
  if ($lockRootVer -ne $Version) {
    $mismatches.Add("package-lock.json (.packages[''].version): expected '$Version', got '$lockRootVer'")
  }

  # 3. src-tauri/tauri.conf.json
  $tauriConfPath = Resolve-RepoPath 'src-tauri/tauri.conf.json'
  $tauriConf = (Read-Utf8LfText $tauriConfPath) | ConvertFrom-Json
  if ($tauriConf.version -ne $Version) {
    $mismatches.Add("src-tauri/tauri.conf.json: expected '$Version', got '$($tauriConf.version)'")
  }

  # 4. src-tauri/Cargo.toml
  $cargoTomlPath = Resolve-RepoPath 'src-tauri/Cargo.toml'
  $cargoToml = Read-Utf8LfText $cargoTomlPath
  $cargoPkgMatch = [regex]::Match($cargoToml, '(?ms)^\[package\]\s*(.*?)(?=^\[|\z)')
  $cargoVerMatch = if ($cargoPkgMatch.Success) {
    [regex]::Match($cargoPkgMatch.Groups[1].Value, '(?m)^version\s*=\s*"([^"]+)"\s*$')
  } else {
    [System.Text.RegularExpressions.Match]::Empty
  }
  if (-not $cargoVerMatch.Success -or $cargoVerMatch.Groups[1].Value -ne $Version) {
    $got = if ($cargoVerMatch.Success) { $cargoVerMatch.Groups[1].Value } else { '<missing>' }
    $mismatches.Add("src-tauri/Cargo.toml: expected '$Version', got '$got'")
  }

  # 5. src-tauri/Cargo.lock (if present and contains vinyldeck package)
  $cargoLockPath = Resolve-RepoPath 'src-tauri/Cargo.lock'
  if (Test-Path -LiteralPath $cargoLockPath) {
    $cargoLock = Read-Utf8LfText $cargoLockPath
    $lockMatch = [regex]::Match($cargoLock, '(?ms)^\[\[package\]\]\s*\nname\s*=\s*"vinyldeck"\s*\nversion\s*=\s*"([^"]+)"')
    if (-not $lockMatch.Success -or $lockMatch.Groups[1].Value -ne $Version) {
      $got = if ($lockMatch.Success) { $lockMatch.Groups[1].Value } else { '<missing>' }
      $mismatches.Add("src-tauri/Cargo.lock: expected '$Version', got '$got'")
    }
  }

  # 6. src-tauri/src/lyrics/mod.rs user-agent
  $lyricsPath = Resolve-RepoPath 'src-tauri/src/lyrics/mod.rs'
  $lyricsText = Read-Utf8LfText $lyricsPath
  $uaMatch = [regex]::Match($lyricsText, '\.user_agent\("VinylDeck/([^" ]+)')
  if (-not $uaMatch.Success -or $uaMatch.Groups[1].Value -ne $Version) {
    $got = if ($uaMatch.Success) { $uaMatch.Groups[1].Value } else { '<missing>' }
    $mismatches.Add("src-tauri/src/lyrics/mod.rs: expected User-Agent 'VinylDeck/$Version', got '$got'")
  }

  # 7. src/components/Settings/index.tsx About line
  $settingsPath = Resolve-RepoPath 'src/components/Settings/index.tsx'
  $settingsText = Read-Utf8LfText $settingsPath
  $aboutMatch = [regex]::Match($settingsText, '<span>VinylDeck\s+([^<]+)</span>')
  if (-not $aboutMatch.Success -or $aboutMatch.Groups[1].Value -ne $Version) {
    $got = if ($aboutMatch.Success) { $aboutMatch.Groups[1].Value } else { '<missing>' }
    $mismatches.Add("src/components/Settings/index.tsx: expected About 'VinylDeck $Version', got '$got'")
  }

  if ($mismatches.Count -gt 0) {
    $details = ($mismatches | ForEach-Object { "  - $_" }) -join "`n"
    throw "Version mismatch detected for release ${Version}:`n$details"
  }

  Write-Host "OK: All version sources match $Version."
}

function Get-ChangelogReleaseNotes {
  param(
    [Parameter(Mandatory = $true)][string]$Version,
    [Parameter(Mandatory = $true)][string]$Path
  )
  $resolved = Resolve-RepoPath $Path
  if (-not (Test-Path -LiteralPath $resolved)) {
    throw "Changelog file not found: $resolved"
  }
  $text = Read-Utf8LfText $resolved
  $escaped = [regex]::Escape($Version)
  $match = [regex]::Match(
    $text,
    "(?ms)^## \[$escaped\][^\n]*\n(.*?)(?=^## \[|\z)"
  )
  if (-not $match.Success) {
    throw "CHANGELOG.md does not contain a section heading matching '## [$Version]'."
  }
  $notes = $match.Groups[1].Value.Trim()
  if ([string]::IsNullOrWhiteSpace($notes)) {
    throw "CHANGELOG.md section '## [$Version]' is empty."
  }
  return $notes
}

function Get-StablePubDateUtc {
  param(
    [Parameter(Mandatory = $true)][string]$ReleaseTag,
    [string]$Override
  )
  $raw = $Override
  if ([string]::IsNullOrWhiteSpace($raw)) {
    $prevPref = $ErrorActionPreference
    try {
      $ErrorActionPreference = 'Continue'
      $null = & git rev-parse --verify --quiet "refs/tags/$ReleaseTag" 2>$null
      $ref = if ($LASTEXITCODE -eq 0) { "refs/tags/$ReleaseTag" } else { 'HEAD' }
      $gitDate = (& git show -s --format=%cI $ref 2>$null)
      if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($gitDate)) {
        throw "Failed to derive stable pub_date from git ref '$ref'."
      }
      $raw = $gitDate.Trim()
    } finally {
      $ErrorActionPreference = $prevPref
    }
  }
  $dto = [System.DateTimeOffset]::Parse(
    $raw,
    [System.Globalization.CultureInfo]::InvariantCulture,
    [System.Globalization.DateTimeStyles]::RoundtripKind
  )
  return $dto.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ', [System.Globalization.CultureInfo]::InvariantCulture)
}

function Assert-TauriSignatureFile {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$ExpectedVersion
  )
  if (-not (Test-Path -LiteralPath $Path)) {
    throw "Missing updater signature file: $Path"
  }
  $sig = (Read-Utf8LfText $Path).Trim()
  if ([string]::IsNullOrWhiteSpace($sig)) {
    throw "Updater signature file is empty: $Path"
  }
  $decodedBytes = [System.Convert]::FromBase64String($sig)
  $decodedText = [System.Text.Encoding]::UTF8.GetString($decodedBytes)
  $lines = $decodedText -split "`r?`n"
  if ($lines.Count -lt 4) {
    throw "Updater signature file does not contain expected minisign structure: $Path"
  }
  $trustedMatch = [regex]::Match($lines[2], '\tversion:([^\s\t]+)')
  if (-not $trustedMatch.Success -or $trustedMatch.Groups[1].Value -cne $ExpectedVersion) {
    throw "Updater signature '$Path' must be signed for version '$ExpectedVersion'."
  }
  return $sig
}

function Parse-Sha256Sums {
  param([Parameter(Mandatory = $true)][string]$Path)
  $entries = [ordered]@{}
  $lines = (Read-Utf8LfText $Path) -split "`n"
  foreach ($line in $lines) {
    if ([string]::IsNullOrWhiteSpace($line)) {
      continue
    }
    $m = [regex]::Match($line, '^([0-9a-f]{64})  ([^/\s\\]+)$')
    if (-not $m.Success) {
      throw "Malformed line in SHA256SUMS: '$line'"
    }
    $hash = $m.Groups[1].Value
    $file = $m.Groups[2].Value
    if ($entries.Contains($file)) {
      throw "Duplicate entry in SHA256SUMS for '$file'."
    }
    $entries[$file] = $hash
  }
  return $entries
}

function Assert-StagedArtifacts {
  param(
    [Parameter(Mandatory = $true)][string]$ReleaseTag,
    [Parameter(Mandatory = $true)][string]$Version,
    [Parameter(Mandatory = $true)][string]$Repo,
    [Parameter(Mandatory = $true)][string]$ArtifactsDir
  )
  $names = Get-ExpectedArtifactNames -Version $Version
  $resolvedOut = Resolve-RepoPath $ArtifactsDir
  if (-not (Test-Path -LiteralPath $resolvedOut)) {
    throw "Staged artifacts directory not found: $resolvedOut"
  }

  $notesPath = Join-Path $resolvedOut 'release-notes.md'
  if (-not (Test-Path -LiteralPath $notesPath) -or [string]::IsNullOrWhiteSpace((Read-Utf8LfText $notesPath))) {
    throw "Missing or empty release notes file: $notesPath"
  }

  foreach ($fileName in $names.AllAssets) {
    $filePath = Join-Path $resolvedOut $fileName
    if (-not (Test-Path -LiteralPath $filePath)) {
      throw "Missing staged release asset: $filePath"
    }
    if ((Get-Item -LiteralPath $filePath).Length -le 0) {
      throw "Staged release asset is empty: $filePath"
    }
  }

  # Validate no unexpected extra files beyond AllAssets + release-notes.md
  $allowedFiles = @($names.AllAssets) + @('release-notes.md')
  $actualFiles = Get-ChildItem -LiteralPath $resolvedOut -File | Select-Object -ExpandProperty Name
  $unexpected = @($actualFiles | Where-Object { $allowedFiles -notcontains $_ })
  if ($unexpected.Count -gt 0) {
    throw "Unexpected files in staged output directory '$resolvedOut': $($unexpected -join ', ')"
  }

  # Validate signatures match expected version
  $nsisSig = Assert-TauriSignatureFile -Path (Join-Path $resolvedOut $names.NsisSig) -ExpectedVersion $Version
  $msiSig = Assert-TauriSignatureFile -Path (Join-Path $resolvedOut $names.MsiSig) -ExpectedVersion $Version

  # Validate latest.json schema, keys, URLs, signatures, and pub_date
  $manifestPath = Join-Path $resolvedOut $names.Manifest
  $manifest = (Read-Utf8LfText $manifestPath) | ConvertFrom-Json
  if ($manifest.version -ne $Version) {
    throw "latest.json version mismatch: expected '$Version', got '$($manifest.version)'."
  }
  if ([string]::IsNullOrWhiteSpace($manifest.notes)) {
    throw "latest.json notes must not be empty."
  }
  $null = [System.DateTimeOffset]::Parse(
    [string]$manifest.pub_date,
    [System.Globalization.CultureInfo]::InvariantCulture,
    [System.Globalization.DateTimeStyles]::RoundtripKind
  )

  $platformProps = @(Sort-Ordinal -Items @($manifest.platforms.PSObject.Properties.Name))
  $expectedPlatforms = @('windows-x86_64-msi', 'windows-x86_64-nsis')
  if (($platformProps -join ',') -ne ($expectedPlatforms -join ',')) {
    throw "latest.json platforms mismatch: expected '$($expectedPlatforms -join ', ')', got '$($platformProps -join ', ')'."
  }

  $expectedNsisUrl = "https://github.com/$Repo/releases/download/$ReleaseTag/$($names.NsisExe)"
  $expectedMsiUrl = "https://github.com/$Repo/releases/download/$ReleaseTag/$($names.MsiFile)"
  if ($manifest.platforms.'windows-x86_64-nsis'.url -ne $expectedNsisUrl) {
    throw "latest.json windows-x86_64-nsis URL mismatch: expected '$expectedNsisUrl'."
  }
  if ($manifest.platforms.'windows-x86_64-nsis'.signature -ne $nsisSig) {
    throw "latest.json windows-x86_64-nsis signature does not match $($names.NsisSig)."
  }
  if ($manifest.platforms.'windows-x86_64-msi'.url -ne $expectedMsiUrl) {
    throw "latest.json windows-x86_64-msi URL mismatch: expected '$expectedMsiUrl'."
  }
  if ($manifest.platforms.'windows-x86_64-msi'.signature -ne $msiSig) {
    throw "latest.json windows-x86_64-msi signature does not match $($names.MsiSig)."
  }

  # Validate SHA256SUMS covers exact hashed set and matches file digests
  $sumsPath = Join-Path $resolvedOut $names.Checksums
  $sums = Parse-Sha256Sums -Path $sumsPath
  $sumKeys = @(Sort-Ordinal -Items @($sums.Keys))
  if (($sumKeys -join ',') -ne ($names.HashedAssets -join ',')) {
    throw "SHA256SUMS file set mismatch: expected '$($names.HashedAssets -join ', ')', got '$($sumKeys -join ', ')'."
  }
  foreach ($fileName in $names.HashedAssets) {
    $actualHash = Get-LowerSha256 -Path (Join-Path $resolvedOut $fileName)
    if ($sums[$fileName] -ne $actualHash) {
      throw "SHA256SUMS mismatch for '$fileName': expected '$($sums[$fileName])', got '$actualHash'."
    }
  }

  Write-Host "OK: Staged release artifacts verified for $ReleaseTag ($($names.AllAssets.Count) assets)."
}

function Get-RemoteReleaseState {
  param(
    [Parameter(Mandatory = $true)][string]$ReleaseTag,
    [Parameter(Mandatory = $true)][string]$Repo
  )
  $prevPref = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $raw = & gh release view $ReleaseTag --repo $Repo --json tagName,isDraft,isPrerelease,assets 2>&1
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevPref
  }

  if ($exitCode -ne 0) {
    $errText = ($raw | Out-String).Trim()
    if ($errText -match '(?i)release not found') {
      return $null
    }
    throw "Failed to inspect GitHub release '$ReleaseTag' in '$Repo': $errText"
  }

  return ($raw | Out-String) | ConvertFrom-Json
}

function Assert-RemoteNotPublished {
  param(
    [Parameter(Mandatory = $true)][string]$ReleaseTag,
    [Parameter(Mandatory = $true)][string]$Repo
  )
  $release = Get-RemoteReleaseState -ReleaseTag $ReleaseTag -Repo $Repo
  if ($null -eq $release) {
    Write-Host "OK: No existing GitHub release found for $ReleaseTag."
    return $null
  }
  if (-not $release.isDraft) {
    throw "Refusing to overwrite published GitHub release '$ReleaseTag' in '$Repo'."
  }
  Write-Host "OK: Existing draft release found for $ReleaseTag (safe to update draft)."
  return $release
}

function Invoke-VerifyDraft {
  param(
    [Parameter(Mandatory = $true)][string]$ReleaseTag,
    [Parameter(Mandatory = $true)][string]$Version,
    [Parameter(Mandatory = $true)][string]$Repo,
    [Parameter(Mandatory = $true)][string]$ArtifactsDir
  )
  Assert-StagedArtifacts -ReleaseTag $ReleaseTag -Version $Version -Repo $Repo -ArtifactsDir $ArtifactsDir
  $names = Get-ExpectedArtifactNames -Version $Version
  $resolvedOut = Resolve-RepoPath $ArtifactsDir
  $release = Get-RemoteReleaseState -ReleaseTag $ReleaseTag -Repo $Repo

  if ($null -eq $release) {
    throw "Draft release '$ReleaseTag' does not exist in '$Repo'."
  }
  if (-not $release.isDraft) {
    throw "Release '$ReleaseTag' in '$Repo' is already published (expected draft before promotion)."
  }
  if ($release.isPrerelease) {
    throw "Draft release '$ReleaseTag' in '$Repo' is marked as prerelease (expected stable)."
  }

  $expectedNames = @(Sort-Ordinal -Items @($names.AllAssets))
  $remoteNames = @(Sort-Ordinal -Items @($release.assets | ForEach-Object { $_.name }))
  if (($remoteNames -join ',') -ne ($expectedNames -join ',')) {
    throw "Draft asset set mismatch for '$ReleaseTag'. Expected: [$($expectedNames -join ', ')], got: [$($remoteNames -join ', ')]."
  }

  $sums = Parse-Sha256Sums -Path (Join-Path $resolvedOut $names.Checksums)
  $tempDir = $null
  try {
    foreach ($asset in $release.assets) {
      $localPath = Join-Path $resolvedOut $asset.name
      $localItem = Get-Item -LiteralPath $localPath
      if ([int64]$asset.size -ne [int64]$localItem.Length) {
        throw "Draft asset size mismatch for '$($asset.name)': remote=$($asset.size), local=$($localItem.Length)."
      }

      $expectedSha = if ($sums.Contains($asset.name)) {
        $sums[$asset.name]
      } else {
        Get-LowerSha256 -Path $localPath
      }

      $remoteDigest = if ($null -ne $asset.PSObject.Properties['digest']) { [string]$asset.digest } else { '' }
      if ($remoteDigest -match '^sha256:([0-9a-fA-F]{64})$') {
        $remoteSha = $Matches[1].ToLowerInvariant()
      } else {
        if ($null -eq $tempDir) {
          $tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("vinyldeck-verify-" + [System.Guid]::NewGuid().ToString('N'))
          New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
        }
        & gh release download $ReleaseTag --repo $Repo --pattern $asset.name --dir $tempDir --clobber
        if ($LASTEXITCODE -ne 0) {
          throw "Failed to download draft asset '$($asset.name)' for digest verification."
        }
        $remoteSha = Get-LowerSha256 -Path (Join-Path $tempDir $asset.name)
      }

      if ($remoteSha -ne $expectedSha) {
        throw "Draft asset SHA-256 mismatch for '$($asset.name)': remote=$remoteSha, expected=$expectedSha."
      }
    }
  } finally {
    if ($null -ne $tempDir -and (Test-Path -LiteralPath $tempDir)) {
      Remove-Item -LiteralPath $tempDir -Recurse -Force
    }
  }

  Write-Host "OK: Draft release $ReleaseTag verified ($($expectedNames.Count) assets, sizes and SHA-256 digests match)."
}

# --- Entrypoint ---
if ($Repository -cnotmatch $RepoPattern) {
  throw "Invalid repository '$Repository'. Expected owner/repo."
}
$Version = Get-ValidatedVersion -ReleaseTag $Tag

switch ($Mode) {
  'check-versions' {
    Assert-VersionsSynced -Version $Version
    $null = Get-ChangelogReleaseNotes -Version $Version -Path $ChangelogPath
    Write-Host "OK: CHANGELOG.md contains non-empty notes for $Version."
  }

  'prepare' {
    Assert-VersionsSynced -Version $Version
    $notes = Get-ChangelogReleaseNotes -Version $Version -Path $ChangelogPath
    $stablePubDate = Get-StablePubDateUtc -ReleaseTag $Tag -Override $PubDate
    $names = Get-ExpectedArtifactNames -Version $Version

    $resolvedBundle = Resolve-RepoPath $BundleDir
    $srcNsisExe = Join-Path $resolvedBundle "nsis\$($names.NsisExe)"
    $srcNsisSig = Join-Path $resolvedBundle "nsis\$($names.NsisSig)"
    $srcMsiFile = Join-Path $resolvedBundle "msi\$($names.MsiFile)"
    $srcMsiSig  = Join-Path $resolvedBundle "msi\$($names.MsiSig)"

    foreach ($p in @($srcNsisExe, $srcNsisSig, $srcMsiFile, $srcMsiSig)) {
      if (-not (Test-Path -LiteralPath $p)) {
        throw "Required build artifact not found: $p"
      }
      if ((Get-Item -LiteralPath $p).Length -le 0) {
        throw "Required build artifact is empty: $p"
      }
    }

    $nsisSig = Assert-TauriSignatureFile -Path $srcNsisSig -ExpectedVersion $Version
    $msiSig = Assert-TauriSignatureFile -Path $srcMsiSig -ExpectedVersion $Version

    $resolvedOut = Resolve-RepoPath $OutDir
    if (-not (Test-Path -LiteralPath $resolvedOut)) {
      New-Item -ItemType Directory -Path $resolvedOut -Force | Out-Null
    }

    Copy-Item -LiteralPath $srcNsisExe -Destination (Join-Path $resolvedOut $names.NsisExe) -Force
    Copy-Item -LiteralPath $srcNsisSig -Destination (Join-Path $resolvedOut $names.NsisSig) -Force
    Copy-Item -LiteralPath $srcMsiFile -Destination (Join-Path $resolvedOut $names.MsiFile) -Force
    Copy-Item -LiteralPath $srcMsiSig  -Destination (Join-Path $resolvedOut $names.MsiSig)  -Force

    Write-Utf8LfFile -Path (Join-Path $resolvedOut 'release-notes.md') -Content $notes

    $manifestObj = [ordered]@{
      version   = $Version
      notes     = $notes
      pub_date  = $stablePubDate
      platforms = [ordered]@{
        'windows-x86_64-nsis' = [ordered]@{
          signature = $nsisSig
          url       = "https://github.com/$Repository/releases/download/$Tag/$($names.NsisExe)"
        }
        'windows-x86_64-msi'  = [ordered]@{
          signature = $msiSig
          url       = "https://github.com/$Repository/releases/download/$Tag/$($names.MsiFile)"
        }
      }
    }
    $manifestJson = $manifestObj | ConvertTo-Json -Depth 5
    Write-Utf8LfFile -Path (Join-Path $resolvedOut $names.Manifest) -Content $manifestJson

    $sumLines = foreach ($fileName in $names.HashedAssets) {
      $hash = Get-LowerSha256 -Path (Join-Path $resolvedOut $fileName)
      "$hash  $fileName"
    }
    Write-Utf8LfFile -Path (Join-Path $resolvedOut $names.Checksums) -Content ($sumLines -join "`n")

    Assert-StagedArtifacts -ReleaseTag $Tag -Version $Version -Repo $Repository -ArtifactsDir $resolvedOut
  }

  'verify-staged' {
    Assert-StagedArtifacts -ReleaseTag $Tag -Version $Version -Repo $Repository -ArtifactsDir $OutDir
  }

  'check-remote' {
    $null = Assert-RemoteNotPublished -ReleaseTag $Tag -Repo $Repository
  }

  'upload-draft' {
    Assert-StagedArtifacts -ReleaseTag $Tag -Version $Version -Repo $Repository -ArtifactsDir $OutDir
    $names = Get-ExpectedArtifactNames -Version $Version
    $resolvedOut = Resolve-RepoPath $OutDir
    $notesPath = Join-Path $resolvedOut 'release-notes.md'
    $assetPaths = @($names.AllAssets | ForEach-Object { Join-Path $resolvedOut $_ })

    $existing = Assert-RemoteNotPublished -ReleaseTag $Tag -Repo $Repository
    if ($null -eq $existing) {
      & gh release create $Tag --repo $Repository --draft --verify-tag --title "VinylDeck $Tag" --notes-file $notesPath @assetPaths
      if ($LASTEXITCODE -ne 0) {
        throw "Failed to create draft release '$Tag'."
      }
      Write-Host "OK: Created draft release $Tag with $($assetPaths.Count) assets."
    } else {
      # Re-check immediately before modifying draft assets
      $null = Assert-RemoteNotPublished -ReleaseTag $Tag -Repo $Repository
      foreach ($asset in $existing.assets) {
        if ($names.AllAssets -notcontains $asset.name) {
          & gh release delete-asset $Tag $asset.name --repo $Repository --yes
          if ($LASTEXITCODE -ne 0) {
            throw "Failed to remove stale draft asset '$($asset.name)' from '$Tag'."
          }
        }
      }
      & gh release edit $Tag --repo $Repository --draft --title "VinylDeck $Tag" --notes-file $notesPath
      if ($LASTEXITCODE -ne 0) {
        throw "Failed to update draft release metadata for '$Tag'."
      }
      & gh release upload $Tag @assetPaths --repo $Repository --clobber
      if ($LASTEXITCODE -ne 0) {
        throw "Failed to upload assets to existing draft release '$Tag'."
      }
      Write-Host "OK: Updated existing draft release $Tag with $($assetPaths.Count) assets."
    }
  }

  'verify-draft' {
    Invoke-VerifyDraft -ReleaseTag $Tag -Version $Version -Repo $Repository -ArtifactsDir $OutDir
  }

  'publish' {
    Invoke-VerifyDraft -ReleaseTag $Tag -Version $Version -Repo $Repository -ArtifactsDir $OutDir
    & gh release edit $Tag --repo $Repository --draft=false --prerelease=false --latest
    if ($LASTEXITCODE -ne 0) {
      throw "Failed to publish draft release '$Tag' as latest."
    }
    Write-Host "OK: Published VinylDeck $Tag as latest release."
  }
}
