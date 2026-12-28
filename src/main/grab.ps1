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

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Seen {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder s, int most);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  public static IntPtr Window() { return GetForegroundWindow(); }
  public static uint Pid(IntPtr w) { uint pid; GetWindowThreadProcessId(w, out pid); return pid; }
  public static string Title(IntPtr w) { StringBuilder s = new StringBuilder(512); GetWindowText(w, s, 512); return s.ToString(); }
  /** Whether it runs as administrator while this does not: Windows keeps what is in it to itself then, and says so to nobody. */
  public static bool Above(uint pid) {
    IntPtr p = OpenProcess(0x1000, false, pid), token;
    if (p == IntPtr.Zero) return Marshal.GetLastWin32Error() == 5;
    try {
      if (OpenProcessToken(p, 8, out token)) { CloseHandle(token); return false; }
      return Marshal.GetLastWin32Error() == 5;
    } finally { CloseHandle(p); }
  }
}
'@

$A = [System.Windows.Automation.AutomationElement]
$T = [System.Windows.Automation.TextPattern]::Pattern
$V = [System.Windows.Automation.ValuePattern]::Pattern
$document = [System.Windows.Automation.ControlType]::Document
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker

# "Google Chrome" for chrome, as the program calls itself.
function Name-Of($process) {
  try { $said = $process.MainModule.FileVersionInfo.FileDescription } catch { $said = '' }
  if ([string]::IsNullOrWhiteSpace($said)) { $process.ProcessName } else { $said.Trim() }
}
function Selected-In($element) {
  $pattern = $null
  if (-not $element.TryGetCurrentPattern($T, [ref]$pattern)) { return '' }
  (@($pattern.GetSelection() | ForEach-Object { $_.GetText(6000) }) -join "`n").Trim()
}

function Read-Now {
  $window = [Seen]::Window()
  $id = [Seen]::Pid($window)
  if ($id -eq 0) { return @{ text = '' } }
  $process = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($null -eq $process) { return @{ text = '' } }
  # Every process of Mayorly's has its name.
  $mine = if ($Not) { Get-Process -Id $Not -ErrorAction SilentlyContinue }
  if ($id -eq $Not -or ($mine -and $process.ProcessName -eq $mine.ProcessName)) { return @{ no = 'own' } }
  $name = Name-Of $process
  if ([Seen]::Above($id)) { return @{ no = 'admin'; app = $name } }
  $line = @{ text = ''; app = $name; title = [Seen]::Title($window) }
  # The element with the cursor and what it is in: on a page the cursor may be on a link while the words beside it are what
  # is selected, which the page says and the link does not. The outermost page is the one whose address it is.
  $e = $A::FocusedElement
  for ($i = 0; $i -lt 60 -and $null -ne $e; $i++) {
    if ($e.Current.IsPassword) { return @{ no = 'password'; app = $name } }
    if (-not $line.text) { $line.text = [string](Selected-In $e) }
    if ($e.Current.ControlType -eq $document) {
      $pattern = $null
      if ($e.TryGetCurrentPattern($V, [ref]$pattern) -and $pattern.Current.Value -match '^https?://') { $line.url = $pattern.Current.Value }
    }
    if ($e.Current.NativeWindowHandle -eq [int]$window) { break }
    $e = $walker.GetParent($e)
  }
  $line
}

Say-Line @{ ready = $true }
while ($null -ne [Console]::In.ReadLine()) {
  try { Say-Line (Read-Now) }
  # An element that went away while it was looked at, or a program that does not answer.
  catch { Say-Line @{ text = ''; why = $_.Exception.GetType().Name } }
}
