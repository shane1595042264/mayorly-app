# Mayorly: what is selected in the program somebody is in, as they press the key that makes a task of it (grab.ts), as
# grab.swift reads it on a Mac: the words, the program's name, the window's title and, of a web page, its address. For each
# line that comes in on stdin it looks once and says one line of JSON; it ends with stdin.
#   {"ready":true}       first of all, once it can
#   {"text":"Water the ferns","app":"Google Chrome","title":"Ferns indoors - Google Chrome","url":"https://garden.example/ferns"}
#                        "text" is "" with nothing selected, or nothing the program says of it
#   {"no":"password"}    the cursor is in a password box: nothing of it was read
#   {"no":"admin"}       the program runs as administrator, and Windows lets nobody else read it
#   {"no":"own"}         it is Mayorly itself that has the keyboard
# It reads through UI Automation, only at such a line and only the program in front, and never the clipboard, which stays
# as it is; it presses no key. Nothing is written anywhere.
param([int]$Not = 0)
$ErrorActionPreference = 'Stop'

function Say-Line([hashtable]$h) {
  $line = ConvertTo-Json $h -Compress
  # Nothing but ASCII: who reads it takes it for UTF-8, whatever code page this computer writes in.
  [Console]::Out.WriteLine([regex]::Replace($line, '[^\x20-\x7e]', { param($m) '\u{0:x4}' -f [int][char]$m.Value }))
  [Console]::Out.Flush()
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Automation;
using System.Windows.Automation.Text;

/** What was found. Asked for from here and not from the script: Windows' readers of the older kinds of boxes are found by who asks first (press.ps1). */
public sealed class Seen {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct GUITHREADINFO { public int cbSize; public uint flags; public IntPtr hwndActive; public IntPtr hwndFocus; public IntPtr hwndCapture; public IntPtr hwndMenuOwner; public IntPtr hwndMoveSize; public IntPtr hwndCaret; public RECT rcCaret; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder s, int most);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder name, int most);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w, int what);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GUITHREADINFO info);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")] static extern IntPtr Ask(IntPtr w, uint what, IntPtr a, IntPtr b, uint how, uint ms, out IntPtr said);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")] static extern IntPtr AskText(IntPtr w, uint what, IntPtr most, StringBuilder text, uint how, uint ms, out IntPtr said);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

  public string App; public string Title = ""; public string Text = ""; public string Url; public string No;

  /** Whether it runs as administrator while this does not: Windows keeps what is in it to itself then, and says so to nobody. */
  static bool Above(uint pid) {
    IntPtr p = OpenProcess(0x1000, false, pid), token;
    if (p == IntPtr.Zero) return Marshal.GetLastWin32Error() == 5;
    try {
      if (OpenProcessToken(p, 8, out token)) { CloseHandle(token); return false; }
      return Marshal.GetLastWin32Error() == 5;
    } finally { CloseHandle(p); }
  }
  /** "Google Chrome" for chrome, as the program calls itself. */
  static string NameOf(Process p) {
    string said = null;
    try { said = p.MainModule.FileVersionInfo.FileDescription; } catch (Exception) { }
    return string.IsNullOrWhiteSpace(said) ? p.ProcessName : said.Trim();
  }
  static string SelectedIn(AutomationElement e) {
    object pattern;
    if (!e.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) return "";
    StringBuilder all = new StringBuilder();
    foreach (TextPatternRange r in ((TextPattern)pattern).GetSelection()) all.Append(all.Length > 0 ? "\n" : "").Append(r.GetText(6000));
    return all.ToString().Trim();
  }

  /**
   * A box of the oldest kind, asked in Windows' own way: UI Automation knows of some of them only that they are there.
   * True for one: then it is known whether it is a password box, whose words are never asked for.
   */
  bool Old(uint thread) {
    GUITHREADINFO g = new GUITHREADINFO();
    g.cbSize = Marshal.SizeOf(typeof(GUITHREADINFO));
    if (!GetGUIThreadInfo(thread, ref g) || g.hwndFocus == IntPtr.Zero) return false;
    StringBuilder name = new StringBuilder(256);
    GetClassName(g.hwndFocus, name, 256);
    string kind = name.ToString().ToUpperInvariant();
    if (!kind.Contains("EDIT")) return false;
    if ((GetWindowLong(g.hwndFocus, -16) & 0x20) != 0) { No = "password"; return true; }
    // A rich one counts its line ends in another way than it writes them out.
    if (kind.Contains("RICH")) return false;
    IntPtr marked, length;
    if (Ask(g.hwndFocus, 0x00B0, IntPtr.Zero, IntPtr.Zero, 2, 400, out marked) == IntPtr.Zero) return false;
    int begins = (int)(marked.ToInt64() & 0xFFFF), ends = (int)((marked.ToInt64() >> 16) & 0xFFFF);
    // Past 65,535 letters it cannot say where.
    if (ends <= begins || ends == 0xFFFF) return false;
    StringBuilder all = new StringBuilder(ends + 2);
    if (AskText(g.hwndFocus, 0x000D, new IntPtr(ends + 1), all, 2, 400, out length) == IntPtr.Zero || all.Length < ends) return false;
    Text = all.ToString(begins, Math.Min(ends - begins, 6000)).Trim();
    return true;
  }

  public static Seen Now(int not) {
    Seen s = new Seen();
    IntPtr window = GetForegroundWindow();
    uint id;
    uint thread = GetWindowThreadProcessId(window, out id);
    if (id == 0) return s;
    Process process;
    try { process = Process.GetProcessById((int)id); } catch (ArgumentException) { return s; }
    // Every process of Mayorly's has its name.
    string mine = null;
    try { if (not != 0) mine = Process.GetProcessById(not).ProcessName; } catch (ArgumentException) { }
    if (id == not || process.ProcessName == mine) { s.No = "own"; return s; }
    s.App = NameOf(process);
    if (Above(id)) { s.No = "admin"; return s; }
    StringBuilder title = new StringBuilder(512);
    GetWindowText(window, title, 512);
    s.Title = title.ToString();
    if (s.Old(thread)) return s;
    // The element with the cursor and what it is in: on a page the cursor may be on a link while the words beside it are
    // what is selected, which the page says and the link does not. The outermost page is the one whose address it is.
    AutomationElement e = AutomationElement.FocusedElement;
    for (int i = 0; i < 60 && e != null; i++) {
      if (e.Current.IsPassword) { s.No = "password"; s.Text = ""; return s; }
      if (s.Text == "") s.Text = SelectedIn(e);
      object v;
      if (e.Current.ControlType == ControlType.Document && e.TryGetCurrentPattern(ValuePattern.Pattern, out v)) {
        string at = ((ValuePattern)v).Current.Value;
        if (at != null && (at.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || at.StartsWith("http://", StringComparison.OrdinalIgnoreCase))) s.Url = at;
      }
      if (e.Current.NativeWindowHandle == window.ToInt32()) break;
      e = TreeWalker.ControlViewWalker.GetParent(e);
    }
    return s;
  }

  /** The first look loads what it takes, a second of it on a slow computer; and the readers of the older kinds of boxes. */
  public static void Warm() {
    try {
      AssemblyName with = typeof(AutomationElement).Assembly.GetName();
      ClientSettings.RegisterClientSideProviderAssembly(new AssemblyName("UIAutomationClientsideProviders, Version=" + with.Version + ", Culture=neutral, PublicKeyToken=31bf3856ad364e35"));
    } catch (Exception) { }
    try { if (AutomationElement.FocusedElement == null) return; } catch (Exception) { }
  }
}
'@

function Read-Now {
  $s = [Seen]::Now($Not)
  if ($s.No) { $line = @{ no = $s.No }; if ($s.App) { $line.app = $s.App }; return $line }
  $line = @{ text = $s.Text }
  if ($s.App) { $line.app = $s.App; $line.title = $s.Title }
  if ($s.Url) { $line.url = $s.Url }
  $line
}

[Seen]::Warm()
Say-Line @{ ready = $true }
while ($null -ne [Console]::In.ReadLine()) {
  try { Say-Line (Read-Now) }
  # An element that went away while it was looked at, or a program that does not answer.
  catch { Say-Line @{ text = ''; why = $_.Exception.GetType().Name } }
}
