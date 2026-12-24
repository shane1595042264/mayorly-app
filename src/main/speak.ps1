# Mayorly: the voice it asks its questions with (MAYOR-88), this computer's own. It makes the sound and hands it over;
# it plays nothing, hears nothing and sends nothing anywhere. A line a request on stdin, JSON, and a line back on stdout:
#   {"voice":"Microsoft Zira","plain":true}   first of all: whose voice it is, a plain one a computer comes with or not
#   {"id":1,"text":"Which one?"}  ->  {"id":1,"wav":"<a WAV file, base64>"}, or {"id":1,"error":"..."}
# English: the voice picked in Windows' settings when it is an English one, else an American, else any English one, else
# the one picked after all. Where Windows has none of its newer voices (a server), the old ones speak.
# The end of stdin ends it.
$ErrorActionPreference = 'Stop'

function Say-Line([hashtable]$h) {
  $line = ConvertTo-Json $h -Compress
  # Nothing but ASCII: who reads it takes it for UTF-8, whatever code page this computer writes in.
  [Console]::Out.WriteLine([regex]::Replace($line, '[^\x20-\x7e]', { param($m) '\u{0:x4}' -f [int][char]$m.Value }))
  [Console]::Out.Flush()
}
function Pick-Voice($all, $default) {
  if ($default -and $default.Tongue -like 'en*') { return $default }
  foreach ($like in 'en-US', 'en*') { $v = @($all | Where-Object { $_.Tongue -like $like }); if ($v.Count) { return $v[0] } }
  if ($default) { return $default }
  @($all)[0]
}

$make = $null
$name = $null
try {
  # Windows' own, since Windows 10.
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $kind = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
  $sound = [Windows.Media.SpeechSynthesis.SpeechSynthesisStream, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
  $asTask = @([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0].MakeGenericMethod($sound)
  $asStream = @([System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 })[0]
  $all = @($kind::AllVoices | ForEach-Object { [pscustomobject]@{ Tongue = $_.Language; Voice = $_; Name = $_.DisplayName } })
  if (-not $all.Count) { throw 'Windows has no voice of the newer kind.' }
  $d = $kind::DefaultVoice
  $v = Pick-Voice $all ([pscustomobject]@{ Tongue = $d.Language; Voice = $d; Name = $d.DisplayName })
  $synth = [Activator]::CreateInstance($kind)
  $synth.Voice = $v.Voice
  # Before Windows 10's 2018 updates it leaves as much silence at the end as it likes.
  try { $synth.Options.AppendedSilence = 'Min' } catch { }
  $newer = {
    param([string]$text)
    $task = $asTask.Invoke($null, @($synth.SynthesizeTextToStreamAsync($text)))
    if (-not $task.Wait(8000)) { throw 'It took more than eight seconds.' }
    $from = $asStream.Invoke($null, @($task.Result))
    $to = New-Object System.IO.MemoryStream
    try { $from.CopyTo($to); , $to.ToArray() } finally { $from.Dispose(); $task.Result.Dispose() }
  }
  # Said once to itself: what cannot be made here is known now, and the first words come sooner.
  if ((& $newer 'One.').Length -lt 100) { throw 'It made no sound.' }
  $make = $newer; $name = $v.Name
} catch { $why = $_.Exception.Message }
if (-not $make) {
  Add-Type -AssemblyName System.Speech
  $old = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $all = @($old.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { [pscustomobject]@{ Tongue = $_.VoiceInfo.Culture.Name; Name = $_.VoiceInfo.Name } })
  if (-not $all.Count) { [Console]::Error.WriteLine("No voice: $why"); exit 3 }
  $v = Pick-Voice $all (@($all | Where-Object { $_.Name -eq $old.Voice.Name })[0])
  $old.SelectVoice($v.Name)
  $make = {
    param([string]$text)
    $to = New-Object System.IO.MemoryStream
    $old.SetOutputToWaveStream($to)
    try { $old.Speak($text) } finally { $old.SetOutputToNull() }
    , $to.ToArray()
  }
  $name = $v.Name
}
Say-Line @{ voice = $name; plain = $true }

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $ask = $null
  try { $ask = ConvertFrom-Json $line } catch { continue }
  if ($null -eq $ask.id) { continue }
  try { Say-Line @{ id = $ask.id; wav = [Convert]::ToBase64String((& $make ([string]$ask.text))) } }
  catch { Say-Line @{ id = $ask.id; error = $_.Exception.Message } }
}
