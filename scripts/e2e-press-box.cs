using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

// For src/main/press.test.ts on CI's Windows runner alone (.github/workflows/ci.yml, job press): the windows a shortcut
// for words of the person's own meets. "mail" is what somebody is writing in, and stands in front; the others are an app
// that has Ctrl+Alt+J, and a box that comes up at it, or whatever its kind does instead. What to do next is written into
// a file beside it, and what came of it is there at the end.
class Box : Form {
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr w, int id, uint mods, uint key);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, uint data, IntPtr extra);
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint what, uint x, IntPtr value, uint how);
  readonly string kind, file;
  readonly int late;
  readonly TextBox text = new TextBox();
  readonly StringBuilder raw = new StringBuilder();
  Form shown;
  int pressed, entered;
  /** Since how many looks it has been on its way to the front; -1: it is not to go there. */
  int coming = -1;
  Box(string kind, int late, string file) {
    this.kind = kind; this.late = late; this.file = file;
    StartPosition = FormStartPosition.Manual;
    ShowInTaskbar = kind == "mail";
    Location = kind == "mail" ? new Point(40, 40) : new Point(-4000, -4000);
    Size = new Size(420, 160);
    Text = "a test of Mayorly's";
    if (kind == "mail") { text.Multiline = true; text.Dock = DockStyle.Fill; Controls.Add(text); }
    var t = new Timer { Interval = 30 };
    t.Tick += delegate {
      if (coming >= 0) ToFront();
      string asked = file + ".do";
      if (!File.Exists(asked)) return;
      string what;
      try { what = File.ReadAllText(asked); File.Delete(asked); } catch (IOException) { return; }
      if (what == "front") coming = 0;
      else { t.Stop(); Tell(); Application.Exit(); }
    };
    t.Start();
  }
  /** The window somebody is in: what they write in, or the box that is open. It says so once it really has the front. */
  void ToFront() {
    Form of = kind != "mail" && shown != null ? shown : this;
    if (coming > 0 && GetForegroundWindow() == of.Handle) {
      coming = -1;
      File.WriteAllText(file + ".front", "yes");
      return;
    }
    if (coming++ % 8 != 0) return;
    SetForegroundWindow(of.Handle);
    of.Activate();
    text.Focus();
    if (GetForegroundWindow() == of.Handle) return;
    // Windows gives it only to whom somebody has just used: then it is clicked, as they would.
    Cursor.Position = of.PointToScreen(new Point(of.ClientSize.Width / 2, of.ClientSize.Height - 12));
    mouse_event(2, 0, 0, 0, IntPtr.Zero);
    mouse_event(4, 0, 0, 0, IntPtr.Zero);
  }
  protected override void OnShown(EventArgs e) {
    base.OnShown(e);
    // Whoever asks for the front gets it, as somebody's click would.
    if (kind == "mail") SystemParametersInfo(0x2001, 0, IntPtr.Zero, 2);
    else if (!RegisterHotKey(Handle, 1, 1 | 2, 0x4A)) raw.Append("the shortcut was taken");
    // It is open from the last question.
    if (kind == "switch") Open();
    File.WriteAllText(file + ".ready", "ready");
  }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x0312) {
      pressed++;
      if (kind != "nothing") { var t = new Timer { Interval = Math.Max(1, late) }; t.Tick += delegate { t.Stop(); Open(); }; t.Start(); }
    }
    base.WndProc(ref m);
  }
  class Plain : Form {
    public Action<char> Got;
    // It comes up over the others and leaves the keyboard where it was.
    public bool Shy;
    protected override bool ShowWithoutActivation { get { return Shy; } }
    protected override void OnKeyPress(KeyPressEventArgs e) { Got(e.KeyChar); }
  }
  void Open() {
    if (shown != null) {
      if (kind == "switch" && shown.Visible) { shown.Hide(); return; }
    } else if (kind == "raw" || kind == "shy" || kind == "asks") {
      var p = new Plain { Shy = kind != "raw", TopMost = kind != "raw" };
      // A question with an answer in its middle, which nobody is to press.
      if (kind == "asks") {
        var yes = new Button { Text = "Yes", Dock = DockStyle.Fill };
        yes.Click += delegate { entered++; };
        p.Controls.Add(yes);
      }
      p.Got = delegate(char c) { if (c == '\r') entered++; else raw.Append(c); };
      shown = p;
    } else {
      shown = new Form();
      text.Dock = DockStyle.Top;
      text.UseSystemPasswordChar = kind == "password";
      text.KeyDown += delegate(object s, KeyEventArgs e) { if (e.KeyCode == Keys.Enter) { entered++; e.SuppressKeyPress = true; } };
      // Something else comes up in the middle of the words.
      if (kind == "thief") text.TextChanged += delegate {
        if (text.Text.Length < 10 || shown.OwnedForms.Length > 0) return;
        var other = new Plain { StartPosition = FormStartPosition.Manual, Location = new Point(700, 420), Size = new Size(300, 100) };
        other.Got = delegate(char c) { raw.Append(c); };
        other.Show(shown);
        other.Activate();
      };
      shown.Controls.Add(text);
    }
    shown.StartPosition = FormStartPosition.Manual;
    shown.Location = new Point(520, 300);
    shown.Size = new Size(420, 120);
    shown.Show();
    if (kind == "shy" || kind == "asks") return;
    SetForegroundWindow(shown.Handle);
    shown.Activate();
    if (kind != "raw") text.Focus();
  }
  void Tell() { File.WriteAllText(file, pressed + "\n" + entered + "\n" + text.Text.Replace("\r\n", " ") + "\n" + raw, Encoding.UTF8); }
  [STAThread] static void Main(string[] a) { Application.Run(new Box(a[0], int.Parse(a[1]), a[2])); }
}
