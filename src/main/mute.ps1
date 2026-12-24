# Mayorly: turns this computer's sound off for an eye break in force mode and gives it back (MAYOR-90), whatever
# becomes of Mayorly meanwhile. One word a line on stdin, and for each a line on stdout, JSON:
#   on    the output in use goes silent, the one for calls where that is another, and any that comes into use
#         meanwhile: {"on":"muted"}. {"on":"before"}: muted already, and stays so. {"on":"cannot"}: there is no output.
#   off   the sound is back: {"off":"back"}. {"off":"theirs"}: the person changed it meanwhile, which stands.
#         {"off":"nothing"}: nothing was held. {"off":"away"}: an output of these is not there to be given back, as
#         headphones that were unplugged. It is as soon as it is, and one of the first two says so.
# Nobody says off for half a minute: it is as if somebody had. The end of stdin, or of Mayorly, gives the sound back
# too, and then this is gone.
# It plays nothing and hears nothing.
#
#   powershell -InputFormat None -File mute.ps1 <note> <Mayorly's pid>
# <note>: a file with a line for each output that is off by this: there before it goes silent, and gone as it is back.
# What it says at the start was left by one that was cut off, as when the power went, and is given back first.
param([string]$Note, [int]$Parent = 0)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
public static class MayorlyMute {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  const uint SYNCHRONIZE = 0x00100000;

  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, int states, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IDevice device);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice {
    [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object made);
    [PreserveSig] int OpenPropertyStore(int access, out IntPtr store);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }
  // Its methods by their order, down to the two used here.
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
  const int RENDER = 0;
  /** Multimedia, console, communications. */
  static readonly int[] ROLES = { 1, 0, 2 };
  const int ANY_CONTEXT = 23;

  static IDeviceEnumerator Devices() { return (IDeviceEnumerator)new DeviceEnumerator(); }
  static IVolume VolumeOf(IDevice device) {
    object made;
    Guid iid = typeof(IVolume).GUID;
    return device != null && device.Activate(ref iid, ANY_CONTEXT, IntPtr.Zero, out made) >= 0 ? (IVolume)made : null;
  }

  /** An output that is muted by this, until it is back. */
  class Output {
    /** Its name for good. */
    public string Id;
    /** Null while it is not there. */
    public IVolume Volume;
    /** It was seen muted. Until then the sound being on is nobody's doing. */
    public bool Landed;
    /** The person turned the sound on again: it is theirs, even if they mute it once more. */
    public bool Theirs;
    /** The break is over: it comes back as soon as it is there and takes it. */
    public bool Over;
    /** It was asked on again. */
    public bool Given;

    public bool Set(bool mute) {
      Guid none = Guid.Empty;
      try { return Volume != null && Volume.SetMute(mute, ref none) >= 0; } catch (Exception) { return false; }
    }
    /** Null while it is not there to say. */
    public bool? Muted() {
      bool m;
      // What was held of it is of no more use once it has gone, also when it is back.
      for (int i = 0; i < 2; i++) {
        try {
          if (Volume != null && Volume.GetMute(out m) >= 0) return m;
          IDevice device;
          Volume = Devices().GetDevice(Id, out device) >= 0 ? VolumeOf(device) : null;
        } catch (Exception) { Volume = null; }
      }
      Volume = null;
      return null;
    }
    /** Muted once more, not back yet from the break before. */
    public bool Again() {
      Muted();
      Landed = Theirs = Over = Given = false;
      return Set(true);
    }
    /** One look: how it ended, once it has. */
    public string Look() {
      bool? muted = Muted();
      if (muted == null) return null;
      if (muted.Value) Landed = true;
      else if (Landed && !Given) Theirs = true;
      if (!Over) return null;
      if (Theirs) return "theirs";
      // Only what is heard to be back is back.
      if (Given && !muted.Value) return "back";
      Set(false);
      Given = true;
      return null;
    }
  }

  static string note;
  static readonly List<Output> held = new List<Output>();
  /** Written by this and not by Mayorly, which may be gone: a line left lying would have the next launch undo a mute of the person's own. */
  static void Keep() {
    try {
      if (held.Count == 0) { File.Delete(note); return; }
      var lines = new List<string>();
      foreach (Output o in held) lines.Add("mute::" + o.Id);
      File.WriteAllText(note, string.Join("\n", lines.ToArray()));
    } catch (Exception) { }
  }

  /** The outputs in use: what plays (films, games, music), and calls. Empty without a sound card, or without Windows' audio service. */
  static List<Output> InUse() {
    var all = new List<Output>();
    try {
      IDeviceEnumerator devices = Devices();
      foreach (int role in ROLES) {
        IDevice device;
        string id;
        if (devices.GetDefaultAudioEndpoint(RENDER, role, out device) < 0 || device.GetId(out id) < 0) continue;
        if (all.Exists(delegate(Output x) { return x.Id == id; })) continue;
        IVolume volume = VolumeOf(device);
        if (volume != null) all.Add(new Output { Id = id, Volume = volume });
      }
    } catch (Exception) { }
    return all;
  }

  /** Between on and off, and since when. */
  static bool silent;
  static readonly Stopwatch since = new Stopwatch();
  /** The outputs seen in use since: what becomes of one of these is the person's to say. */
  static readonly HashSet<string> known = new HashSet<string>();

  /** Turns the outputs in use off, but for those that are known. */
  static string Take() {
    string how = "cannot";
    foreach (Output o in InUse()) {
      if (!known.Add(o.Id)) continue;
      Output was = held.Find(delegate(Output x) { return x.Id == o.Id; });
      if (was != null) { if (was.Again()) how = "muted"; continue; }
      bool? muted = o.Muted();
      if (muted == null) continue;
      if (muted.Value) { if (how == "cannot") how = "before"; continue; }
      held.Add(o);
      Keep();
      if (o.Set(true)) { how = "muted"; continue; }
      held.Remove(o);
      Keep();
    }
    return how;
  }

  static void Say(string what, string how) {
    try {
      Console.Out.WriteLine("{\"" + what + "\":\"" + how + "\"}");
      Console.Out.Flush();
    } catch (IOException) { } // Mayorly is gone, and nobody reads this.
  }

  /** Somebody waits to hear what became of the sound, and how each that is back came to be. */
  static bool asked;
  static readonly List<string> became = new List<string>();
  static void Answer() {
    asked = false;
    Say("off", became.Contains("back") ? "back" : became.Count > 0 ? "theirs" : held.Count == 0 ? "nothing" : "away");
    became.Clear();
  }

  static void Look() {
    if (silent) Take();
    foreach (Output o in held.ToArray()) {
      string how = o.Look();
      if (how == null) continue;
      held.Remove(o);
      Keep();
      became.Add(how);
    }
    // What is away says nothing more, and one that comes back later is told of by itself.
    if (asked ? held.TrueForAll(delegate(Output o) { return o.Volume == null; }) : became.Count > 0) Answer();
  }

  static void On() {
    silent = true;
    since.Restart();
    known.Clear();
    Say("on", Take());
  }
  static void Off() {
    silent = false;
    asked = true;
    since.Restart();
    foreach (Output o in held) o.Over = true;
    Look();
    Look();
  }

  public static void Run(string file, int parent) {
    note = file;
    IntPtr mayorly = parent > 0 ? OpenProcess(SYNCHRONIZE, false, parent) : IntPtr.Zero;
    if (File.Exists(note)) foreach (string line in File.ReadAllLines(note)) if (line.StartsWith("mute::")) held.Add(new Output { Id = line.Substring(6), Landed = true });
    var words = new Queue<string>();
    var heard = new AutoResetEvent(false);
    var reader = new Thread(delegate() {
      var lines = new StreamReader(Console.OpenStandardInput());
      while (true) {
        string line = null;
        try { line = lines.ReadLine(); } catch (IOException) { }
        lock (words) words.Enqueue(line);
        heard.Set();
        if (line == null) return;
      }
    });
    reader.IsBackground = true;
    reader.Start();
    if (held.Count > 0) Off();
    bool ended = false;
    while (true) {
      // Looked at ten times a second while it is off: nobody turns the sound on and off again faster. As it comes back, faster.
      heard.WaitOne(asked ? 10 : silent ? 100 : 1000);
      while (true) {
        string word;
        lock (words) {
          if (words.Count == 0) break;
          word = words.Dequeue();
        }
        if (word == null) { if (!ended) { ended = true; Off(); } }
        else if (word.Trim() == "on") On();
        else if (word.Trim() == "off") Off();
      }
      if (!ended && mayorly != IntPtr.Zero && WaitForSingleObject(mayorly, 0) == 0) { ended = true; Off(); }
      // Longer than any break: whatever became of Mayorly, nothing keeps the sound off.
      if (silent && since.ElapsedMilliseconds > 30000) Off();
      Look();
      if (asked && since.ElapsedMilliseconds > 300) Answer();
      // What cannot be given back now stays in the note, for the next launch.
      if (ended && (held.Count == 0 || since.ElapsedMilliseconds > 2000)) return;
    }
  }
}
'@
[MayorlyMute]::Run($Note, $Parent)
# The thread that reads may still wait for a line.
[Environment]::Exit(0)
