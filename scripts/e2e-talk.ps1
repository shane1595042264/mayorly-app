# End-to-end: Mayorly asks out loud, hears itself all the while, and stops for whoever speaks into it.
#
# What no unit test reaches: this computer's own voice (src/main/speak.ps1), what the hidden page plays, that taken back
# out of the microphone (by Chromium, or by src/main/voice/echo.ts), and somebody else at the same time. The computer needs a virtual cable for its speakers and its
# microphone (VB-CABLE): all that is played comes straight back as what is heard, louder than any room gives it back. So
# Mayorly hears every word it says itself, and must take none of them for a command, an answer or somebody speaking.
# The packaged app runs in a profile of its own with three tasks that "the call" fits. Windows' other voice speaks to it
# through the same speakers, for the cable has one way in at a time. So there are two runs:
#
# As it listens on Windows by itself, everything the computer plays is taken out of what it hears: the other voice as
# well, and nothing it says may come to anything.
#
# With -OwnSound off it listens as it does on a Mac, to the microphone as it is, and only its own voice is taken out,
# while it talks. Then the other voice says:
#   switch to the call / the second one            after it has asked all of it: the answer
#   switch to the call / the second one            into it: it stops, and that is the answer
#   switch to the call / hey, first one            into the first choice, as the founder said it (MAYOR-94): the same
#   switch to the call / something about a soup    into it: it stops, and then goes on asking; / never mind
#   switch to the call / shut up / the first one   into it: it stops for good, and the question can still be answered
#   switch to the call / shut up forever           into it: the setting is off; / switch to the call: not a sound
#   you can talk again / switch to the call        it asks out loud as before
#
# CI runs it on a Windows runner (.github/workflows/ci.yml, job talk), never on anyone's own computer: it plays sound and
# closes every Mayorly it started. About three minutes.
#   npm run build ; npx electron-builder --win dir --x64 --publish never
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/e2e-talk.ps1 [-Exe dist\win-unpacked\Mayorly.exe] [-Out result.json]
param(
  [string]$Exe = '',
  [string]$Out = '',
  [string]$OwnSound = ''
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $Exe) { $Exe = Join-Path $root 'dist\win-unpacked\Mayorly.exe' }
$t0 = Get-Date
$result = [ordered]@{ ok = $false; ownSound = $OwnSound; error = $null; wrong = @(); voices = @(); its = $null; somebody = $null; steps = [ordered]@{}; switches = @(); twice = @(); talk = $null; log = @() }
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("mayorly-talk-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $tmp | Out-Null
$log = Join-Path $tmp 'logs\mayorly.log'

function Stop-Mine {
  $mine = @(Get-CimInstance Win32_Process -Filter "Name='Mayorly.exe'" | Where-Object { $_.ExecutablePath -eq $Exe -and $_.CreationDate -ge $t0 })
  foreach ($p in $mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  foreach ($p in $mine) { Wait-Process -Id $p.ProcessId -Timeout 10 -ErrorAction SilentlyContinue }
}
function Read-Log { if (Test-Path $log) { @(Get-Content $log | ForEach-Object { [string]$_ }) } else { @() } }
function Wait-Log([string]$pattern, [double]$seconds, [string]$what) {
  if (-not (Find-Log $pattern $seconds 0)) { throw "$what did not come within $seconds seconds." }
}
# Whether a line like this comes within so long, among those after the first $from.
function Find-Log([string]$pattern, [double]$seconds, [int]$from) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ($true) {
    if (@(Read-Log | Select-Object -Skip $from | Where-Object { $_ -match $pattern }).Count) { return $true }
    if ((Get-Date) -gt $deadline) { return $false }
    Start-Sleep -Milliseconds 100
  }
}
# A WAV file (one channel of 16 bits at 48 kHz) into the output with this id, whole. By Windows' own interface for it: the
# simple players take the usual output only, or none that something else has open.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class Room {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, int states, out IDevices devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IDevice device);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevices {
    [PreserveSig] int GetCount(out uint n);
    [PreserveSig] int Item(uint i, out IDevice device);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice {
    [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object made);
    [PreserveSig] int OpenPropertyStore(int access, out IntPtr store);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }
  [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IClient {
    [PreserveSig] int Initialize(int mode, uint flags, long length, long period, ref Format format, IntPtr session);
    [PreserveSig] int GetBufferSize(out uint n);
    [PreserveSig] int GetStreamLatency(out long time);
    [PreserveSig] int GetCurrentPadding(out uint n);
    [PreserveSig] int IsFormatSupported(int mode, ref Format format, out IntPtr closest);
    [PreserveSig] int GetMixFormat(out IntPtr format);
    [PreserveSig] int GetDevicePeriod(out long usual, out long least);
    [PreserveSig] int Start();
    [PreserveSig] int Stop();
    [PreserveSig] int Reset();
    [PreserveSig] int SetEventHandle(IntPtr h);
    [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object made);
  }
  [ComImport, Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IRender {
    [PreserveSig] int GetBuffer(uint n, out IntPtr data);
    [PreserveSig] int ReleaseBuffer(uint n, uint flags);
  }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] struct Format { public ushort Tag, Channels; public uint Rate, Bytes; public ushort Block, Bits, More; }
  static void Do(int code, string what) { if (code < 0) throw new Exception(what + " was refused: 0x" + code.ToString("X8")); }

  /** The outputs there are, by id. */
  public static string[] Outs() {
    IDevices some; uint n; var ids = new List<string>();
    Do(((IDeviceEnumerator)new DeviceEnumerator()).EnumAudioEndpoints(0, 1, out some), "the list of outputs");
    Do(some.GetCount(out n), "their count");
    for (uint i = 0; i < n; i++) { IDevice d; string id; if (some.Item(i, out d) >= 0 && d.GetId(out id) >= 0) ids.Add(id); }
    return ids.ToArray();
  }
  static short[] Samples(string file) {
    byte[] b = File.ReadAllBytes(file);
    for (int at = 12; at + 8 <= b.Length;) {
      int size = BitConverter.ToInt32(b, at + 4);
      if (Encoding.ASCII.GetString(b, at, 4) == "data") { var s = new short[Math.Min(size, b.Length - at - 8) / 2]; Buffer.BlockCopy(b, at + 8, s, 0, s.Length * 2); return s; }
      at += 8 + size + size % 2;
    }
    throw new Exception("No sound in " + file);
  }
  public static void Play(string file, string id) {
    short[] s = Samples(file);
    IDevice device; object made; uint room, busy; Guid client = typeof(IClient).GUID, render = typeof(IRender).GUID;
    Do(((IDeviceEnumerator)new DeviceEnumerator()).GetDevice(id, out device), "the output");
    Do(device.Activate(ref client, 23, IntPtr.Zero, out made), "a client");
    var c = (IClient)made;
    var f = new Format { Tag = 1, Channels = 1, Rate = 48000, Bytes = 96000, Block = 2, Bits = 16, More = 0 };
    // Shared, 200 ms, and whatever this sound is made into what the output wants by Windows.
    Do(c.Initialize(0, 0x88000000, 2000000, 0, ref f, IntPtr.Zero), "a stream");
    Do(c.GetBufferSize(out room), "its size");
    Do(c.GetService(ref render, out made), "its sound");
    var r = (IRender)made;
    int done = 0; bool on = false;
    while (done < s.Length) {
      Do(c.GetCurrentPadding(out busy), "how full it is");
      int n = Math.Min((int)(room - busy), s.Length - done);
      if (n > 0) {
        IntPtr p;
        Do(r.GetBuffer((uint)n, out p), "room in it");
        Marshal.Copy(s, done, p, n);
        Do(r.ReleaseBuffer((uint)n, 0), "what was put in it");
        done += n;
      }
      if (!on) { Do(c.Start(), "to begin"); on = true; }
      Thread.Sleep(20);
    }
    do { Thread.Sleep(10); Do(c.GetCurrentPadding(out busy), "how full it is"); } while (busy > 0);
    Thread.Sleep(40);
    c.Stop();
    Marshal.ReleaseComObject(r); Marshal.ReleaseComObject(c);
  }
}
'@
function Find-Out([string]$name) {
  foreach ($id in [Room]::Outs()) {
    $p = Get-ItemProperty -LiteralPath "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render\$($id.Split('.')[-1])\Properties" -ErrorAction SilentlyContinue
    if ($p.'{a45c254e-df1c-4efd-8020-67d146a850e0},2' -match $name) { return $id }
  }
  throw "No output named $name."
}
$said = @{}
function Say([string]$line) { [Room]::Play($said[$line], $script:door) }
# What the log says of voice and of the desk since it had so many lines.
function Get-Step([int]$from) { , @(Read-Log | Select-Object -Skip $from | Where-Object { $_ -match '\[(voice|switch)\]' } | ForEach-Object { $_ -replace '^\S+T(\S+)Z info ', '$1 ' }) }
# One question: it is asked, and $then goes on from there with how many lines the log had. What the log said meanwhile is kept.
function Ask-It([string]$name, [scriptblock]$then) {
  $from = (Read-Log).Count
  Say 'Switch to the call.'
  if (Find-Log 'asks out loud' 8 $from) { & $then $from } else { $script:result.wrong += "${name}: it did not ask out loud" }
  Start-Sleep -Milliseconds 1500
  $script:result.steps[$name] = Get-Step $from
}
# Said into it, a moment after it began. What came to nothing is said once more, as anybody would; that is written down.
function Into([string]$line, [string]$sign, [int]$from) {
  Start-Sleep -Milliseconds 900
  Say $line
  if (-not (Find-Log $sign 4 $from)) { $script:result.twice += $line; Say $line; [void](Find-Log $sign 4 $from) }
}
function Expect([string]$name, [string]$what, [bool]$is) { if (-not $is) { $script:result.wrong += "${name}: $what" } }
function In-Step([string]$name, [string]$pattern) { @($script:result.steps[$name] | Where-Object { $_ -match $pattern }).Count }

try {
  if (-not (Test-Path $Exe)) { throw "No app at ${Exe}: npm run build, then npx electron-builder --win dir --x64 --publish never." }
  $Exe = (Resolve-Path $Exe).Path

  $door = Find-Out 'Speakers'
  # The voice it has here, and another for whoever answers it.
  $its = (& cmd.exe /d /c "powershell.exe -NoProfile -NonInteractive -InputFormat None -ExecutionPolicy Bypass -File `"$root\src\main\speak.ps1`" < NUL" | Select-Object -First 1 | ConvertFrom-Json).voice
  $result.its = [string]$its
  Add-Type -AssemblyName System.Speech
  $speak = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $result.voices = @($speak.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { [string]$_.VoiceInfo.Name })
  $other = @($result.voices | Where-Object { $_ -match $(if ($its -match 'Zira') { 'David' } else { 'Zira' }) })
  if (-not $other.Count) { throw "No second voice here: $($result.voices -join ', ')" }
  $result.somebody = $other[0]
  $speak.SelectVoice($other[0])
  $n = 0
  foreach ($line in 'Switch to the call.', 'The second one.', 'The first one.', 'Hey, first one.', 'I think the soup needs a little more salt.', 'Never mind.', 'Shut up.', 'Shut up forever.', 'You can talk again.') {
    $said[$line] = Join-Path $tmp "said$((++$n)).wav"
    $speak.SetOutputToWaveFile($said[$line], (New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)))
    $speak.Speak($line)
  }
  $speak.Dispose()

  # The save: written by the app's own reducer, like any save.
  $env:E2E_VOICE_SEED = $tmp
  $env:E2E_VOICE_TASKS = 'Call the bank|Call the dentist|Call the plumber'
  $env:E2E_VOICE_OWN = $OwnSound
  Push-Location $root
  try { & npx vitest run src/shared/voice.test.ts -t 'writes the e2e seed' | Out-Null } finally { Pop-Location; Remove-Item Env:E2E_VOICE_SEED, Env:E2E_VOICE_TASKS, Env:E2E_VOICE_OWN -ErrorAction SilentlyContinue }
  if (-not (Test-Path (Join-Path $tmp 'mayorly.json'))) { throw 'No seed was written.' }

  $env:MAYORLY_DATA_DIR = $tmp
  $env:MAYORLY_DEBUG = '1'
  try { $proc = Start-Process -FilePath $Exe -PassThru } finally { Remove-Item Env:MAYORLY_DATA_DIR, Env:MAYORLY_DEBUG }
  Wait-Log 'packaged=' 60 'The app'
  if ($proc.HasExited) { throw "The app quit at start, code $($proc.ExitCode)." }
  Wait-Log '\[voice\] its models are here' 240 'The models'
  Wait-Log '\[voice\] listening on' 60 'Listening'
  Wait-Log 'speaks with' 30 'Its voice'
  # What says whether there is a call has to be there as well, or nothing is said out loud.
  Start-Sleep -Seconds 12

  if ($OwnSound -eq 'off') {
    Ask-It 'answered after' {
      param($from)
      [void](Find-Log 'said all of it' 20 $from)
      Start-Sleep -Milliseconds 700
      Say 'The second one.'
      Start-Sleep -Milliseconds 2500
    }
    Ask-It 'answered into it' {
      param($from)
      Into 'The second one.' '\[switch\]' $from
    }
    Ask-It 'the first one into it' {
      param($from)
      Into 'Hey, first one.' '\[switch\]' $from
    }
    Ask-It 'something else into it' {
      param($from)
      Start-Sleep -Milliseconds 900
      Say 'I think the soup needs a little more salt.'
      [void](Find-Log 'said all of it' 20 $from)
      Start-Sleep -Milliseconds 700
      Say 'Never mind.'
      Start-Sleep -Milliseconds 1500
    }
    Ask-It 'shut up' {
      param($from)
      Into 'Shut up.' 'hush' $from
      Start-Sleep -Milliseconds 1500
      Say 'The first one.'
      Start-Sleep -Milliseconds 2500
    }
    Ask-It 'shut up forever' {
      param($from)
      Into 'Shut up forever.' 'settings/update' $from
      Start-Sleep -Milliseconds 1500
      Say 'Never mind.'
      Start-Sleep -Milliseconds 2500
    }
    $from = (Read-Log).Count
    Say 'Switch to the call.'
    Start-Sleep -Seconds 5
    $result.steps['quiet from then on'] = Get-Step $from
    Say 'Never mind.'
    Start-Sleep -Seconds 3
    $result.talk = (Get-Content (Join-Path $tmp 'mayorly.json') -Raw | ConvertFrom-Json).state.settings.voice.talk
    Say 'You can talk again.'
    Start-Sleep -Milliseconds 2500
    Ask-It 'again' {
      param($from)
      Start-Sleep -Milliseconds 900
      Say 'Never mind.'
      Start-Sleep -Milliseconds 2500
    }
  } else {
    $from = (Read-Log).Count
    foreach ($line in 'Switch to the call.', 'Shut up forever.', 'Switch to the call.') { Say $line; Start-Sleep -Seconds 4 }
    $result.steps['what the computer plays'] = Get-Step $from
  }

  $file = Join-Path $tmp 'switches.jsonl'
  $result.switches = @(if (Test-Path $file) { Get-Content $file | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { $_.cause -eq 'voice' } | ForEach-Object { "$($_.via): $($_.from.title) -> $($_.to.title)" } })

  if ($OwnSound -eq 'off') {
    Expect 'answered after' 'it was cut off, and nobody had spoken' ((In-Step 'answered after' 'spoke into it') -eq 0)
    Expect 'answered after' 'it did not say all of it' ((In-Step 'answered after' 'said all of it') -eq 1)
    foreach ($name in 'answered into it', 'the first one into it', 'something else into it', 'shut up', 'shut up forever') { Expect $name 'it was not stopped' ((In-Step $name 'spoke into it') -ge 1) }
    foreach ($name in 'answered after', 'answered into it', 'the first one into it', 'shut up') { Expect $name 'the answer was not taken' ((In-Step $name '\[switch\]') -eq 1) }
    foreach ($name in 'something else into it', 'shut up forever', 'quiet from then on') { Expect $name 'something was switched to' ((In-Step $name '\[switch\]') -eq 0) }
    foreach ($name in 'answered into it', 'the first one into it', 'shut up', 'shut up forever') { Expect $name 'it went on all the same' ((In-Step $name 'going on') -le $result.twice.Count) }
    Expect 'answered into it' 'more than one thing had to be said into it twice' ($result.twice.Count -lt 2)
    Expect 'something else into it' 'it did not go on' ((In-Step 'something else into it' 'going on') -ge 1)
    Expect 'shut up forever' 'the setting is still on' ($result.talk -eq $false)
    Expect 'quiet from then on' 'it was not heard' ((In-Step 'quiet from then on' 'choose') -ge 1)
    Expect 'quiet from then on' 'it asked out loud' ((In-Step 'quiet from then on' 'out loud') -eq 0)
    Expect 'again' 'it did not ask out loud' ((In-Step 'again' 'asks out loud') -ge 1)
  } else {
    Expect 'what the computer plays' 'something came of it' ((In-Step 'what the computer plays' '\[switch\]|out loud|choose|quiet') -eq 0)
  }
  $result.ok = $result.wrong.Count -eq 0
} catch {
  $result.error = "$($_.Exception.Message) $($_.InvocationInfo.PositionMessage)"
} finally {
  Stop-Mine
  $result.log = @(Read-Log | Where-Object { $_ -notmatch '\[overlay\]' } | Select-Object -Last 90)
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

$json = $result | ConvertTo-Json -Depth 5
if ($Out) { $json | Set-Content -Encoding utf8 $Out } else { $json }
if ($result.ok) { exit 0 } else { exit 1 }
