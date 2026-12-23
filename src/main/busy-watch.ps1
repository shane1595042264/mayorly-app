# Mayorly: whether you are in a call or behind something full screen, for the eye break, which must
# never land on either. Every -Every ms one line on stdout, JSON:
#   {"mic":["Zoom.exe"],"on":true,"full":false,"awake":null}
# mic: the programs using a microphone or a camera now, as Windows keeps them for Settings, Privacy;
# full: the window in front covers its whole screen and has no title bar (a game, a film, slides), so a
# maximized window is not one. Windows does not say who keeps the screen awake without an administrator,
# so awake is null. It opens no microphone and no camera, takes no picture and reads no window's name.
# Quits when Mayorly does.
#
#   powershell -File busy-watch.ps1 -Parent <Mayorly's pid> [-Every 1000] [-Once]
param([int]$Parent = 0, [int]$Every = 1000, [switch]$Once)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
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
    line.Append(",\"on\":").Append(mic.Count > 0 ? "true" : "false").Append(",\"full\":").Append(Full(ours) ? "true" : "false").Append(",\"awake\":null");
    if (error != null) line.Append(",\"err\":\"").Append(Clean(error)).Append('"');
    Console.Out.WriteLine(line.Append('}').ToString());
    Console.Out.Flush();
  }

  public static void Run(int parent, int every, bool once) {
    // The real pixels of every screen, whatever its scale: a window on a scaled one is not cut short.
    SetProcessDPIAware();
    IntPtr mayorly = parent > 0 ? OpenProcess(SYNCHRONIZE, false, parent) : IntPtr.Zero;
    while (true) {
      Read(parent);
      if (once) return;
      if (mayorly != IntPtr.Zero ? WaitForSingleObject(mayorly, (uint)every) == 0 : parent > 0) return;
      if (mayorly == IntPtr.Zero) System.Threading.Thread.Sleep(every);
    }
  }
}
'@
[BusyWatch]::Run($Parent, $Every, [bool]$Once)
