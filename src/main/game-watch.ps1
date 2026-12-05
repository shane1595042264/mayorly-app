# Mayorly: how hard Baldur's Gate 3 works the graphics card, for the loading screen rule. Every
# -Every ms one line on stdout, JSON: {"pid":50520,"gpu":31.2,"min":false} while the game runs (gpu
# is the share of the GPU's 3D engines the game used since the line before, summed over them; min
# is its window minimized), {"pid":0} while it does not, and {"pid":..,"gpu":null,"err":".."} when
# Windows will not say. Windows keeps these numbers for Task Manager; nothing on the screen is read,
# nothing is written anywhere. Quits when Mayorly does.
#
#   powershell -File game-watch.ps1 -Parent <Mayorly's pid> [-Every 1000]
param([int]$Parent = 0, [int]$Every = 1000)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
public static class GameWatch {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  const uint SYNCHRONIZE = 0x00100000;
  static readonly string[] Names = { "bg3_dx11", "bg3" };

  static bool Alive(IntPtr h) { return h != IntPtr.Zero && WaitForSingleObject(h, 0) == 258; }

  /** A message as the inside of a JSON string: no quotes, backslashes or control characters. */
  static string Clean(string m) {
    var s = new StringBuilder();
    foreach (char c in m) s.Append(c == '"' || c == (char)92 ? (char)39 : c < ' ' ? ' ' : c);
    return s.ToString();
  }

  public static void Run(int parent, int every) {
    IntPtr mayorly = parent > 0 ? OpenProcess(SYNCHRONIZE, false, parent) : IntPtr.Zero;
    IntPtr game = IntPtr.Zero;
    IntPtr window = IntPtr.Zero;
    int pid = 0;
    DateTime lookedAt = DateTime.MinValue;
    var category = new PerformanceCounterCategory("GPU Engine");
    var before = new Dictionary<string, CounterSample>();
    while (true) {
      if (parent > 0 && !Alive(mayorly)) return;
      if (pid != 0 && !Alive(game)) { CloseHandle(game); game = IntPtr.Zero; window = IntPtr.Zero; pid = 0; before.Clear(); }
      if (pid == 0 && (DateTime.Now - lookedAt).TotalSeconds >= 5) {
        lookedAt = DateTime.Now;
        foreach (var name in Names) {
          var found = Process.GetProcessesByName(name);
          if (found.Length > 0) { pid = found[0].Id; game = OpenProcess(SYNCHRONIZE, false, pid); break; }
        }
      }
      string line;
      if (pid == 0) line = "{\"pid\":0}";
      else {
        try {
          // One read of the whole category a look; a counter of its own per engine would read it once each.
          var now = new Dictionary<string, CounterSample>();
          var prefix = "pid_" + pid + "_";
          foreach (InstanceData d in category.ReadCategory()["utilization percentage"].Values)
            if (d.InstanceName.StartsWith(prefix) && d.InstanceName.Contains("engtype_3D")) now[d.InstanceName] = d.Sample;
          double gpu = 0;
          int seen = 0;
          foreach (var e in now) {
            CounterSample old;
            if (before.TryGetValue(e.Key, out old)) { gpu += CounterSample.Calculate(old, e.Value); seen++; }
          }
          before = now;
          if (window == IntPtr.Zero || !IsWindow(window)) window = Process.GetProcessById(pid).MainWindowHandle;
          string min = window != IntPtr.Zero && IsIconic(window) ? "true" : "false";
          string g = seen == 0 ? "null" : Math.Round(gpu, 1).ToString(CultureInfo.InvariantCulture);
          line = "{\"pid\":" + pid + ",\"gpu\":" + g + ",\"min\":" + min + "}";
        } catch (Exception ex) {
          line = "{\"pid\":" + pid + ",\"gpu\":null,\"err\":\"" + Clean(ex.Message) + "\"}";
        }
      }
      Console.Out.WriteLine(line);
      Console.Out.Flush();
      System.Threading.Thread.Sleep(every);
    }
  }
}
'@
[GameWatch]::Run($Parent, [Math]::Max(250, $Every))
