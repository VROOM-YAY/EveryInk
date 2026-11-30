// EveryInk Setup + Uninstaller
// ----------------------------------------------------------------------------
// Built by installer\build.ps1 (just run package.bat in the EveryInk folder).
// It is compiled with the C# compiler that ships with every Windows 10/11 PC
// (.NET Framework 4), so nothing extra has to be installed.
//   * Compiled normally                 -> "EveryInk Setup.exe" (the app files are embedded inside)
//   * Compiled with /define:UNINSTALLER -> "Uninstall EveryInk.exe" (copied into the install folder;
//     same black-and-white window as Setup, no console window anywhere)
// Language level: C# 5 (no $"..." strings, no ?. operator, no nameof).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace EveryInkSetup
{
    static class Theme
    {
        // EveryInk's one theme: black ink on white paper (src/everyink/ui/css/app.css)
        public static readonly Color Paper = Color.FromArgb(0xFF, 0xFF, 0xFF);
        public static readonly Color Well = Color.FromArgb(0xF4, 0xF4, 0xF4);
        public static readonly Color Wash = Color.FromArgb(0xEB, 0xEB, 0xEB);
        public static readonly Color Rule = Color.FromArgb(0xCF, 0xCF, 0xCF);
        public static readonly Color RuleStrong = Color.FromArgb(0x9A, 0x9A, 0x9A);
        public static readonly Color Edge = Color.FromArgb(0x80, 0x80, 0x80);   // the grey between black and white
        public static readonly Color Muted = Color.FromArgb(0x5C, 0x5C, 0x5C);
        public static readonly Color Ink = Color.FromArgb(0x00, 0x00, 0x00);
        public static readonly Color InkHover = Color.FromArgb(0x33, 0x33, 0x33);
        public static readonly Color InkDown = Color.FromArgb(0x1A, 0x1A, 0x1A);
    }

    static class Shared
    {
        public const string AppName = "EveryInk";
        public const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\EveryInk";
        public const string UninstallerName = "Uninstall EveryInk.exe";
        // The start-up window (launcher\Splash.cs), installed as EveryInk.exe: what the shortcuts open, so
        // Windows shows EveryInk's own icon and "Open file location" opens EveryInk's folder.
        public const string AppExeName = "EveryInk.exe";
        // Every EveryInk folder has this file (it starts EveryInk from the source folder): how a folder is recognised.
        public const string LauncherName = "EveryInk.vbs";

        public static string DesktopShortcut
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk"); }
        }

        public static string StartMenuShortcut
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk"); }
        }

        // Settings, window storage and logs (everyink/__init__.py: _data_dir)
        public static string DataDir
        {
            get
            {
                string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
                if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                return Path.Combine(local, AppName);
            }
        }

        public static string IconPath(string dir)
        {
            return Path.Combine(dir, @"src\everyink\ui\icon.ico");
        }

        public static string Clean(string dir)
        {
            return Path.GetFullPath(dir).TrimEnd('\\');
        }

        public static bool SamePath(string a, string b)
        {
            if (a == null || b == null) return false;
            try { return string.Equals(Clean(a), Clean(b), StringComparison.OrdinalIgnoreCase); }
            catch { return false; }
        }

        public static string ReadReg(string key, string name)
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(key))
                {
                    if (k == null) return null;
                    object v = k.GetValue(name);
                    return v == null ? null : v.ToString();
                }
            }
            catch { return null; }
        }

        public static Font MakeFont(string[] names, float size)
        {
            foreach (string n in names)
            {
                try
                {
                    Font f = new Font(n, size, FontStyle.Regular, GraphicsUnit.Point);
                    if (string.Equals(f.Name, n, StringComparison.OrdinalIgnoreCase)) return f;
                    f.Dispose();
                }
                catch { }
            }
            return new Font("Segoe UI", size);
        }

        // ---- shortcuts (through Windows' own WScript.Shell, same as "Create desktop shortcut.vbs" does) ----
        public static void CreateShortcut(string lnk, string installDir)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(lnk));
            // Always recreate: drop any existing shortcut so a stale target or icon never survives
            if (File.Exists(lnk)) { File.SetAttributes(lnk, FileAttributes.Normal); File.Delete(lnk); }
            Type t = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(t);
            object sc = null;
            try
            {
                sc = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnk });
                SetProp(sc, "TargetPath", Path.Combine(installDir, AppExeName));
                SetProp(sc, "Arguments", "");
                SetProp(sc, "WorkingDirectory", installDir);
                string ico = IconPath(installDir);
                if (File.Exists(ico)) SetProp(sc, "IconLocation", ico + ",0");
                SetProp(sc, "Description", AppName);
                sc.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, sc, null);
            }
            finally
            {
                if (sc != null) Marshal.FinalReleaseComObject(sc);
                Marshal.FinalReleaseComObject(shell);
            }
        }

        // What a shortcut opens: its target and arguments together (older versions pointed at
        // wscript.exe with the .vbs as the argument; now the target is EveryInk.exe itself).
        public static string ShortcutArguments(string lnk)
        {
            if (!File.Exists(lnk)) return null;
            object shell = null, sc = null;
            try
            {
                Type t = Type.GetTypeFromProgID("WScript.Shell");
                shell = Activator.CreateInstance(t);
                sc = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnk });
                object target = sc.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, sc, null);
                object v = sc.GetType().InvokeMember("Arguments", BindingFlags.GetProperty, null, sc, null);
                return (target == null ? "" : target.ToString()) + " " + (v == null ? "" : v.ToString());
            }
            catch { return null; }
            finally
            {
                if (sc != null) Marshal.FinalReleaseComObject(sc);
                if (shell != null) Marshal.FinalReleaseComObject(shell);
            }
        }

        static void SetProp(object o, string name, object val)
        {
            o.GetType().InvokeMember(name, BindingFlags.SetProperty, null, o, new object[] { val });
        }

        // ---- is EveryInk (from this folder) running? ----
        public static int RunningCount(string installDir)
        {
            int count = 0;
            string root = Clean(installDir) + "\\";
            foreach (string name in new[] { "pythonw", "python", "uv", "EveryInkLauncher", "EveryInk" })
            {
                Process[] procs;
                try { procs = Process.GetProcessesByName(name); }
                catch { continue; }
                foreach (Process p in procs)
                {
                    try
                    {
                        string f = p.MainModule.FileName;
                        if (f.StartsWith(root, StringComparison.OrdinalIgnoreCase)) count++;
                    }
                    catch { }
                    p.Dispose();
                }
            }
            return count;
        }

        public static bool WaitUntilClosed(string installDir, IWin32Window owner)
        {
            while (RunningCount(installDir) > 0)
            {
                DialogResult r = MessageBox.Show(owner,
                    "EveryInk is open right now.\n\nFinish what you are doing, close EveryInk, then click Retry.",
                    AppName, MessageBoxButtons.RetryCancel, MessageBoxIcon.Information);
                if (r != DialogResult.Retry) return false;
            }
            return true;
        }

        public static long FolderSize(string dir)
        {
            long total = 0;
            try
            {
                foreach (string f in Directory.GetFiles(dir))
                {
                    try { total += new FileInfo(f).Length; } catch { }
                }
                foreach (string d in Directory.GetDirectories(dir))
                {
                    try
                    {
                        if ((File.GetAttributes(d) & FileAttributes.ReparsePoint) != 0) continue;
                    }
                    catch { continue; }
                    total += FolderSize(d);
                }
            }
            catch { }
            return total;
        }

        // ---- Windows helpers ----
        [DllImport("shell32.dll")]
        static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

        public static void RefreshShell()
        {
            try { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); } catch { }
        }
    }

    // ========================================================================
    // Shared black-and-white window look for Setup and the Uninstaller
    // ========================================================================
    class ThemedForm : Form
    {
        protected Font BodyFont, SmallFont, BoldFont, TitleFont, ButtonFont;

        protected void InitWindow(string title, int w, int h)
        {
            BodyFont = Shared.MakeFont(new[] { "Segoe UI" }, 9.75F);
            SmallFont = Shared.MakeFont(new[] { "Segoe UI" }, 9F);
            BoldFont = Shared.MakeFont(new[] { "Segoe UI Semibold", "Segoe UI" }, 9F);
            ButtonFont = Shared.MakeFont(new[] { "Segoe UI Semibold", "Segoe UI" }, 10F);
            // The wordmark face from the app (Bahnschrift, narrow and bold)
            TitleFont = Shared.MakeFont(new[] { "Bahnschrift SemiBold Condensed", "Bahnschrift SemiBold", "Bahnschrift", "Segoe UI Semibold" }, 20F);

            AutoScaleDimensions = new SizeF(96F, 96F);
            AutoScaleMode = AutoScaleMode.Dpi;
            ClientSize = new Size(w, h);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Paper;
            ForeColor = Theme.Ink;
            Font = BodyFont;
            Text = title;
            try { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        }

        protected Label BuildHeader(string title, string sub, int w)
        {
            Panel header = new Panel();
            header.BackColor = Theme.Paper;
            header.Location = new Point(0, 0);
            header.Size = new Size(w, 96);
            Controls.Add(header);

            PictureBox pic = new PictureBox();
            pic.Location = new Point(24, 20);
            pic.Size = new Size(56, 56);
            pic.SizeMode = PictureBoxSizeMode.Zoom;
            pic.BackColor = Theme.Paper;
            try
            {
                Stream ps = Assembly.GetExecutingAssembly().GetManifestResourceStream("EveryInk.icon.png");
                if (ps != null) pic.Image = Image.FromStream(ps);
            }
            catch { }
            header.Controls.Add(pic);

            // A long subtitle goes onto a second line instead of ending in "..."
            bool twoLines = TextRenderer.MeasureText(sub, BodyFont).Width > w - 120;
            MakeLabel(header, title, TitleFont, Theme.Ink, 94, twoLines ? 8 : 16, w - 120, 38);
            Label subLabel = MakeLabel(header, sub, BodyFont, Theme.Muted, 96, twoLines ? 46 : 56, w - 120, twoLines ? 44 : 22);
            subLabel.AutoEllipsis = false;

            // Hairline under the header, like the app's top bar
            Panel line = new Panel();
            line.BackColor = Theme.Rule;
            line.Location = new Point(0, 95);
            line.Size = new Size(w, 1);
            header.Controls.Add(line);
            return subLabel;
        }

        // ---------------------------------------------------------------- UI helpers
        protected Label MakeLabel(Control parent, string text, Font f, Color c, int x, int y, int w, int h)
        {
            Label l = new Label();
            l.Text = text;
            l.Font = f;
            l.ForeColor = c;
            l.BackColor = Color.Transparent;
            l.Location = new Point(x, y);
            l.Size = new Size(w, h);
            l.UseMnemonic = false;
            l.AutoEllipsis = true;
            parent.Controls.Add(l);
            return l;
        }

        // Ink button (the thing you are about to do) or outlined button (everything else)
        protected Button MakeButton(string text, bool primary, int x, int y, int w, int h)
        {
            Button b = new Button();
            b.Text = text;
            b.FlatStyle = FlatStyle.Flat;
            b.UseVisualStyleBackColor = false;
            b.Location = new Point(x, y);
            b.Size = new Size(w, h);
            b.Font = ButtonFont;
            b.Cursor = Cursors.Hand;
            b.FlatAppearance.BorderSize = 1;
            b.FlatAppearance.BorderColor = Theme.Ink;
            if (primary)
            {
                b.BackColor = Theme.Ink;
                b.ForeColor = Theme.Paper;
                b.FlatAppearance.MouseOverBackColor = Theme.InkHover;
                b.FlatAppearance.MouseDownBackColor = Theme.InkDown;
            }
            else
            {
                b.BackColor = Theme.Paper;
                b.ForeColor = Theme.Ink;
                b.FlatAppearance.MouseOverBackColor = Theme.Wash;
                b.FlatAppearance.MouseDownBackColor = Theme.Rule;
            }
            Controls.Add(b);
            return b;
        }

        protected CheckBox MakeCheck(string text, int x, int y)
        {
            CheckBox c = new CheckBox();
            c.Text = text;
            c.Checked = true;
            c.FlatStyle = FlatStyle.Flat;
            c.FlatAppearance.BorderColor = Theme.Ink;
            c.FlatAppearance.CheckedBackColor = Theme.Paper;
            c.FlatAppearance.MouseOverBackColor = Theme.Well;
            c.ForeColor = Theme.Ink;
            c.BackColor = Theme.Paper;
            c.Location = new Point(x, y);
            c.Size = new Size(500, 24);
            c.UseMnemonic = false;
            c.Cursor = Cursors.Hand;
            Controls.Add(c);
            return c;
        }

        // A box with a mid-grey edge (folder path)
        protected Panel MakeWell(int x, int y, int w, int h)
        {
            Panel edge = new Panel();
            edge.BackColor = Theme.Edge;
            edge.Location = new Point(x, y);
            edge.Size = new Size(w, h);
            Controls.Add(edge);
            Panel inner = new Panel();
            inner.BackColor = Theme.Paper;
            inner.Location = new Point(1, 1);
            inner.Size = new Size(w - 2, h - 2);
            edge.Controls.Add(inner);
            return inner;
        }

        // Thin progress bar: grey track with a mid-grey edge, ink fill
        protected Panel MakeTrack(int x, int y, int w, out Panel fill)
        {
            Panel track = new Panel();
            track.BackColor = Theme.Wash;
            track.Location = new Point(x, y);
            track.Size = new Size(w, 8);
            Controls.Add(track);
            fill = new Panel();
            fill.BackColor = Theme.Ink;
            fill.Location = new Point(0, 0);
            fill.Size = new Size(0, 8);
            track.Controls.Add(fill);
            return track;
        }

        protected void Ui(Action a)
        {
            try
            {
                if (IsHandleCreated && !IsDisposed) BeginInvoke(a);
            }
            catch (InvalidOperationException) { }
        }
    }

    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
#if UNINSTALLER
            Application.Run(new UninstallForm());
#else
            Application.Run(new SetupForm());
#endif
        }
    }

