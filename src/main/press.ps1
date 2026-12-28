# Mayorly: presses a shortcut for words of the person's own (MAYOR-89), and types what they said after them where that led.
# This is the hands and the eyes, as press.swift is on a Mac; where the words go is decided by shared/pressing.ts, look by
# look. One line of JSON each way, until stdin ends:
#   {"ready":true,"own":"mayorly"}                                       first of all, once it can
#   {"id":1,"do":"look"}                                              -> {"id":1,"app":"claude","window":"1312","el":"42.1.7","is":"text","windows":[["1312","claude"]]}
#   {"id":2,"do":"press","mods":["alt"],"key":"Space"}                -> {"id":2,"ok":true}, with "at":"KeyY" the key at that place, whatever it types
#   {"id":3,"do":"type","text":"how far","app":"claude","window":"1312"} -> {"id":3,"ok":true}
#   {"id":4,"do":"enter","app":"claude","window":"1312"}              -> {"id":4,"ok":true}
#   {"id":5,"do":"click","app":"claude","window":"1312"}              -> {"id":5,"ok":true}, into the text box in that window
#                                                                         "anyway":true into the middle of one that says nothing at all of what is in it
#   {"id":6,"do":"escape","app":"claude","window":"1312"}             -> {"id":6,"ok":true}
#   or "no": "key" there is none such, "admin" the program in front runs as administrator and Windows lets nobody else press
#   keys in it, "moved" something else has the keyboard now and nothing was typed, "password" it is a password box,
#   "box" there is no text box in that window, or it does not say so yet, "covered" something lies over it, "busy" a mouse
#   button is down
# It reads which element has the keyboard and what kind that is, never what is in it, and which windows are there, never
# their titles. Nothing is written anywhere.
param([int]$Parent = 0)
$ErrorActionPreference = 'Stop'

