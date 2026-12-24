# For CI's Windows runner only (.github/workflows/ci.yml, job talk). Its sound card is a virtual cable (VB-CABLE): what is
# played into one end comes out of the other as a microphone's sound. Turns both ends all the way up, plays a sentence into
# each of its two inputs while it records, and says how loud that came back; ends with 1 when it did not. Never on anyone's own computer: it
# changes the volume of every sound card there is.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
public static class Cable {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, int states, out IDevices devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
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
  // Its methods by their order, down to the last one used here.
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IVolume {
    [PreserveSig] int RegisterControlChangeNotify(IntPtr n);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr n);
    [PreserveSig] int GetChannelCount(out uint n);
    [PreserveSig] int SetMasterVolumeLevel(float db, ref Guid context);
    [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid context);
    [PreserveSig] int GetMasterVolumeLevel(out float db);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
    [PreserveSig] int SetChannelVolumeLevel(uint n, float db, ref Guid context);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint n, float level, ref Guid context);
    [PreserveSig] int GetChannelVolumeLevel(uint n, out float db);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint n, out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }
  static string IdOf(IDevice d) { string id; return d != null && d.GetId(out id) >= 0 ? id : ""; }

  /** Every sound card's two ways, all the way up: a line for each, with its id and what it was. */
  public static string[] Up() {
    var lines = new List<string>();
    var all = (IDeviceEnumerator)new DeviceEnumerator();
    for (int flow = 0; flow < 2; flow++) {
      IDevices some; IDevice usual; uint n;
      if (all.EnumAudioEndpoints(flow, 1, out some) < 0 || some.GetCount(out n) < 0) continue;
      string own = all.GetDefaultAudioEndpoint(flow, 0, out usual) >= 0 ? IdOf(usual) : "";
      for (uint i = 0; i < n; i++) {
        IDevice d; object made; Guid iid = typeof(IVolume).GUID; Guid none = Guid.Empty;
        if (some.Item(i, out d) < 0) continue;
        string line = (flow == 0 ? "plays|" : "hears|") + IdOf(d) + "|" + (IdOf(d) == own ? "the usual one, " : "");
        if (d.Activate(ref iid, 23, IntPtr.Zero, out made) >= 0) {
          var v = (IVolume)made; float level, db, now; bool mute;
          v.GetMasterVolumeLevelScalar(out level); v.GetMasterVolumeLevel(out db); v.GetMute(out mute);
          v.SetMasterVolumeLevelScalar(1f, ref none); v.SetMute(false, ref none);
          v.GetMasterVolumeLevel(out now);
          line += string.Format("was at {0:P0} ({1:F1} dB){2}, now at {3:F1} dB", level, db, mute ? ", muted" : "", now);
        } else line += "has no volume";
        lines.Add(line);
      }
    }
    return lines.ToArray();
  }

  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern int mciSendStringW(string command, StringBuilder answer, int length, IntPtr window);
  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern bool mciGetErrorStringW(int code, StringBuilder text, int length);
  public static void Mci(string command) {
    int code = mciSendStringW(command, null, 0, IntPtr.Zero);
    if (code == 0) return;
    var why = new StringBuilder(256);
    mciGetErrorStringW(code, why, 256);
    throw new Exception(command.Split(' ')[0] + ": " + why);
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Caps {
    public ushort Mid, Pid; public uint Version;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name;
    public uint Formats; public ushort Channels, Reserved; public uint Support;
  }
  [DllImport("winmm.dll")] static extern uint waveOutGetNumDevs();
  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern uint waveOutGetDevCapsW(UIntPtr id, out Caps caps, uint size);
  /** What Windows calls each output, in the order it counts them. */
  public static string[] Outs() {
    var names = new List<string>();
    for (uint i = 0; i < waveOutGetNumDevs(); i++) {
      Caps c;
      names.Add(waveOutGetDevCapsW((UIntPtr)i, out c, (uint)Marshal.SizeOf(typeof(Caps))) == 0 ? c.Name : "?");
    }
    return names.ToArray();
  }
  /** The loudest tenth of a second in a WAV file of 16 bits, in dB under full. */
  public static double Loudest(string file) {
    byte[] b = File.ReadAllBytes(file);
    int at = 12, rate = 48000, from = 44, n = b.Length - 44;
    while (at + 8 <= b.Length) {
      string id = Encoding.ASCII.GetString(b, at, 4); int size = BitConverter.ToInt32(b, at + 4);
      if (id == "fmt ") rate = BitConverter.ToInt32(b, at + 12) * BitConverter.ToInt16(b, at + 10);
      if (id == "data") { from = at + 8; n = Math.Min(size, b.Length - from); break; }
      at += 8 + size + size % 2;
    }
    double most = 0; int step = rate / 10;
    for (int i = 0; i + step <= n / 2; i += step) {
      double e = 0;
      for (int k = 0; k < step; k++) { double x = BitConverter.ToInt16(b, from + 2 * (i + k)) / 32768.0; e += x * x; }
      most = Math.Max(most, e / step);
    }
    return 10 * Math.Log10(most + 1e-12);
  }
}
'@
$names = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio'
$said = @([Cable]::Up() | ForEach-Object {
    $way, $id, $is = $_.Split('|', 3)
    $key = Join-Path $names "$(if ($way -eq 'plays') { 'Render' } else { 'Capture' })\$($id.Split('.')[-1])\Properties"
    $p = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
    "$way $($p.'{a45c254e-df1c-4efd-8020-67d146a850e0},2') ($($p.'{b3f8fa53-0004-438e-9003-51a46e139bfc},6')): $is"
  })
$dir = Join-Path ([IO.Path]::GetTempPath()) ("cable-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $dir | Out-Null
$back = -120
try {
  Add-Type -AssemblyName System.Speech
  $speak = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $speak.SetOutputToWaveFile("$dir\said.wav", (New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)))
  $speak.Speak('This goes in at one end and comes out of the other.')
  $speak.Dispose()
  $back = 0
  $n = 0
  foreach ($name in [Cable]::Outs()) {
    [Cable]::Mci('open new type waveaudio alias rec')
    [Cable]::Mci('set rec bitspersample 16 channels 1 samplespersec 48000 bytespersec 96000 alignment 2')
    [Cable]::Mci('record rec')
    [Cable]::Mci("open `"$dir\said.wav`" type waveaudio alias said")
    [Cable]::Mci("set said output $n")
    [Cable]::Mci('play said wait')
    [Cable]::Mci('close said')
    [Cable]::Mci('stop rec')
    [Cable]::Mci("save rec `"$dir\heard$n.wav`"")
    [Cable]::Mci('close rec')
    $this_ = [Cable]::Loudest("$dir\heard$n.wav")
    $back = [Math]::Min($back, $this_)
    $said += '{0}: played at {1:N1} dB, came back at {2:N1} dB' -f $name, [Cable]::Loudest("$dir\said.wav"), $this_
    $n++
  }
  if (-not $n) { $back = -120 }
} catch { $back = -120; $said += "$($_.Exception.Message)" }
Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
$ok = $back -gt -40
"::$(if ($ok) { 'notice' } else { 'error' }) title=The cable::" + ($said -join '%0A')
if ($ok) { exit 0 } else { exit 1 }
