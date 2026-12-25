# Mayorly: pauses the video somebody watches while an eye break has the screen black, and lets it go on after (MAYOR-115).
# One word a line on stdin, and for each a line on stdout, JSON:
#   pause   {"paused":"chrome"}: what plays was told to pause, through Windows' own list of what does (the one behind the
#           media keys); null: nothing plays, or nothing but music.
#   play    {"played":true}: it goes on; false: somebody has gone on with it or closed it, or nothing was paused.
# Windows does not say of a browser whether it plays a film or a song, so there both wait. The music apps never do.
# After 45 s, or when stdin ends, it is as if somebody had said play, and at the end of stdin this is gone.
# It reads no title, and logs nothing.
#
#   powershell -InputFormat None -File media.ps1
$ErrorActionPreference = 'Stop'
$music = 'spotify|music|itunes|tidal|deezer|foobar|aimp|winamp|audible|podcast|pandora|soundcloud'
$browser = 'chrome|msedge|firefox|308046B0AF4A39CB|brave|opera|vivaldi|aside|arc|browser|iexplore'
function Say($x) { [Console]::Out.WriteLine((ConvertTo-Json $x -Compress)); [Console]::Out.Flush() }

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $kind = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $asTask = @([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  function Wait-For($operation, $type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
    if (-not $task.Wait(3000)) { throw 'Windows did not answer.' }
    $task.Result
  }
  $manager = Wait-For ($kind::RequestAsync()) $kind
} catch {
  [Console]::Error.WriteLine("No list of what plays: $($_.Exception.Message)")
  exit 3
}
Say @{ ready = $true }

$held = @()
function Suspend-Videos {
  if ($script:held.Count) { Say @{ paused = $null }; return }
  $names = @()
  foreach ($s in @($manager.GetSessions())) {
    try {
      $app = [string]$s.SourceAppUserModelId
      $info = $s.GetPlaybackInfo()
      if ([string]$info.PlaybackStatus -ne 'Playing' -or $app -match $music) { continue }
      if ([string]$info.PlaybackType -eq 'Music' -and $app -notmatch $browser) { continue }
      if (Wait-For ($s.TryPauseAsync()) ([bool])) { $script:held += $s; $names += ($app -replace '^.*[\\!]', '' -replace '\.exe$', '') }
    } catch { }
  }
  Say @{ paused = $(if ($names.Count) { $names -join ', ' } else { $null }) }
}
function Resume-Videos {
  $went = $false
  foreach ($s in $script:held) {
    # Playing again: somebody went on with it. Gone: closed.
    try { if ([string]$s.GetPlaybackInfo().PlaybackStatus -eq 'Paused' -and (Wait-For ($s.TryPlayAsync()) ([bool]))) { $went = $true } } catch { }
  }
  $script:held = @()
  Say @{ played = $went }
}

$in = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
while ($true) {
  $line = $in.ReadLineAsync()
  if ($held.Count) { if (-not $line.Wait(45000)) { Resume-Videos } }
  $word = $line.Result
  if ($null -eq $word) { break }
  switch ($word.Trim()) {
    'pause' { Suspend-Videos }
    'play' { Resume-Videos }
  }
}
if ($held.Count) { Resume-Videos }
