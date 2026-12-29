# Optional: Slice the 6 verified v2.4.0 showcase clips from your full recording (20261229-2014-08.6299003.mp4)
# Usage: .\slice-v2.4-clips.ps1 -SourceVideo "C:\path\to\20261229-2014-08.6299003.mp4"
param(
  [Parameter(Mandatory = $true)]
  [string]$SourceVideo
)

$ErrorActionPreference = "Stop"
$Root = (Get-Location).Path
$MediaDir = Join-Path $Root "landing\public\media"

if (-not (Test-Path $SourceVideo)) { throw "Source video not found: $SourceVideo" }
if (-not (Test-Path $MediaDir)) { New-Item -ItemType Directory -Force -Path $MediaDir | Out-Null }

$Clips = @(
  @{ Name = "clip-16-crafts.mp4";   Start = "00:00:00"; Duration = "00:00:26" },
  @{ Name = "clip-living-bg.mp4";   Start = "00:00:28"; Duration = "00:00:21" },
  @{ Name = "clip-glass-shell.mp4"; Start = "00:00:50"; Duration = "00:00:16" },
  @{ Name = "clip-lyrics-modes.mp4";Start = "00:02:07"; Duration = "00:00:34" },
  @{ Name = "clip-auto-pair.mp4";   Start = "00:02:41"; Duration = "00:00:44" },
  @{ Name = "clip-mini-widget.mp4"; Start = "00:03:33"; Duration = "00:00:45" }
)

foreach ($c in $Clips) {
  $out = Join-Path $MediaDir $c.Name
  Write-Host "Encoding $($c.Name) ($($c.Start) + $($c.Duration))..." -ForegroundColor Cyan
  ffmpeg -y -ss $c.Start -i $SourceVideo -t $c.Duration -an -vf "scale='min(1280,iw)':-2,fps=30" -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p -movflags +faststart $out
  Write-Host "  [OK] $out" -ForegroundColor Green
}

Write-Host "All 6 v2.4.0 clips encoded into landing\public\media! Rebuild or push to Netlify to serve them automatically." -ForegroundColor Green