function Say-Line([hashtable]$h) {
  [Console]::Out.WriteLine((ConvertTo-Json $h -Compress -Depth 4))
  [Console]::Out.Flush()
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

public static class Presser {
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct EITHER { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public EITHER u; }
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct GUITHREADINFO { public int cbSize; public uint flags; public IntPtr hwndActive; public IntPtr hwndFocus; public IntPtr hwndCapture; public IntPtr hwndMenuOwner; public IntPtr hwndMoveSize; public IntPtr hwndCaret; public RECT rcCaret; }
  delegate bool Each(IntPtr w, IntPtr x);
  [DllImport("user32.dll")] static extern uint GetDoubleClickTime();
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint how);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short VkKeyScanEx(char c, IntPtr layout);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GUITHREADINFO info);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder name, int most);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w, int what);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr x);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr w, uint what);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr how);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr w, int what, out int value, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref int size);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

  const uint UP = 2, EXTENDED = 1, UNICODE = 4, SCAN = 8;

  /** The keys as Electron names them in a shortcut. */
  static readonly Dictionary<string, int> named = new Dictionary<string, int> {
    { "space", 0x20 }, { "enter", 0x0D }, { "return", 0x0D }, { "tab", 0x09 }, { "backspace", 0x08 }, { "delete", 0x2E }, { "insert", 0x2D }, { "home", 0x24 }, { "end", 0x23 },
    { "pageup", 0x21 }, { "pagedown", 0x22 }, { "left", 0x25 }, { "up", 0x26 }, { "right", 0x27 }, { "down", 0x28 }, { "escape", 0x1B }, { "esc", 0x1B },
    { "numadd", 0x6B }, { "numsub", 0x6D }, { "nummult", 0x6A }, { "numdiv", 0x6F }, { "numdec", 0x6E },
  };
  /** Where a character is on an American keyboard, for one the keyboard in use has nowhere by itself. */
  static readonly Dictionary<string, int> american = new Dictionary<string, int> {
    { ";", 0xBA }, { "=", 0xBB }, { ",", 0xBC }, { "-", 0xBD }, { ".", 0xBE }, { "/", 0xBF }, { "`", 0xC0 }, { "[", 0xDB }, { "\\", 0xDC }, { "]", 0xDD }, { "'", 0xDE },
  };
  /** The places on the keyboard, as a page names them, by the code each sends. */
  static readonly Dictionary<string, ushort> places = new Dictionary<string, ushort> {
    { "Digit1", 0x02 }, { "Digit2", 0x03 }, { "Digit3", 0x04 }, { "Digit4", 0x05 }, { "Digit5", 0x06 }, { "Digit6", 0x07 }, { "Digit7", 0x08 }, { "Digit8", 0x09 }, { "Digit9", 0x0A }, { "Digit0", 0x0B },
    { "Minus", 0x0C }, { "Equal", 0x0D }, { "KeyQ", 0x10 }, { "KeyW", 0x11 }, { "KeyE", 0x12 }, { "KeyR", 0x13 }, { "KeyT", 0x14 }, { "KeyY", 0x15 }, { "KeyU", 0x16 }, { "KeyI", 0x17 }, { "KeyO", 0x18 }, { "KeyP", 0x19 },
    { "BracketLeft", 0x1A }, { "BracketRight", 0x1B }, { "KeyA", 0x1E }, { "KeyS", 0x1F }, { "KeyD", 0x20 }, { "KeyF", 0x21 }, { "KeyG", 0x22 }, { "KeyH", 0x23 }, { "KeyJ", 0x24 }, { "KeyK", 0x25 }, { "KeyL", 0x26 },
    { "Semicolon", 0x27 }, { "Quote", 0x28 }, { "Backquote", 0x29 }, { "Backslash", 0x2B }, { "KeyZ", 0x2C }, { "KeyX", 0x2D }, { "KeyC", 0x2E }, { "KeyV", 0x2F }, { "KeyB", 0x30 }, { "KeyN", 0x31 }, { "KeyM", 0x32 },
    { "Comma", 0x33 }, { "Period", 0x34 }, { "Slash", 0x35 }, { "IntlBackslash", 0x56 },
  };
  static readonly HashSet<int> extended = new HashSet<int> { 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x6F, 0x5B };

  static int KeyOf(string key) {
    string k = key.ToLowerInvariant();
    int code, n;
    if (named.TryGetValue(k, out code)) return code;
    if (k.Length == 1) {
      // The key that types it by itself, on the keyboard of whoever is in front.
      uint pid;
      short there = VkKeyScanEx(k[0], GetKeyboardLayout(GetWindowThreadProcessId(GetForegroundWindow(), out pid)));
      if (there != -1 && (there >> 8) == 0) return there & 0xFF;
      if ((k[0] >= 'a' && k[0] <= 'z') || (k[0] >= '0' && k[0] <= '9')) return char.ToUpperInvariant(k[0]);
      return american.TryGetValue(k, out code) ? code : 0;
    }
    if (k.StartsWith("num") && k.Length == 4 && char.IsDigit(k[3])) return 0x60 + (k[3] - '0');
    if (k.StartsWith("f") && int.TryParse(k.Substring(1), out n) && n >= 1 && n <= 24) return 0x6F + n;
    return 0;
  }
  static INPUT Input(ushort vk, ushort scan, uint flags) {
    INPUT i = new INPUT();
    i.type = 1;
    i.u.ki.wVk = vk;
    i.u.ki.wScan = scan;
    i.u.ki.dwFlags = flags;
    return i;
  }
  static void Send(params INPUT[] all) { SendInput((uint)all.Length, all, Marshal.SizeOf(typeof(INPUT))); }
  static void Key(int vk, bool down) {
    Send(Input((ushort)vk, (ushort)MapVirtualKey((uint)vk, 0), (down ? 0 : UP) | (extended.Contains(vk) ? EXTENDED : 0)));
  }

  /** Windows takes no key press for a program that runs as administrator from one that does not, and says so to nobody. */
  static bool Above(IntPtr window) {
    uint pid;
    GetWindowThreadProcessId(window, out pid);
    if (pid == 0) return false;
    IntPtr p = OpenProcess(0x1000, false, pid), token;
    if (p == IntPtr.Zero) return Marshal.GetLastWin32Error() == 5;
    try {
      if (OpenProcessToken(p, 8, out token)) { CloseHandle(token); return false; }
      return Marshal.GetLastWin32Error() == 5;
    } finally { CloseHandle(p); }
  }

  /** Presses it, or says why not. */
  public static string Press(string[] mods, string name, string place) {
    ushort scan = 0;
    int key = 0;
    string k = name.ToLowerInvariant();
    if (named.ContainsKey(k) || k.Length > 1) key = KeyOf(k);
    else if (string.IsNullOrEmpty(place) || !places.TryGetValue(place, out scan)) key = KeyOf(k);
    if (key == 0 && scan == 0) return "key";
    if (Above(GetForegroundWindow())) return "admin";
    List<int> held = new List<int>();
    foreach (string m in mods) held.Add(m == "ctrl" ? 0x11 : m == "alt" ? 0x12 : m == "shift" ? 0x10 : 0x5B);
    foreach (int h in held) { Key(h, true); Thread.Sleep(8); }
    if (scan != 0) Send(Input(0, scan, SCAN)); else Key(key, true);
    Thread.Sleep(30);
    if (scan != 0) Send(Input(0, scan, SCAN | UP)); else Key(key, false);
    held.Reverse();
    foreach (int h in held) { Thread.Sleep(8); Key(h, false); }
    return "";
  }

  /** Apps by what they are called, so that one started anew is the same. */
  public static string AppOf(uint pid) {
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return pid.ToString();
    try {
      StringBuilder name = new StringBuilder(1024);
      int size = name.Capacity;
      return QueryFullProcessImageName(p, 0, name, ref size) ? System.IO.Path.GetFileNameWithoutExtension(name.ToString()).ToLowerInvariant() : pid.ToString();
    } finally { CloseHandle(p); }
  }

  public class Look { public string App; public string Window; public string El; public string Is = "blank"; }
  static string Text(int[] id) { return id == null || id.Length == 0 ? null : string.Join(".", Array.ConvertAll(id, delegate(int x) { return x.ToString(); })); }

  /** What has the keyboard. Asked from here and not from the script: Windows' readers of the older kinds of boxes are found by who asks first. */
  public static Look Now() {
    Look l = new Look();
    IntPtr front = GetForegroundWindow();
    if (front == IntPtr.Zero) return l;
    uint pid;
    uint thread = GetWindowThreadProcessId(front, out pid);
    l.App = AppOf(pid);
    l.Window = front.ToInt64().ToString();
    try {
      AutomationElement e = AutomationElement.FocusedElement;
      if (e != null) {
        l.El = Text(e.GetRuntimeId());
        ControlType t = e.Current.ControlType;
        if (e.Current.IsPassword) l.Is = "password";
        else if (t == ControlType.Edit || t == ControlType.ComboBox) l.Is = "text";
        else if (t == ControlType.Document) {
          // A web page is one as well, which only reads.
          object v;
          l.Is = e.TryGetCurrentPattern(ValuePattern.Pattern, out v) && ((ValuePattern)v).Current.IsReadOnly ? "blank" : "text";
        } else l.Is = t == ControlType.Window || t == ControlType.Pane || t == ControlType.Group || t == ControlType.Custom ? "blank" : "other";
      }
    } catch (Exception) { }
    // A box of the oldest kind says what it is by its class, whatever UI Automation makes of it.
    GUITHREADINFO g = new GUITHREADINFO();
    g.cbSize = Marshal.SizeOf(typeof(GUITHREADINFO));
    if (GetGUIThreadInfo(thread, ref g) && g.hwndFocus != IntPtr.Zero) {
      StringBuilder name = new StringBuilder(256);
      GetClassName(g.hwndFocus, name, 256);
      if (name.ToString().ToUpperInvariant().Contains("EDIT")) {
        l.Is = (GetWindowLong(g.hwndFocus, -16) & 0x20) != 0 ? "password" : "text";
        l.El = "w" + g.hwndFocus.ToInt64();
      } else if (l.El == null && front != g.hwndFocus) l.El = "w" + g.hwndFocus.ToInt64();
    }
    return l;
  }
  /** The windows somebody could write in. One of another desktop, or of an app that sleeps, says it is visible and is not. */
  public static List<string[]> Windows() {
    List<string[]> all = new List<string[]>();
    EnumWindows(delegate(IntPtr w, IntPtr x) {
      int hidden;
      uint pid;
      if (!IsWindowVisible(w) || (DwmGetWindowAttribute(w, 14, out hidden, 4) == 0 && hidden != 0)) return true;
      GetWindowThreadProcessId(w, out pid);
      all.Add(new string[] { w.ToInt64().ToString(), AppOf(pid) });
      return true;
    }, IntPtr.Zero);
    return all;
  }

  /** Whether the keyboard is still there. */
  static string Still(string app, string window) {
    Look l = Now();
    if (l.Is == "password") return "password";
    if (l.App != app || l.Window != window) return "moved";
    return Above(GetForegroundWindow()) ? "admin" : "";
  }
  /** All of it at once: Windows lets nothing of anybody else's in between. */
  public static string Type(string text, string app, string window) {
    string no = Still(app, window);
    if (no != "") return no;
    List<INPUT> all = new List<INPUT>();
    foreach (char c in text) {
      if (c == '\r' || c == '\n') continue;
      all.Add(Input(0, c, UNICODE));
      all.Add(Input(0, c, UNICODE | UP));
    }
    if (all.Count > 0) Send(all.ToArray());
    // Whoever has it is a moment in reading them, and may bring something else up at one: the next look has to come after that.
    Thread.Sleep(30);
    return "";
  }
  public static string One(int key, string app, string window) {
    string no = Still(app, window);
    if (no != "") return no;
    Key(key, true);
    Thread.Sleep(30);
    Key(key, false);
    return "";
  }

  /** The box one writes in, in that window: the largest, and of two alike the lower, where a chat has it. */
  static System.Windows.Rect BoxIn(IntPtr w) {
    System.Windows.Rect best = System.Windows.Rect.Empty;
    Condition edit = new OrCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit), new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document));
    foreach (AutomationElement e in AutomationElement.FromHandle(w).FindAll(TreeScope.Descendants, edit)) {
      try {
        if (e.Current.IsPassword || e.Current.IsOffscreen || !e.Current.IsEnabled || !e.Current.IsKeyboardFocusable) continue;
        object v;
        if (e.TryGetCurrentPattern(ValuePattern.Pattern, out v) ? ((ValuePattern)v).Current.IsReadOnly : e.Current.ControlType == ControlType.Document) continue;
        System.Windows.Rect at = e.Current.BoundingRectangle;
        if (at.IsEmpty || at.Width < 40 || at.Height < 8) continue;
        double more = best.IsEmpty ? 1 : at.Width * at.Height - best.Width * best.Height;
        if (more > 0 || (more == 0 && at.Top > best.Top)) best = at;
      } catch (Exception) { }
    }
    return best;
  }
  /** It says nothing at all of what is in it: there is its title, and what only holds other things. */
  static bool Silent(AutomationElement of, ref int left) {
    for (AutomationElement e = TreeWalker.ControlViewWalker.GetFirstChild(of); e != null; e = TreeWalker.ControlViewWalker.GetNextSibling(e)) {
      if (left-- <= 0) return false;
      ControlType is_ = e.Current.ControlType;
      if (is_ == ControlType.TitleBar) continue;
      if (is_ != ControlType.Pane && is_ != ControlType.Group && is_ != ControlType.Custom && is_ != ControlType.Window) return false;
      if (!Silent(e, ref left)) return false;
    }
    return true;
  }
  static int clicked = 0;
  /** Clicks into it as a hand would, and puts the pointer back where it was. */
  public static string Click(string window, bool anyway) {
    IntPtr w = new IntPtr(long.Parse(window));
    if (Above(w)) return "admin";
    // Where it is in the screen's own pixels, on a screen that shows everything larger as well.
    IntPtr was = IntPtr.Zero;
    try { was = SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { }
    try {
      System.Windows.Rect at = System.Windows.Rect.Empty;
      try {
        at = BoxIn(w);
        int left = 200;
        if (at.IsEmpty && anyway && Silent(AutomationElement.FromHandle(w), ref left)) at = AutomationElement.FromHandle(w).Current.BoundingRectangle;
      } catch (Exception) { }
      if (at.IsEmpty) return "box";
      POINT p = new POINT(), back;
      // Something may lie over a part of it. One that lets clicks through, as Mayorly's own does, lies over nothing.
      bool open = false;
      foreach (double[] part in new double[][] { new double[] { 0.5, 0.5 }, new double[] { 0.2, 0.5 }, new double[] { 0.8, 0.5 }, new double[] { 0.5, 0.2 }, new double[] { 0.5, 0.8 } }) {
        p.X = (int)(at.Left + at.Width * part[0]);
        p.Y = (int)(at.Top + at.Height * part[1]);
        if (open = GetAncestor(WindowFromPoint(p), 2) == w) break;
      }
      if (!open) return "covered";
      if ((GetAsyncKeyState(1) & 0x8000) != 0 || (GetAsyncKeyState(2) & 0x8000) != 0) return "busy";
      // Two clicks at one place in a moment are a double click, which marks the word there, and what is typed takes its place.
      int since = unchecked(Environment.TickCount - clicked), twice = (int)GetDoubleClickTime() + 50;
      if (clicked != 0 && since >= 0 && since < twice) Thread.Sleep(twice - since);
      bool known = GetCursorPos(out back);
      SetCursorPos(p.X, p.Y);
      // Down and up in one go, which nothing comes between: a button left down has the window wait for it, and whoever asks that window anything.
      INPUT down = new INPUT(), up = new INPUT();
      down.u.mi.dwFlags = 2;
      up.u.mi.dwFlags = 4;
      Send(down, up);
      clicked = Environment.TickCount;
      Thread.Sleep(30);
      for (int i = 0; i < 5 && (GetAsyncKeyState(1) & 0x8000) != 0; i++) {
        Send(up);
        Thread.Sleep(30);
      }
      if (known) SetCursorPos(back.X, back.Y);
      return "";
    } finally {
      try { if (was != IntPtr.Zero) SetThreadDpiAwarenessContext(was); } catch (Exception) { }
    }
  }

  /** The first look loads what it takes, a second of it on a slow computer; and the readers of the older kinds of boxes. */
  public static void Warm() {
    try {
      AssemblyName with = typeof(AutomationElement).Assembly.GetName();
      ClientSettings.RegisterClientSideProviderAssembly(new AssemblyName("UIAutomationClientsideProviders, Version=" + with.Version + ", Culture=neutral, PublicKeyToken=31bf3856ad364e35"));
    } catch (Exception) { }
    Now();
  }
}
'@