#if UNINSTALLER
    // ========================================================================
    // Uninstall EveryInk.exe  (Settings > Apps, or double-click it)
    // Same look as Setup: header, progress bar, buttons. No console window.
    // ========================================================================
    class UninstallForm : ThemedForm
    {
        readonly string self, dir, key;
        readonly bool looksRight;
        readonly Panel track, fill;
        readonly Label status;
        readonly Button uninstBtn, cancelBtn;
        bool busy, done;
        int shownPct;

        public UninstallForm()
        {
            self = Path.GetFullPath(Application.ExecutablePath);
            dir = Path.GetDirectoryName(self);
            key = Shared.Clean(dir);
            looksRight = File.Exists(Path.Combine(dir, Shared.LauncherName)) ||
                         Directory.Exists(Path.Combine(dir, @"src\everyink"));

            SuspendLayout();
            InitWindow("Uninstall EveryInk", 560, 360);
            BuildHeader("Uninstall EveryInk", "Removes EveryInk from this PC", 560);

            // ---- where it's installed ----
            MakeLabel(this, "Installed in", BoldFont, Theme.Muted, 24, 114, 300, 20);

            Panel pathWrap = MakeWell(24, 136, 512, 32);
            Label pathLbl = MakeLabel(pathWrap, dir, BodyFont, Theme.Ink, 9, 5, 490, 20);
            pathLbl.AutoEllipsis = true;

            MakeLabel(this,
                "This removes the app, its shortcuts and its settings." +
                " Pictures and files you saved with EveryInk are not touched.",
                SmallFont, Theme.Muted, 24, 180, 512, 52);

            // ---- progress ----
            track = MakeTrack(24, 246, 512, out fill);

            status = MakeLabel(this, "Ready to uninstall.", SmallFont, Theme.Muted, 24, 260, 512, 36);

            // ---- buttons ----
            cancelBtn = MakeButton("Cancel", false, 318, 306, 100, 36);
            cancelBtn.Click += delegate { Close(); };
            uninstBtn = MakeButton("Uninstall", true, 426, 306, 110, 36);
            uninstBtn.Click += OnUninstall;
            CancelButton = cancelBtn;

            if (!looksRight)
            {
                // Safety: never wipe a folder that isn't an EveryInk install
                status.ForeColor = Theme.Ink;
                status.Font = BoldFont;
                status.Text = "This folder doesn't look like an EveryInk install, so nothing will be removed.";
                uninstBtn.Enabled = false;
            }

            ResumeLayout(false);
            PerformLayout();
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            cancelBtn.Focus();  // the safe choice has focus
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (busy)
            {
                e.Cancel = true;
                return;
            }
            base.OnFormClosing(e);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            base.OnFormClosed(e);
            if (done) RemoveLeftovers();
        }

        void SetProgress(int pct)
        {
            pct = Math.Max(0, Math.Min(100, pct));
            if (pct < shownPct) return;
            shownPct = pct;
            fill.Width = track.ClientSize.Width * pct / 100;
        }

        void Step(int pct, string text)
        {
            Ui(delegate
            {
                SetProgress(pct);
                status.ForeColor = Theme.Muted;
                status.Font = SmallFont;
                status.Text = text;
            });
        }

        // ---------------------------------------------------------------- uninstall
        void OnUninstall(object sender, EventArgs e)
        {
            if (done)
            {
                Close();
                return;
            }

            if (Shared.RunningCount(dir) > 0)
            {
                status.ForeColor = Theme.Ink;
                status.Font = BoldFont;
                status.Text = "EveryInk is open right now. Close it, then click Uninstall again.";
                return;
            }

            busy = true;
            uninstBtn.Enabled = false;
            cancelBtn.Enabled = false;
            UseWaitCursor = true;
            Thread t = new Thread(Work);
            t.IsBackground = true;
            t.Start();
        }

        void Work()
        {
            try
            {
                // 1. Shortcuts that open THIS copy
                Step(5, "Removing shortcuts...");
                foreach (string lnk in new[] { Shared.DesktopShortcut, Shared.StartMenuShortcut })
                {
                    string a = Shared.ShortcutArguments(lnk);
                    if (a != null && a.IndexOf(key, StringComparison.OrdinalIgnoreCase) >= 0) TryDeleteFile(lnk);
                }

                // 2. Apps & features entry
                Step(12, "Removing it from Installed apps...");
                string loc = Shared.ReadReg(Shared.RegKey, "InstallLocation");
                if (loc == null || Shared.SamePath(loc, dir))
                {
                    try { Registry.CurrentUser.DeleteSubKeyTree(Shared.RegKey, false); } catch { }
                }
                Shared.RefreshShell();

                // 3. Settings, window storage and logs in %LOCALAPPDATA%\EveryInk
                Step(18, "Removing EveryInk's settings...");
                RemoveDataDir();

                // 4. The app files (everything but this running exe), with progress
                Step(22, "Finding EveryInk's files...");
                List<string> files = new List<string>();
                List<string> dirs = new List<string>();
                Collect(dir, files, dirs);

                int n = files.Count, i = 0;
                foreach (string f in files)
                {
                    i++;
                    if (!string.Equals(f, self, StringComparison.OrdinalIgnoreCase)) TryDeleteFile(f);
                    if (i % 25 == 0 || i == n)
                        Step(22 + 74 * i / Math.Max(1, n), "Deleting files... (" + i.ToString("N0") + " of " + n.ToString("N0") + ")");
                }

                // deepest folders first
                dirs.Sort(delegate (string a, string b) { return b.Length.CompareTo(a.Length); });
                foreach (string d in dirs)
                {
                    try
                    {
                        if ((File.GetAttributes(d) & FileAttributes.ReparsePoint) != 0) Directory.Delete(d);  // just the link
                        else Directory.Delete(d, true);
                    }
                    catch { }
                }

                Ui(Finished);
            }
            catch (Exception ex)
            {
                string msg = ex.Message;
                Ui(delegate { Failed(msg); });
            }
        }

        void RemoveDataDir()
        {
            try
            {
                string data = Shared.DataDir;
                if (!Directory.Exists(data)) return;
                // Only the app's own data folder: never the install folder itself, never a source copy
                if (Shared.SamePath(data, dir)) return;
                if (key.StartsWith(Shared.Clean(data) + "\\", StringComparison.OrdinalIgnoreCase)) return;
                if (File.Exists(Path.Combine(data, Shared.LauncherName))) return;
                if (!string.Equals(Path.GetFileName(Shared.Clean(data)), Shared.AppName, StringComparison.OrdinalIgnoreCase)) return;
                Directory.Delete(data, true);
            }
            catch { }
        }

        static void Collect(string root, List<string> files, List<string> dirs)
        {
            foreach (string f in SafeList(Directory.GetFiles, root)) files.Add(f);
            foreach (string d in SafeList(Directory.GetDirectories, root))
            {
                dirs.Add(d);
                try
                {
                    if ((File.GetAttributes(d) & FileAttributes.ReparsePoint) != 0) continue;  // never follow links
                }
                catch { continue; }
                Collect(d, files, dirs);
            }
        }

        void Finished()
        {
            busy = false;
            done = true;
            UseWaitCursor = false;
            SetProgress(100);
            status.ForeColor = Theme.Ink;
            status.Font = BoldFont;
            status.Text = "EveryInk was removed from this PC.";
            uninstBtn.Text = "Close";
            uninstBtn.Enabled = true;
            cancelBtn.Visible = false;
            AcceptButton = uninstBtn;
            uninstBtn.Focus();
        }

        void Failed(string message)
        {
            busy = false;
            UseWaitCursor = false;
            shownPct = 0;
            fill.Width = 0;
            uninstBtn.Enabled = true;
            cancelBtn.Enabled = true;
            status.ForeColor = Theme.Ink;
            status.Font = BoldFont;
            status.Text = "Uninstall failed: " + message;
        }

        // 5. Remove this exe and the install folder once we have exited, so nothing is left behind.
        //    Retries every second for up to 30 s (this process may take a moment to let go of its own
        //    file) and stops as soon as the folder is gone. Runs completely hidden: no console window.
        void RemoveLeftovers()
        {
            try
            {
                Environment.CurrentDirectory = Path.GetTempPath();  // never hold the folder open ourselves
                string q = "\"" + key + "\"";
                ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                    "/d /c for /l %i in (1,1,30) do @(ping 127.0.0.1 -n 2 >nul & rmdir /s /q " + q + " 2>nul & if not exist " + q + " exit)");
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                psi.WorkingDirectory = Path.GetTempPath();
                Process.Start(psi);
            }
            catch { }
        }

        static string[] SafeList(Func<string, string[]> lister, string d)
        {
            try { return lister(d); } catch { return new string[0]; }
        }

        static void TryDeleteFile(string f)
        {
            try
            {
                File.SetAttributes(f, FileAttributes.Normal);
                File.Delete(f);
            }
            catch { }
        }
    }
