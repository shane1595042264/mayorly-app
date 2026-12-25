# Mayorly: whether you are in a call or behind something full screen, for the eye break, which must
# never land on either, and for voice, which sends nothing that is said in a call. Every -Every ms one line on
# stdout, JSON (with -Every 0 no timer runs); with -Ask, one more at once for each line on stdin, and the end of
# those is the end of this. With -Sound it looks at the sound alone, for voice, which rests while the speakers play
# something and asks nothing of the screen:
#   {"mic":["Zoom.exe"],"on":true,"full":false,"awake":null,"plays":[{"app":"Google Chrome","to":"room"}]}
# mic: the programs using a microphone or a camera now, as Windows keeps them for Settings, Privacy;
# full: the window in front covers its whole screen and has no title bar (a game, a film, slides), so a
# maximized window is not one. Windows does not say who keeps the screen awake without an administrator,
# so awake is null. plays: the programs something of which was heard in the last two seconds, but Mayorly itself, by the
# meters Windows' own volume mixer shows, and where it comes out: "room", "ears" for headphones, "blue:<its name>" for
# Bluetooth that does not say. It opens no microphone and no camera, hears nothing of what is played, takes no picture
# and reads no window's name.
# Quits when Mayorly does.
#
#   powershell -InputFormat None -File busy-watch.ps1 -Parent <Mayorly's pid> [-Every 1000] [-Once] [-Ask] [-Sound]
param([int]$Parent = 0, [int]$Every = 1000, [switch]$Once, [switch]$Ask, [switch]$Sound)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;
public static class BusyWatch {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO info);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder name, int max);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct MONITORINFO { public int size; public RECT monitor; public RECT work; public uint flags; }
  const uint SYNCHRONIZE = 0x00100000;
  const int GWL_STYLE = -16;
  const int WS_CAPTION = 0x00C00000;

  /** As the inside of a JSON string: no quotes, backslashes or control characters. */
  static string Clean(string m) {
    var s = new StringBuilder();
    foreach (char c in m) s.Append(c == '"' || c == (char)92 ? (char)39 : c < ' ' ? ' ' : c);
    return s.ToString();
  }

  /** The programs using this device now: Windows writes when each last stopped, and 0 while it has not. */
  static void Users(string device, List<string> into) {
    using (var root = Registry.CurrentUser.OpenSubKey("Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\" + device)) {
      if (root == null) return;
      foreach (string name in root.GetSubKeyNames()) {
        using (var app = root.OpenSubKey(name)) {
          if (app == null) continue;
          if (name != "NonPackaged") { if (Using(app)) into.Add(name); continue; }
          foreach (string path in app.GetSubKeyNames())
            using (var program = app.OpenSubKey(path))
              if (program != null && Using(program)) into.Add(path.Substring(path.LastIndexOf('#') + 1));
        }
      }
    }
  }
  static bool Using(RegistryKey k) {
    object start = k.GetValue("LastUsedTimeStart"), stop = k.GetValue("LastUsedTimeStop");
    return start != null && stop != null && Convert.ToInt64(start) != 0 && Convert.ToInt64(stop) == 0;
  }

  /** The window in front covers its whole screen and has no title bar. */
  static bool Full(int ours) {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero || h == GetDesktopWindow() || h == GetShellWindow() || !IsWindowVisible(h)) return false;
    int pid;
    GetWindowThreadProcessId(h, out pid);
    if (pid == ours) return false;
    var cls = new StringBuilder(64);
    GetClassName(h, cls, 64);
    // The desktop itself, and the Start menu, the task view and the like while they are open.
    string c = cls.ToString();
    if (c == "WorkerW" || c == "Progman" || c == "Windows.UI.Core.CoreWindow" || c == "XamlExplorerHostIslandWindow" || c == "ForegroundStaging") return false;
    if ((GetWindowLong(h, GWL_STYLE) & WS_CAPTION) == WS_CAPTION) return false;
    RECT r;
    var info = new MONITORINFO();
    info.size = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetWindowRect(h, out r) || !GetMonitorInfo(MonitorFromWindow(h, 2), ref info)) return false;
    return r.left <= info.monitor.left && r.top <= info.monitor.top && r.right >= info.monitor.right && r.bottom >= info.monitor.bottom;
  }

  // ---- what plays, by the meters of Windows' volume mixer ----

  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, int states, out IDevices devices);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevices {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int Item(int i, out IDevice device);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice {
    [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object made);
    [PreserveSig] int OpenPropertyStore(int access, out IStore store);
  }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IStore {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int GetAt(int i, out Key key);
    [PreserveSig] int GetValue(ref Key key, out Value value);
  }
  [StructLayout(LayoutKind.Sequential)] struct Key { public Guid of; public int id; public Key(string g, int i) { of = new Guid(g); id = i; } }
  [StructLayout(LayoutKind.Explicit, Size = 24)] struct Value { [FieldOffset(0)] public short kind; [FieldOffset(8)] public IntPtr text; [FieldOffset(8)] public uint number; }
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref Value v);
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISessions {
    [PreserveSig] int GetAudioSessionControl(IntPtr id, int flags, out IntPtr control);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr id, int flags, out IntPtr volume);
    [PreserveSig] int GetSessionEnumerator(out ISessionList all);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISessionList {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object session);
  }
  // Its methods by their order, those of the one it goes on from first.
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISession {
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName(out IntPtr name);
    [PreserveSig] int SetDisplayName(IntPtr name, IntPtr context);
    [PreserveSig] int GetIconPath(out IntPtr path);
    [PreserveSig] int SetIconPath(IntPtr path, IntPtr context);
    [PreserveSig] int GetGroupingParam(out Guid group);
    [PreserveSig] int SetGroupingParam(IntPtr group, IntPtr context);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr n);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr n);
    [PreserveSig] int GetSessionIdentifier(out IntPtr id);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
    [PreserveSig] int GetProcessId(out int pid);
    [PreserveSig] int IsSystemSoundsSession();
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISessionVolume {
    [PreserveSig] int SetMasterVolume(float level, IntPtr context);
    [PreserveSig] int GetMasterVolume(out float level);
    [PreserveSig] int SetMute(int mute, IntPtr context);
    [PreserveSig] int GetMute(out int mute);
  }
  [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMeter { [PreserveSig] int GetPeakValue(out float peak); }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IVolume {
    [PreserveSig] int RegisterControlChangeNotify(IntPtr n);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr n);
    [PreserveSig] int GetChannelCount(out uint n);
    [PreserveSig] int SetMasterVolumeLevel(float db, IntPtr context);
    [PreserveSig] int SetMasterVolumeLevelScalar(float level, IntPtr context);
    [PreserveSig] int GetMasterVolumeLevel(out float db);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
    [PreserveSig] int SetChannelVolumeLevel(uint n, float db, IntPtr context);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint n, float level, IntPtr context);
    [PreserveSig] int GetChannelVolumeLevel(uint n, out float db);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint n, out float level);
    [PreserveSig] int SetMute(int mute, IntPtr context);
    [PreserveSig] int GetMute(out int mute);
  }
  const int RENDER = 0, ACTIVE = 1, ANY_CONTEXT = 23;
  /** Under about -60 dB nobody hears it; and it is quiet once that has lasted. */
  const float AUDIBLE = 0.001f;
  const int LINGERS_MS = 2000;

  class Player { public string App, To; public IMeter Meter; public ISessionVolume Volume; public IVolume Output; }
  static object make(IDevice device, Type of) {
    object made;
    Guid iid = of.GUID;
    return device.Activate(ref iid, ANY_CONTEXT, IntPtr.Zero, out made) >= 0 ? made : null;
  }
  static string Text(IStore store, Key key) {
    Value v;
    if (store.GetValue(ref key, out v) < 0) return "";
    string is_ = v.kind == 31 ? Marshal.PtrToStringUni(v.text) : "";
    PropVariantClear(ref v);
    return is_ ?? "";
  }
  /** Where an output is heard: what it is by its form (3 headphones, 5 a headset, 6 a handset), else by whose it is. */
  static string To(IDevice device) {
    IStore store;
    if (device.OpenPropertyStore(0, out store) < 0) return "room";
    Key form = new Key("1DA5D803-D492-4EDD-8C23-E0C0FFEE7F0E", 0);
    Value v;
    uint kind = store.GetValue(ref form, out v) >= 0 && v.kind == 19 ? v.number : 1;
    if (kind == 3 || kind == 5 || kind == 6) return "ears";
    string by = Text(store, new Key("A45C254E-DF1C-4EFD-8020-67D146A850E0", 24));
    return by.StartsWith("BTH", StringComparison.OrdinalIgnoreCase) ? "blue:" + Text(store, new Key("A45C254E-DF1C-4EFD-8020-67D146A850E0", 14)) : "room";
  }
  static readonly Dictionary<int, string> names = new Dictionary<int, string>();
  /** As the program calls itself, or by its file; null for Mayorly, whose own voice is no stream. */
  static string NameOf(int pid, int ours) {
    string name;
    if (names.TryGetValue(pid, out name)) return name;
    try {
      using (Process p = Process.GetProcessById(pid)) {
        name = p.ProcessName;
        string file = null;
        try { file = p.MainModule.FileName; } catch (Exception) { }
        string mine = null;
        try { if (ours > 0) using (Process m = Process.GetProcessById(ours)) mine = m.MainModule.FileName; } catch (Exception) { }
        if (pid == ours || (file != null && mine != null && string.Equals(file, mine, StringComparison.OrdinalIgnoreCase))) name = null;
        else if (file != null) { string says = FileVersionInfo.GetVersionInfo(file).FileDescription; if (!string.IsNullOrEmpty(says)) name = says.Trim(); }
      }
    } catch (Exception) { name = "another program"; }
    names[pid] = name;
    return name;
  }
  /** Every program that has an output open, but the system's own dings. */
  static List<Player> Players(int ours) {
    var all = new List<Player>();
    IDevices devices;
    int n;
    if (((IDeviceEnumerator)new DeviceEnumerator()).EnumAudioEndpoints(RENDER, ACTIVE, out devices) < 0 || devices.GetCount(out n) < 0) return all;
    for (int i = 0; i < n; i++) {
      IDevice device;
      if (devices.Item(i, out device) < 0) continue;
      var sessions = make(device, typeof(ISessions)) as ISessions;
      ISessionList list;
      int m;
      if (sessions == null || sessions.GetSessionEnumerator(out list) < 0 || list.GetCount(out m) < 0) continue;
      string to = null;
      IVolume output = null;
      for (int k = 0; k < m; k++) {
        object session;
        int state, pid;
        if (list.GetSession(k, out session) < 0) continue;
        var s = session as ISession;
        // 1: something of it is open. The system's own sounds say so by 0.
        if (s == null || s.GetState(out state) < 0 || state != 1 || s.IsSystemSoundsSession() == 0 || s.GetProcessId(out pid) < 0) continue;
        string app = NameOf(pid, ours);
        if (app == null) continue;
        if (to == null) { to = To(device); output = make(device, typeof(IVolume)) as IVolume; }
        all.Add(new Player { App = app, To = to, Meter = session as IMeter, Volume = session as ISessionVolume, Output = output });
      }
    }
    return all;
  }
  static readonly object looking = new object();
  static readonly Dictionary<string, DateTime> heard = new Dictionary<string, DateTime>();
  static bool cannot;
  /** The meters show one moment, and speech has gaps: they are read ten times a second, and who has one once a second. */
  static void Listen(int ours) {
    int turn = 0;
    var players = new List<Player>();
    while (true) {
      try {
        if (turn++ % 10 == 0) {
          players = Players(ours);
          if (turn % 600 == 1) names.Clear();
        }
        foreach (Player p in players) {
          float peak, level;
          int mute;
          if (p.Meter == null || p.Meter.GetPeakValue(out peak) < 0 || peak < AUDIBLE) continue;
          if (p.Volume != null && p.Volume.GetMute(out mute) >= 0 && mute != 0) continue;
          if (p.Volume != null && p.Volume.GetMasterVolume(out level) >= 0 && level * peak < AUDIBLE) continue;
          if (p.Output != null && p.Output.GetMute(out mute) >= 0 && mute != 0) continue;
          if (p.Output != null && p.Output.GetMasterVolumeLevelScalar(out level) >= 0 && level <= 0) continue;
          lock (looking) heard[p.To + "\n" + p.App] = DateTime.UtcNow;
        }
        cannot = false;
      } catch (Exception) { cannot = true; players.Clear(); turn = 0; System.Threading.Thread.Sleep(900); }
      System.Threading.Thread.Sleep(100);
    }
  }
  static string Plays() {
    if (cannot) return "null";
    var line = new StringBuilder("[");
    lock (looking) foreach (var h in heard) {
      if ((DateTime.UtcNow - h.Value).TotalMilliseconds > LINGERS_MS) continue;
      int cut = h.Key.IndexOf('\n');
      line.Append(line.Length > 1 ? "," : "").Append("{\"app\":\"").Append(Clean(h.Key.Substring(cut + 1))).Append("\",\"to\":\"").Append(Clean(h.Key.Substring(0, cut))).Append("\"}");
    }
    return line.Append(']').ToString();
  }

  static bool sound;
  static void Read(int ours) {
    var mic = new List<string>();
    string error = null;
    try { Users("microphone", mic); Users("webcam", mic); } catch (Exception e) { error = e.Message; }
    var line = new StringBuilder("{\"mic\":");
    if (error != null) line.Append("null");
    else {
      line.Append('[');
      for (int i = 0; i < mic.Count; i++) line.Append(i > 0 ? "," : "").Append('"').Append(Clean(mic[i])).Append('"');
      line.Append(']');
    }
    line.Append(",\"on\":").Append(mic.Count > 0 ? "true" : "false").Append(",\"full\":").Append(!sound && Full(ours) ? "true" : "false").Append(",\"awake\":null");
    line.Append(",\"plays\":").Append(sound ? Plays() : "null");
    if (error != null) line.Append(",\"err\":\"").Append(Clean(error)).Append('"');
    Console.Out.WriteLine(line.Append('}').ToString());
    Console.Out.Flush();
  }

  /** One more for each line that comes in. A program, not PowerShell, waits for them, so it is there within a moment. */
  static void Answer(int parent) {
    var lines = new StreamReader(Console.OpenStandardInput());
    while (lines.ReadLine() != null) Read(parent);
    Environment.Exit(0);
  }

  public static void Run(int parent, int every, bool once, bool ask, bool soundAlone) {
    sound = soundAlone;
    if (sound) {
      var listens = new System.Threading.Thread(delegate() { Listen(parent); });
      listens.IsBackground = true;
      listens.Start();
      if (once) System.Threading.Thread.Sleep(LINGERS_MS);
    }
    // The real pixels of every screen, whatever its scale: a window on a scaled one is not cut short.
    SetProcessDPIAware();
    IntPtr mayorly = parent > 0 ? OpenProcess(SYNCHRONIZE, false, parent) : IntPtr.Zero;
    if (ask) {
      var asks = new System.Threading.Thread(delegate() { Answer(parent); });
      asks.IsBackground = true;
      asks.Start();
    }
    while (true) {
      Read(parent);
      if (once) return;
      // Without a timer until Mayorly is gone, which this wait is over for as well.
      uint wait = every > 0 ? (uint)every : 0xFFFFFFFF;
      if (mayorly != IntPtr.Zero ? WaitForSingleObject(mayorly, wait) == 0 : parent > 0) return;
      if (mayorly == IntPtr.Zero) System.Threading.Thread.Sleep(every > 0 ? every : System.Threading.Timeout.Infinite);
    }
  }
}
'@
[BusyWatch]::Run($Parent, $Every, [bool]$Once, [bool]$Ask, [bool]$Sound)
