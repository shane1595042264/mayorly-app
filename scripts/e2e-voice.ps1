# End-to-end: somebody says it, and the desk does it.
#
# What no unit test reaches: the packaged app's voice engine (native code beside the app, electron-builder.yml), its
# models fetched from their release and checked, the process they run in, the hidden page with the microphone, and the
# desk. This starts the packaged app in a profile of its own (MAYORLY_DATA_DIR) with voice on and the desk on alpha,
# and gives Chromium a recording for a microphone, spoken here by Windows' own voice: "Switch to the dishes", a
# question to somebody else in the room, "Switch", "Pause". The first must put "Wash the dishes" on the desk, the
# question must do nothing, the second must go back to alpha, the last must stop the clock, each within two seconds.
#
# CI runs it on a Windows runner (.github/workflows/ci.yml, job voice), never on anyone's own computer: it closes every
# Mayorly it started. About three minutes.
#   npm run build ; npx electron-builder --win dir --x64 --publish never
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/e2e-voice.ps1 [-Exe dist\win-unpacked\Mayorly.exe] [-Out result.json]
param(
  [string]$Exe = '',
  [string]$Out = ''
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $Exe) { $Exe = Join-Path $root 'dist\win-unpacked\Mayorly.exe' }
$t0 = Get-Date
$result = [ordered]@{ ok = $false; error = $null; switches = @(); desk = $null; said = @(); processes = @(); log = @() }
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("mayorly-voice-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $tmp | Out-Null
$log = Join-Path $tmp 'logs\mayorly.log'

function Stop-Mine {
  $mine = @(Get-CimInstance Win32_Process -Filter "Name='Mayorly.exe'" | Where-Object { $_.ExecutablePath -eq $Exe -and $_.CreationDate -ge $t0 })
  foreach ($p in $mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  foreach ($p in $mine) { Wait-Process -Id $p.ProcessId -Timeout 10 -ErrorAction SilentlyContinue }
}
function Wait-Log([string]$pattern, [int]$seconds, [string]$what) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while (-not ((Test-Path $log) -and ((Get-Content $log -Raw) -match $pattern))) {
    if ((Get-Date) -gt $deadline) { throw "$what did not come within $seconds seconds." }
    Start-Sleep -Milliseconds 300
  }
}

try {
  if (-not (Test-Path $Exe)) { throw "No app at ${Exe}: npm run build, then npx electron-builder --win dir --x64 --publish never." }

  $Exe = (Resolve-Path $Exe).Path

  # What is said, with the quiet between that a room has.
  Add-Type -AssemblyName System.Speech
  $wav = Join-Path $tmp 'said.wav'
  $speak = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $speak.SetOutputToWaveFile($wav, (New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)))
  $said = New-Object System.Speech.Synthesis.PromptBuilder
  $said.AppendBreak([TimeSpan]::FromSeconds(6))
  foreach ($line in 'Switch to the dishes.', 'Are you done with the kitchen yet?', 'Switch.', 'Pause.') {
    $said.AppendText($line)
    $said.AppendBreak([TimeSpan]::FromSeconds(5))
  }
  $speak.Speak($said)
  $speak.Dispose()

  # The save: written by the app's own reducer, like any save.
  $env:E2E_VOICE_SEED = $tmp
  Push-Location $root
  try { & npx vitest run src/shared/voice.test.ts -t 'writes the e2e seed' | Out-Null } finally { Pop-Location; Remove-Item Env:E2E_VOICE_SEED }
  if (-not (Test-Path (Join-Path $tmp 'mayorly.json'))) { throw 'No seed was written.' }
  $seed = (Get-Content (Join-Path $tmp 'mayorly.json') -Raw | ConvertFrom-Json).state

  $env:MAYORLY_DATA_DIR = $tmp
  $env:MAYORLY_DEBUG = '1'
  try {
    $proc = Start-Process -FilePath $Exe -PassThru -ArgumentList '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', "`"--use-file-for-fake-audio-capture=$wav%noloop`""
    Wait-Log 'packaged=' 60 'The app'
    if ($proc.HasExited) { throw "The app quit at start, code $($proc.ExitCode)." }
    # 163 MB of models, checked, then loaded.
    Wait-Log '\[voice\] its models are here' 240 'The models'
    Wait-Log '\[voice\] listening on' 60 'Listening'
    Start-Sleep -Seconds 32
    # What it costs while it listens, over ten quiet seconds.
    $mine = @(Get-Process -Name Mayorly | Where-Object { $_.Path -eq $Exe })
    $before = @{}
    foreach ($p in $mine) { $before[$p.Id] = $p.TotalProcessorTime.TotalMilliseconds }
    Start-Sleep -Seconds 10
    $result.processes = @(Get-Process -Name Mayorly | Where-Object { $_.Path -eq $Exe -and $before.ContainsKey($_.Id) } | ForEach-Object {
        '{0}: {1:N1}% of a core, {2:N0} MB' -f $_.Id, (($_.TotalProcessorTime.TotalMilliseconds - $before[$_.Id]) / 100), ($_.WorkingSet64 / 1MB)
      })
  } finally {
    Remove-Item Env:MAYORLY_DATA_DIR -ErrorAction SilentlyContinue
    Remove-Item Env:MAYORLY_DEBUG -ErrorAction SilentlyContinue
  }

  $file = Join-Path $tmp 'switches.jsonl'
  $byVoice = @(if (Test-Path $file) { Get-Content $file | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { $_.cause -eq 'voice' } })
  $result.switches = @($byVoice | ForEach-Object { "$($_.via): $($_.from.title) -> $($_.to.title)" })
  $desk = (Get-Content (Join-Path $tmp 'mayorly.json') -Raw | ConvertFrom-Json).state.desk
  $on = ($seed.entries | Where-Object { $_.id -eq $desk.block.entryId }).title
  $result.desk = "$($desk.status) $on"
  $result.said = @(Get-Content $log | Where-Object { $_ -match '\[voice\]' } | ForEach-Object { [string]$_ })
  $lags = @($result.said | ForEach-Object { if ($_ -match '(\d+) ms ago') { [int]$Matches[1] } })
  $result.ok = $byVoice.Count -eq 2 -and $byVoice[0].to.title -eq 'Wash the dishes' -and $byVoice[1].to.title -eq 'Alpha' -and $result.desk -eq 'paused Alpha' -and $lags.Count -ge 3 -and @($lags | Where-Object { $_ -gt 2000 }).Count -eq 0
} catch {
  $result.error = $_.Exception.Message
} finally {
  Stop-Mine
  if (Test-Path $log) { $result.log = @(Get-Content $log -Tail 80 | ForEach-Object { [string]$_ }) }
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

$json = $result | ConvertTo-Json -Depth 5
if ($Out) { $json | Set-Content -Encoding utf8 $Out } else { $json }
if ($result.ok) { exit 0 } else { exit 1 }