#else
    // ========================================================================
    // EveryInk Setup.exe  - one click: Install
    // ========================================================================
    class SetupForm : ThemedForm
    {
        readonly TextBox pathBox;
        readonly Button browseBtn, installBtn, cancelBtn;
        readonly CheckBox desktopChk, startChk;
        string installedDir;
        readonly Panel track, fill;
        readonly Label status;
        bool busy, done;
        int shownPct;

        public SetupForm()
        {
            string oldDir = Shared.ReadReg(Shared.RegKey, "InstallLocation");
            bool isReinstall = oldDir != null && File.Exists(Path.Combine(oldDir, Shared.LauncherName));
            string defaultDir = isReinstall ? oldDir : Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Shared.AppName);

            SuspendLayout();
            InitWindow(isReinstall ? "Reinstall EveryInk" : "EveryInk Setup", 560, 394);
            BuildHeader(Shared.AppName, isReinstall
                ? "Reinstall your installed copy  ·  pictures, files, video, audio and around 300 small tools"
                : "Offline tools for pictures, files, video and audio", 560);

            // ---- install folder ----
            MakeLabel(this, "Install folder", BoldFont, Theme.Muted, 24, 114, 300, 20);

            Panel pathWrap = MakeWell(24, 136, 420, 32);
            pathBox = new TextBox();
            pathBox.BorderStyle = BorderStyle.None;
            pathBox.BackColor = Theme.Paper;
            pathBox.ForeColor = Theme.Ink;
            pathBox.Font = Shared.MakeFont(new[] { "Segoe UI" }, 10F);
            pathBox.Location = new Point(9, 6);
            pathBox.Size = new Size(398, 20);
            pathBox.Text = defaultDir;
            pathWrap.Controls.Add(pathBox);

            browseBtn = MakeButton("Browse...", false, 452, 136, 84, 32);
            browseBtn.Click += OnBrowse;

            // ---- options ----
            desktopChk = MakeCheck("Put an EveryInk shortcut on the Desktop", 24, 182);
            startChk = MakeCheck("Add EveryInk to the Start menu", 24, 208);

            MakeLabel(this, isReinstall
                    ? "Reinstalling keeps your settings and saved-files list."
                    : "Installs just for you (no admin needed). The first install downloads Python and the app's packages, so it needs the internet once.",
                SmallFont, Theme.Muted, 24, 240, 512, 36);

            // ---- progress ----
            track = MakeTrack(24, 286, 512, out fill);

            status = MakeLabel(this, "Ready to " + (isReinstall ? "reinstall." : "install."),
                SmallFont, Theme.Muted, 24, 300, 512, 36);

            // ---- buttons ----
            cancelBtn = MakeButton("Cancel", false, 318, 342, 100, 36);
            cancelBtn.Click += delegate { Close(); };
            installBtn = MakeButton(isReinstall ? "Reinstall" : "Install", true, 426, 342, 110, 36);
            installBtn.Click += OnInstall;
            AcceptButton = installBtn;
            CancelButton = cancelBtn;

            ResumeLayout(false);
            PerformLayout();
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            installBtn.Focus();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (busy)
            {
                e.Cancel = true;
                return;
            }
            base.OnFormClosing(e);
        }

        void SetProgress(int pct)
        {
            pct = Math.Max(0, Math.Min(100, pct));
            if (pct < shownPct) return;  // never go backwards
            shownPct = pct;
            fill.Width = track.ClientSize.Width * pct / 100;
        }

        void Step(int pct, string text)
        {
            Ui(delegate
            {
                SetProgress(pct);
                status.ForeColor = Theme.Muted;
                status.Font = SmallFont;
                status.Text = text;
            });
        }

        void SetInputsEnabled(bool on)
        {
            pathBox.Enabled = on;
            browseBtn.Enabled = on;
            desktopChk.Enabled = on;
            startChk.Enabled = on;
            installBtn.Enabled = on;
            cancelBtn.Enabled = on;
        }

        // ---------------------------------------------------------------- folder choice
        static string ChooseInstallDir(string picked)
        {
            string trimmed = picked.TrimEnd('\\');
            if (File.Exists(Path.Combine(picked, Shared.LauncherName))) return trimmed;
            if (string.Equals(Path.GetFileName(trimmed), Shared.AppName, StringComparison.OrdinalIgnoreCase)) return trimmed;
            return Path.Combine(picked, Shared.AppName);
        }

        void OnBrowse(object sender, EventArgs e)
        {
            using (FolderBrowserDialog d = new FolderBrowserDialog())
            {
                d.Description = "Choose where to install EveryInk";
                d.ShowNewFolderButton = true;
                try
                {
                    string cur = pathBox.Text.Trim();
                    string start = Directory.Exists(cur) ? cur : Path.GetDirectoryName(cur);
                    if (!string.IsNullOrEmpty(start) && Directory.Exists(start)) d.SelectedPath = start;
                }
                catch { }
                if (d.ShowDialog(this) == DialogResult.OK) pathBox.Text = ChooseInstallDir(d.SelectedPath);
            }
        }

        // ---------------------------------------------------------------- install
        void OnInstall(object sender, EventArgs e)
        {
            if (done)
            {
                LaunchApp();
                Close();
                return;
            }

            string dir;
            try
            {
                dir = Shared.Clean(pathBox.Text.Trim().Trim('"'));
                string root = Path.GetPathRoot(dir);
                if (string.IsNullOrEmpty(root) || Shared.SamePath(root, dir)) throw new ArgumentException();
            }
            catch
            {
                MessageBox.Show(this, "Please choose a folder to install EveryInk into (not a whole drive).",
                    Shared.AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            // Never install over the EveryInk source folder (the one with package.bat)
            if (File.Exists(Path.Combine(dir, "package.bat")) || File.Exists(Path.Combine(dir, @"installer\Setup.cs")))
            {
                MessageBox.Show(this, "That's your EveryInk source folder (it has package.bat).\n\nPlease pick a different folder to install into.",
                    Shared.AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            // Never install into the settings folder (%LOCALAPPDATA%\EveryInk): uninstalling clears that one
            if (Shared.SamePath(dir, Shared.DataDir))
            {
                MessageBox.Show(this, "That folder is where EveryInk keeps its settings.\n\nPlease pick a different folder to install into.",
                    Shared.AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            // A folder that already has other things in it gets its own "EveryInk" subfolder
            try
            {
                if (Directory.Exists(dir) && !File.Exists(Path.Combine(dir, Shared.LauncherName)) &&
                    !string.Equals(Path.GetFileName(dir), Shared.AppName, StringComparison.OrdinalIgnoreCase) &&
                    Directory.GetFileSystemEntries(dir).Length > 0)
                {
                    dir = Path.Combine(dir, Shared.AppName);
                    pathBox.Text = dir;
                }
            }
            catch { }

            if (!Shared.WaitUntilClosed(dir, this)) return;

            bool desk = desktopChk.Checked, start = startChk.Checked;
            busy = true;
            shownPct = 0;
            SetProgress(0);
            SetInputsEnabled(false);
            Thread t = new Thread(delegate () { Work(dir, desk, start); });
            t.IsBackground = true;
            t.Start();
        }

        void Work(string dir, bool desk, bool start)
        {
            StringBuilder log = new StringBuilder();
            log.AppendLine("EveryInk Setup (built " + BuildInfo.Built + ")");
            log.AppendLine("Started " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " -> " + dir);
            string warning = null;
            try
            {
                Step(1, "Copying EveryInk's files...");
                Directory.CreateDirectory(dir);

                // Reinstalling: replace the app's code but keep .venv (the packages, so it's quick)
                if (File.Exists(Path.Combine(dir, Shared.LauncherName)))
                {
                    foreach (string sub in new[] { "src", "tools" })
                    {
                        string p = Path.Combine(dir, sub);
                        if (Directory.Exists(p)) Directory.Delete(p, true);
                    }
                }

                ExtractPayload(dir, log);

                Step(40, "Downloading Python and the app's packages (only slow the first time)...");
                int code;
                try { code = RunUv(dir, log); }
                catch (Exception ex)
                {
                    log.AppendLine("uv failed to start: " + ex.Message);
                    code = -1;
                }
                if (code != 0)
                {
                    warning = "Installed, but the app's packages couldn't be downloaded (no internet?). " +
                              "They'll finish downloading the first time you open EveryInk.";
                }

                Step(94, "Adding shortcuts...");
                if (desk) Shared.CreateShortcut(Shared.DesktopShortcut, dir);
                if (start) Shared.CreateShortcut(Shared.StartMenuShortcut, dir);
                RegisterUninstall(dir);
                Shared.RefreshShell();

                log.AppendLine("Finished " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + (warning == null ? " OK" : " with warning"));
                SaveLog(log);
                string w = warning;
                Ui(delegate { Finished(dir, w); });
            }
            catch (Exception ex)
            {
                log.AppendLine("FAILED: " + ex);
                SaveLog(log);
                string msg = ex.Message;
                Ui(delegate { Failed(msg); });
            }
        }

        static void SaveLog(StringBuilder log)
        {
            try
            {
                Directory.CreateDirectory(Shared.DataDir);
                File.WriteAllText(Path.Combine(Shared.DataDir, "install.log"), log.ToString());
            }
            catch { }
        }

        void ExtractPayload(string dir, StringBuilder log)
        {
            string root = Shared.Clean(dir) + "\\";
            Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("EveryInk.payload.zip");
            if (s == null) throw new InvalidDataException("This installer has no app files inside. Run package.bat again.");
            using (s)
            using (ZipArchive zip = new ZipArchive(s, ZipArchiveMode.Read))
            {
                int n = zip.Entries.Count, i = 0;
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    i++;
                    if (string.IsNullOrEmpty(entry.Name)) continue;  // folder entry
                    string dest = Path.GetFullPath(Path.Combine(dir, entry.FullName.Replace('/', '\\')));
                    if (!dest.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    if (File.Exists(dest)) File.SetAttributes(dest, FileAttributes.Normal);
                    entry.ExtractToFile(dest, true);
                    if (i % 4 == 0 || i == n) Step(1 + 38 * i / n, "Copying EveryInk's files... (" + i + " of " + n + ")");
                }
                log.AppendLine("Copied " + n + " files.");
            }
        }

        int RunUv(string dir, StringBuilder log)
        {
            string uv = Path.Combine(dir, @"tools\uv.exe");
            ProcessStartInfo psi = new ProcessStartInfo(uv, "sync --no-progress --color never");
            psi.WorkingDirectory = dir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;
            psi.EnvironmentVariables.Remove("VIRTUAL_ENV");
            psi.EnvironmentVariables.Remove("PYTHONPATH");
            psi.EnvironmentVariables.Remove("PYTHONHOME");

            object gate = new object();
            int lines = 0;
            DataReceivedEventHandler onLine = delegate (object sender, DataReceivedEventArgs e)
            {
                if (e.Data == null) return;
                string line = e.Data.Trim();
                if (line.Length == 0) return;
                int now;
                lock (gate)
                {
                    log.AppendLine("  uv: " + line);
                    lines++;
                    now = lines;
                }
                int pct = 40 + (int)(52.0 * (1.0 - 1.0 / (1.0 + now / 5.0)));
                Step(pct, "Setting up: " + line);
            };

            log.AppendLine("Running: \"" + uv + "\" sync");
            using (Process p = new Process())
            {
                p.StartInfo = psi;
                p.OutputDataReceived += onLine;
                p.ErrorDataReceived += onLine;
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                p.WaitForExit();
                log.AppendLine("uv exit code " + p.ExitCode);
                return p.ExitCode;
            }
        }

        static void RegisterUninstall(string dir)
        {
            string uninst = Path.Combine(dir, Shared.UninstallerName);
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(Shared.RegKey))
            {
                k.SetValue("DisplayName", Shared.AppName);
                k.DeleteValue("DisplayVersion", false);  // no version number shown in Installed apps
                k.SetValue("Publisher", BuildInfo.Publisher);
                k.SetValue("DisplayIcon", Shared.IconPath(dir));
                k.SetValue("InstallLocation", dir);
                k.SetValue("UninstallString", "\"" + uninst + "\"");
                k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                long kb = Shared.FolderSize(dir) / 1024;
                k.SetValue("EstimatedSize", (int)Math.Min(kb, int.MaxValue), RegistryValueKind.DWord);
            }
        }

        void Finished(string dir, string warning)
        {
            busy = false;
            done = true;
            installedDir = dir;
            SetProgress(100);
            // Ask instead of opening the app on its own: primary = launch, secondary = just close.
            installBtn.Text = "Launch";
            installBtn.Enabled = true;
            cancelBtn.Text = "Not now";
            cancelBtn.Enabled = true;
            cancelBtn.Visible = true;
            installBtn.Focus();

            if (warning == null)
                status.Text = "EveryInk is installed." + " Do you want to launch it now?";
            else
                status.Text = warning;
        }

        void LaunchApp()
        {
            if (installedDir == null) return;
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(installedDir, Shared.AppExeName));
                psi.WorkingDirectory = installedDir;
                psi.UseShellExecute = false;
                // Lets EveryInk skip the "WebView2 is missing" prompt during setup; it shows on the user's own launch.
                psi.EnvironmentVariables["EVERYINK_FROM_SETUP"] = "1";
                Process.Start(psi);
            }
            catch { }
        }

        void Failed(string message)
        {
            busy = false;
            shownPct = 0;
            fill.Width = 0;
            SetInputsEnabled(true);
            status.ForeColor = Theme.Ink;
            status.Font = BoldFont;
            status.Text = "Install failed: " + message;
        }
    }
#endif
}