[Presser]::Warm()
$own = if ($Parent) { [Presser]::AppOf([uint32]$Parent) } else { '' }
Say-Line @{ ready = $true; own = $own }

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $ask = $null
  try { $ask = ConvertFrom-Json $line } catch { continue }
  if ($null -eq $ask.id) { continue }
  try {
    $no = 'key'
    if ($ask.do -eq 'look') {
      $l = [Presser]::Now()
      Say-Line @{ id = $ask.id; app = $l.App; window = $l.Window; el = $l.El; is = $l.Is; windows = @([Presser]::Windows()) }
      continue
    }
    elseif ($ask.do -eq 'press') { $no = [Presser]::Press([string[]]@($ask.mods | Where-Object { $_ }), [string]$ask.key, [string]$ask.at) }
    elseif ($ask.do -eq 'type') { $no = [Presser]::Type([string]$ask.text, [string]$ask.app, [string]$ask.window) }
    elseif ($ask.do -eq 'enter') { $no = [Presser]::One(0x0D, [string]$ask.app, [string]$ask.window) }
    elseif ($ask.do -eq 'escape') { $no = [Presser]::One(0x1B, [string]$ask.app, [string]$ask.window) }
    elseif ($ask.do -eq 'click') { $no = [Presser]::Click([string]$ask.window, [bool]$ask.anyway) }
    if ($no) { Say-Line @{ id = $ask.id; no = $no } } else { Say-Line @{ id = $ask.id; ok = $true } }
  } catch { Say-Line @{ id = $ask.id; no = 'helper'; why = $_.Exception.Message } }
}
