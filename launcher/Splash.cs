// EveryInk start-up window (like PowerPoint's "Starting Microsoft PowerPoint..." window).
//
// "EveryInk.vbs" builds this file into launcher\EveryInkLauncher.exe by itself (with the C# compiler
// that comes with Windows, .NET Framework 4) and rebuilds it whenever this file changes. The installer
// ships it already built, also as EveryInk.exe in the app folder, which its shortcuts open. That compiler only knows C# 5: no $"..." strings, no ?. , no => members.
//
// What it does:
//   * Shows right away, then checks the app's Python environment.
//   * Normal start: starts pythonw -m everyink and closes as soon as the window has loaded
//     (EveryInk writes the file named in EVERYINK_SPLASH when it is on screen).
//   * First start / repair: runs run.bat hidden (EVERYINK_SETUP_ONLY=1) and shows its progress
//     here instead of in a console window. The full output goes to
//     %LOCALAPPDATA%\EveryInk\launcher\startup.log.
//   * If something fails it says so, with "View details", "Try again" and "Open setup window".
//
// Look: EveryInk's one theme, black ink on white paper, with a mid-grey edge.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("EveryInk")]
[assembly: AssemblyDescription("Starts EveryInk")]
[assembly: AssemblyProduct("EveryInk")]

namespace EveryInkLauncher
{
    static class Program
    {
        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();

        [DllImport("shell32.dll")]
        static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string appId);

        [STAThread]
        static void Main(string[] args)
        {
            try { SetProcessDPIAware(); } catch { }
            // Same id as the app itself, so the start window and EveryInk share one taskbar button
            try { SetCurrentProcessExplicitAppUserModelID("EveryInk.DesktopApp.1"); } catch { }

            // Installed copies start this as EveryInk.exe in the app folder (what the shortcuts point at,
            // so Windows shows EveryInk's icon and "Open file location" opens the app folder);
            // EveryInk.vbs starts the copy in launcher\.
            string exeDir = Path.GetDirectoryName(Application.ExecutablePath);
            string appDir = File.Exists(Path.Combine(exeDir, "run.bat")) ? exeDir : Path.GetFullPath(Path.Combine(exeDir, ".."));

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SplashForm(appDir));
        }
    }

    enum Phase { Checking, Setup, Launching, Failed }

    class SplashForm : Form
    {
        // ---- look: black ink on white paper (same colors as ui/css/app.css) ----
        static readonly Color Paper = Color.FromArgb(0xff, 0xff, 0xff);
        static readonly Color Edge = Color.FromArgb(0x80, 0x80, 0x80);      // the grey between black and white
        static readonly Color Rule = Color.FromArgb(0xcf, 0xcf, 0xcf);
        static readonly Color Wash = Color.FromArgb(0xeb, 0xeb, 0xeb);
        static readonly Color Ink = Color.FromArgb(0x00, 0x00, 0x00);
        static readonly Color Muted = Color.FromArgb(0x5c, 0x5c, 0x5c);
        static readonly Color Faint = Color.FromArgb(0x8a, 0x8a, 0x8a);

        static readonly Regex AnsiCodes = new Regex(@"\x1B\[[0-9;?]*[ -/]*[@-~]");

        // ---- paths ----
        readonly string appDir, srcDir, dataDir, logPath, signalPath, py, pyw;

        // ---- state ----
        readonly float scale = 1f;
        readonly Image logo;
        readonly Font titleFont, tagFont, statusFont, detailFont, errorFont, linkFont, linkFontHot;
        volatile Phase phase = Phase.Checking;
        volatile bool cancelled;
        string status = "Starting EveryInk...";
        string detail = "";
        string errorText = "";
        string detailsFile = "";
        string lastError;
        bool showProgress;
        float progressPos = -0.35f;
        bool dwmRounded;
        bool finished, fadingOut;
        int hot = -1; // 0 = minimize, 1 = close, 10 + n = link n
        Rectangle minRect, closeRect;
        readonly List<Rectangle> linkRects = new List<Rectangle>();
        static readonly string[] LinkNames = { "View details", "Try again", "Open setup window" };
        System.Windows.Forms.Timer anim;
        Process child;
        readonly object childLock = new object();
        StreamWriter log;
        readonly object logLock = new object();

        public SplashForm(string appDir)
        {
            this.appDir = appDir;
            srcDir = Path.Combine(appDir, "src");
            // Same per-user folder the app uses for its settings (everyink/__init__.py: _data_dir)
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            dataDir = Path.Combine(local, "EveryInk");
            string launcherData = Path.Combine(dataDir, "launcher");
            try { Directory.CreateDirectory(launcherData); } catch { }
            logPath = Path.Combine(launcherData, "startup.log");
            signalPath = Path.Combine(launcherData, "ready-" + Process.GetCurrentProcess().Id + ".txt");
            py = Path.Combine(appDir, @".venv\Scripts\python.exe");
            pyw = Path.Combine(appDir, @".venv\Scripts\pythonw.exe");

            try
            {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) scale = Math.Max(1f, g.DpiX / 96f);
            }
            catch { }

            // The wordmark uses the app's display face (Bahnschrift, narrow and bold)
            titleFont = MakeFont(new[] { "Bahnschrift SemiBold Condensed", "Bahnschrift SemiBold", "Bahnschrift", "Segoe UI Semibold" }, 22f, FontStyle.Regular);
            tagFont = MakeFont(new[] { "Segoe UI" }, 9f, FontStyle.Regular);
            statusFont = MakeFont(new[] { "Segoe UI" }, 9.5f, FontStyle.Regular);
            detailFont = MakeFont(new[] { "Segoe UI" }, 8.5f, FontStyle.Regular);
            errorFont = MakeFont(new[] { "Segoe UI Semibold", "Segoe UI" }, 9.5f, FontStyle.Regular);
            linkFont = MakeFont(new[] { "Segoe UI Semibold", "Segoe UI" }, 9.5f, FontStyle.Regular);
            linkFontHot = new Font(linkFont, FontStyle.Underline);

            Text = "Starting EveryInk"; // the app's own window is called "EveryInk"
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            ShowInTaskbar = true;
            BackColor = Paper;
            ClientSize = new Size(S(520), S(300));
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer |
                     ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            DoubleBuffered = true;
            Opacity = 0; // fades in

            try
            {
                string ico = Path.Combine(srcDir, @"everyink\ui\icon.ico");
                if (File.Exists(ico)) Icon = new Icon(ico);
            }
            catch { }
            try { logo = LoadImage(Path.Combine(srcDir, @"everyink\ui\icon.png")); } catch { logo = null; }
        }

        int S(int v) { return (int)Math.Round(v * scale); }

        // ------------------------------------------------------------------ window chrome
        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ClassStyle |= 0x20000; // CS_DROPSHADOW
                return cp;
            }
        }

        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        [DllImport("user32.dll")]
        static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        static extern IntPtr SendMessage(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        static extern bool IsWindowVisible(IntPtr hwnd);

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            dwmRounded = false;
            try
            {
                int round = 2;
                dwmRounded = DwmSetWindowAttribute(Handle, 33, ref round, 4) == 0; // DWMWA_WINDOW_CORNER_PREFERENCE (Windows 11)
                if (dwmRounded)
                {
                    int c = Edge.R | (Edge.G << 8) | (Edge.B << 16);
                    DwmSetWindowAttribute(Handle, 34, ref c, 4);                    // DWMWA_BORDER_COLOR
                }
            }
            catch { dwmRounded = false; }
            if (!dwmRounded)
            {
                // Windows 10: cut the corners ourselves
                using (GraphicsPath p = RoundRect(new Rectangle(0, 0, Width + 1, Height + 1), S(8)))
                    Region = new Region(p);
            }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            anim = new System.Windows.Forms.Timer();
            anim.Interval = 15;
            anim.Tick += OnTick;
            anim.Start();
            StartWorker(false);
        }

        void OnTick(object sender, EventArgs e)
        {
            if (fadingOut)
            {
                double o = Opacity - 0.14;
                if (o <= 0.02)
                {
                    anim.Stop();
                    Opacity = 0;
                    Close();
                    return;
                }
                Opacity = o;
                return;
            }
            if (Opacity < 1.0) Opacity = Math.Min(1.0, Opacity + 0.12);
            if (showProgress)
            {
                progressPos += 0.011f;
                if (progressPos > 1.05f) progressPos = -0.35f;
                Invalidate(new Rectangle(0, ClientSize.Height - S(5), ClientSize.Width, S(5)));
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!finished)
            {
                // The user closed the start window: stop starting, like PowerPoint does
                cancelled = true;
                KillChild();
            }
            base.OnFormClosing(e);
        }

        // ------------------------------------------------------------------ drawing
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            int W = ClientSize.Width, H = ClientSize.Height;
            g.Clear(Paper);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;

            TextFormatFlags one = TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;

            // Minimize and close, top right: outlined at rest, inked when you point at them
            minRect = new Rectangle(W - S(88), S(10), S(38), S(32));
            closeRect = new Rectangle(W - S(48), S(10), S(38), S(32));
            Color minFg = Ink, closeFg = Ink;
            if (hot == 0 || hot == 1)
            {
                Rectangle hr = hot == 0 ? minRect : closeRect;
                using (GraphicsPath p = RoundRect(hr, S(6)))
                using (SolidBrush b = new SolidBrush(hot == 1 ? Ink : Wash))
                    g.FillPath(b, p);
                if (hot == 1) closeFg = Paper;
            }
            float pw = Math.Max(1f, scale * 1.2f);
            using (Pen pen = new Pen(minFg, pw))
            {
                Point mc = Center(minRect);
                int r = S(5);
                g.DrawLine(pen, mc.X - r, mc.Y, mc.X + r, mc.Y);
            }
            using (Pen pen = new Pen(closeFg, pw))
            {
                Point cc = Center(closeRect);
                int r = S(5);
                g.DrawLine(pen, cc.X - r, cc.Y - r, cc.X + r, cc.Y + r);
                g.DrawLine(pen, cc.X - r, cc.Y + r, cc.X + r, cc.Y - r);
            }

            // The mark (it already has its grey outline, so it reads on white)
            int ls = S(96);
            Rectangle lr = new Rectangle((W - ls) / 2, S(46), ls, ls);
            if (logo != null)
            {
                g.DrawImage(logo, lr);
            }
            else
            {
                using (GraphicsPath p = RoundRect(lr, S(20)))
                using (SolidBrush b = new SolidBrush(Ink))
                    g.FillPath(b, p);
            }

            // Wordmark and a short line under it
            Rectangle tr = new Rectangle(0, lr.Bottom + S(10), W, S(40));
            TextRenderer.DrawText(g, "EveryInk", titleFont, tr, Ink,
                one | TextFormatFlags.HorizontalCenter | TextFormatFlags.Top);
            Rectangle tg = new Rectangle(0, tr.Y + S(38), W, S(18));
            TextRenderer.DrawText(g, "Pictures  ·  Files  ·  Video & audio  ·  Around 300 small tools", tagFont, tg, Muted,
                one | TextFormatFlags.HorizontalCenter | TextFormatFlags.Top);

            // Hairline above the status area
            using (Pen rule = new Pen(Rule))
                g.DrawLine(rule, S(16), H - S(70), W - S(16), H - S(70));

            // Bottom: detail line + status line (or the error and its links)
            Rectangle detailRow = new Rectangle(S(16), H - S(60), W - S(32), S(20));
            Rectangle statusRow = new Rectangle(S(16), H - S(36), W - S(32), S(22));
            linkRects.Clear();
            if (phase == Phase.Failed)
            {
                TextRenderer.DrawText(g, errorText, errorFont, detailRow, Ink,
                    one | TextFormatFlags.EndEllipsis | TextFormatFlags.VerticalCenter);
                int x = statusRow.X;
                for (int i = 0; i < LinkNames.Length; i++)
                {
                    Font f = hot == 10 + i ? linkFontHot : linkFont;
                    Size sz = TextRenderer.MeasureText(g, LinkNames[i], f, Size.Empty, one);
                    Rectangle r = new Rectangle(x, statusRow.Y, sz.Width, statusRow.Height);
                    TextRenderer.DrawText(g, LinkNames[i], f, r, Ink, one | TextFormatFlags.VerticalCenter);
                    linkRects.Add(r);
                    x += sz.Width + S(20);
                }
            }
            else
            {
                if (detail.Length > 0)
                    TextRenderer.DrawText(g, detail, detailFont, detailRow, Faint,
                        one | TextFormatFlags.EndEllipsis | TextFormatFlags.VerticalCenter);
                TextRenderer.DrawText(g, status, statusFont, statusRow, Muted,
                    one | TextFormatFlags.EndEllipsis | TextFormatFlags.VerticalCenter);
            }

            // Thin ink bar running along the bottom while setting up (it can take a few minutes)
            if (showProgress)
            {
                using (SolidBrush t = new SolidBrush(Wash))
                    g.FillRectangle(t, new Rectangle(0, H - S(4), W, S(4)));
                int bw = W * 30 / 100;
                int bx = (int)(progressPos * W);
                using (SolidBrush b = new SolidBrush(Ink))
                    g.FillRectangle(b, new Rectangle(bx, H - S(4), bw, S(4)));
            }

            if (!dwmRounded)
            {
                using (GraphicsPath p = RoundRect(new Rectangle(0, 0, W - 1, H - 1), S(8)))
                using (Pen pen = new Pen(Edge))
                    g.DrawPath(pen, p);
            }
        }

        static Point Center(Rectangle r) { return new Point(r.X + r.Width / 2, r.Y + r.Height / 2); }

        static GraphicsPath RoundRect(Rectangle r, int radius)
        {
            GraphicsPath p = new GraphicsPath();
            int d = radius * 2;
            if (d <= 0) { p.AddRectangle(r); return p; }
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        // ------------------------------------------------------------------ mouse
        int HitTest(Point pt)
        {
            if (minRect.Contains(pt)) return 0;
            if (closeRect.Contains(pt)) return 1;
            if (phase == Phase.Failed)
                for (int i = 0; i < linkRects.Count; i++)
                    if (linkRects[i].Contains(pt)) return 10 + i;
            return -1;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            int h = HitTest(e.Location);
            if (h != hot)
            {
                hot = h;
                Cursor = h >= 10 ? Cursors.Hand : Cursors.Default;
                Invalidate();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (hot != -1) { hot = -1; Cursor = Cursors.Default; Invalidate(); }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Left && HitTest(e.Location) < 0)
            {
                // Drag the window from anywhere
                ReleaseCapture();
                SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero); // WM_NCLBUTTONDOWN, HTCAPTION
            }
        }

        protected override void OnMouseClick(MouseEventArgs e)
        {
            base.OnMouseClick(e);
            if (e.Button != MouseButtons.Left) return;
            switch (HitTest(e.Location))
            {
                case 0:
                    WindowState = FormWindowState.Minimized;
                    break;
                case 1:
                    Close();
                    break;
                case 10:
                    OpenDetails();
                    break;
                case 11:
                    errorText = "";
                    hot = -1;
                    Cursor = Cursors.Default;
                    phase = Phase.Setup;
                    Invalidate();
                    StartWorker(true);
                    break;
                case 12:
                    OpenSetupWindow();
                    break;
            }
        }

        void OpenDetails()
        {
            string f = detailsFile.Length > 0 && File.Exists(detailsFile) ? detailsFile : logPath;
            if (!File.Exists(f)) return;
            try { Process.Start("notepad.exe", "\"" + f + "\""); } catch { }
        }

        void OpenSetupWindow()
        {
            // The old way: run.bat in a console window. It repairs what it can and starts the app.
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(appDir, "run.bat"));
                psi.UseShellExecute = true;
                psi.WorkingDirectory = appDir;
                Process.Start(psi);
                finished = true;
                Close();
            }
            catch (Exception ex)
            {
                errorText = "Could not open run.bat: " + ex.Message;
                Invalidate();
            }
        }

        // ------------------------------------------------------------------ the work (background thread)
        void StartWorker(bool forceSetup)
        {
            Thread t = new Thread(delegate() { Work(forceSetup); });
            t.IsBackground = true;
            t.Start();
        }

        void Work(bool forceSetup)
        {
            try
            {
                if (!forceSetup)
                {
                    phase = Phase.Checking;
                    if (IsReady()) { Launch(); return; }
                    if (cancelled) return;
                }
                RunSetup();
            }
            catch (Exception ex)
            {
                Fail("EveryInk couldn't start: " + ex.Message, "");
            }
        }

        ProcessStartInfo NewPsi(string file, string args)
        {
            ProcessStartInfo psi = new ProcessStartInfo(file, args);
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WorkingDirectory = appDir;
            psi.EnvironmentVariables["PYTHONPATH"] = srcDir; // always this folder's app code
            psi.EnvironmentVariables.Remove("EVERYINK_SPLASH");
            psi.EnvironmentVariables.Remove("EVERYINK_SETUP_ONLY");
            psi.EnvironmentVariables.Remove("VIRTUAL_ENV");
            psi.EnvironmentVariables.Remove("PYTHONHOME");
            return psi;
        }

        // The packages are there and everyink comes from this folder
        bool IsReady()
        {
            if (!File.Exists(py) || !File.Exists(pyw)) return false;
            string check = "import webview, uvicorn, starlette, pypdfium2, pillow_heif, segno, everyink, os, sys; sys.exit(0 if os.path.normcase(os.path.abspath(everyink.__file__))" +
                           ".startswith(os.path.normcase(r'" + srcDir + "')) else 1)";
            using (Process p = Process.Start(NewPsi(py, "-c \"" + check + "\"")))
            {
                Track(p);
                bool done = p.WaitForExit(60000);
                Track(null);
                if (!done) { KillTree(p); return false; }
                return p.ExitCode == 0;
            }
        }

        void Launch()
        {
            if (cancelled) return;
            phase = Phase.Launching;
            Ui(delegate
            {
                status = "Starting EveryInk...";
                detail = "";
                showProgress = false;
                if (WindowState != FormWindowState.Minimized) TopMost = true; // stay over the app window until it has loaded
                Invalidate();
            });

            TryDelete(signalPath);
            ProcessStartInfo psi = NewPsi(pyw, "-m everyink");
            psi.EnvironmentVariables["EVERYINK_SPLASH"] = signalPath;
            Process p = Process.Start(psi);
            Track(p);

            DateTime start = DateTime.UtcNow;
            DateTime? exitedAt = null, shownAt = null;
            while (!cancelled)
            {
                string state = ReadSignal();
                if (state != null)
                {
                    Done(state != "error");
                    return;
                }
                if (exitedAt == null)
                {
                    if (p.HasExited) exitedAt = DateTime.UtcNow;
                }
                else if ((DateTime.UtcNow - exitedAt.Value).TotalMilliseconds > 500)
                {
                    int code = 0;
                    try { code = p.ExitCode; } catch { }
                    if (code == 0) { Done(false); return; }
                    Log("EveryInk stopped while starting (exit code " + code + ").");
                    Fail("EveryInk stopped while starting (error " + code + ").", Path.Combine(dataDir, "error.log"));
                    return;
                }
                // Fallback for an app that doesn't send the signal: close a moment after its window shows
                if (shownAt == null)
                {
                    if (AppWindowVisible(p)) shownAt = DateTime.UtcNow;
                }
                else if ((DateTime.UtcNow - shownAt.Value).TotalSeconds > 6)
                {
                    Done(true);
                    return;
                }
                if ((DateTime.UtcNow - start).TotalSeconds > 120) { Done(true); return; }
                Thread.Sleep(80);
            }
        }

        static bool AppWindowVisible(Process p)
        {
            try
            {
                p.Refresh();
                IntPtr h = p.MainWindowHandle;
                return h != IntPtr.Zero && IsWindowVisible(h);
            }
            catch { return false; }
        }

        string ReadSignal()
        {
            try
            {
                if (!File.Exists(signalPath)) return null;
                string s = File.ReadAllText(signalPath).Trim();
                TryDelete(signalPath);
                return s.Length > 0 ? s : "ready";
            }
            catch { return null; } // still being written, try again
        }

        void RunSetup()
        {
            if (cancelled) return;
            phase = Phase.Setup;
            lastError = null;
            Ui(delegate
            {
                status = "Getting EveryInk ready...";
                detail = "";
                errorText = "";
                showProgress = true;
                TopMost = false; // this can take a while: don't sit on top of everything
                Invalidate();
            });

            string bat = Path.Combine(appDir, "run.bat");
            if (!File.Exists(bat)) { Fail("run.bat is missing from the EveryInk folder.", ""); return; }

            OpenLog();
            Log("EveryInk setup  " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  (" + appDir + ")");

            ProcessStartInfo psi = NewPsi(Path.Combine(Environment.SystemDirectory, "cmd.exe"), "/d /c \"\"" + bat + "\"\"");
            psi.EnvironmentVariables["EVERYINK_SETUP_ONLY"] = "1"; // run.bat sets up but doesn't start the app
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.RedirectStandardInput = true; // closed right away, so a "pause" in run.bat never waits
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            int code;
            using (Process p = new Process())
            {
                p.StartInfo = psi;
                p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) OnSetupLine(e.Data); };
                p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) OnSetupLine(e.Data); };
                p.Start();
                Track(p);
                try { p.StandardInput.Close(); } catch { }
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                while (!p.HasExited)
                {
                    if (cancelled) return;
                    Thread.Sleep(100);
                }
                Thread.Sleep(300); // let the last lines arrive
                code = p.ExitCode;
                Track(null);
            }
            Log("run.bat finished with exit code " + code);
            CloseLog();

            if (cancelled) return;
            if (code == 0 && File.Exists(pyw)) { Launch(); return; }
            Fail(lastError ?? ("Setting up EveryInk failed (error " + code + ")."), logPath);
        }

        void OnSetupLine(string raw)
        {
            string line = AnsiCodes.Replace(raw, "").Trim();
            Log(line);
            if (line.Length == 0 || line.StartsWith("=") || line.StartsWith("Press any key") ||
                line.IndexOf("(Desktop Application)", StringComparison.OrdinalIgnoreCase) >= 0)
                return;

            string s = null, d = null;
            if (line.StartsWith("[1/3]"))
                s = line.IndexOf("not found", StringComparison.OrdinalIgnoreCase) >= 0
                    ? "Downloading the package engine (needs internet)..."
                    : "Checking EveryInk's files...";
            else if (line.StartsWith("[!]"))
                s = line.IndexOf("moved", StringComparison.OrdinalIgnoreCase) >= 0
                    ? "The folder was moved - rebuilding EveryInk's environment..."
                    : "Repairing EveryInk's packages...";
            else if (line.StartsWith("[2/3] Setting up"))
                s = "Setting up EveryInk (first start only, needs internet)...";
            else if (line.StartsWith("[2/3]") || line.StartsWith("Environment ready"))
                s = "Almost ready...";
            else if (line.StartsWith("[3/3]"))
                s = "Starting EveryInk...";
            else if (line.StartsWith("ERROR:"))
            {
                lastError = line.Substring(6).Trim();
                return;
            }
            else
                d = line.StartsWith("+ ") ? "Installed " + line.Substring(2) : line;

            Ui(delegate
            {
                if (s != null) { status = s; detail = ""; }
                if (d != null) detail = d;
                Invalidate();
            });
        }

        void Fail(string message, string details)
        {
            if (cancelled) return;
            phase = Phase.Failed;
            Ui(delegate
            {
                errorText = message;
                detailsFile = details ?? "";
                status = "";
                detail = "";
                showProgress = false;
                TopMost = false;
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Activate();
                Invalidate();
            });
        }

        void Done(bool fade)
        {
            Ui(delegate
            {
                finished = true;
                if (fade && WindowState != FormWindowState.Minimized) fadingOut = true;
                else Close();
            });
        }

        void Ui(MethodInvoker a)
        {
            try
            {
                if (!IsDisposed && IsHandleCreated) BeginInvoke(a);
            }
            catch { }
        }

        // ------------------------------------------------------------------ child process
        void Track(Process p)
        {
            lock (childLock) child = p;
        }

        void KillChild()
        {
            Process p;
            lock (childLock) p = child;
            if (p != null) KillTree(p);
        }

        static void KillTree(Process p)
        {
            try
            {
                if (p.HasExited) return;
                ProcessStartInfo psi = new ProcessStartInfo("taskkill.exe", "/T /F /PID " + p.Id);
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                using (Process k = Process.Start(psi)) k.WaitForExit(4000);
            }
            catch { }
        }

        // ------------------------------------------------------------------ log
        void OpenLog()
        {
            lock (logLock)
            {
                try { log = new StreamWriter(logPath, false, new UTF8Encoding(false)); log.AutoFlush = true; }
                catch { log = null; }
            }
        }

        void Log(string line)
        {
            lock (logLock)
            {
                if (log == null) return;
                try { log.WriteLine(line); } catch { }
            }
        }

        void CloseLog()
        {
            lock (logLock)
            {
                if (log != null) { try { log.Dispose(); } catch { } log = null; }
            }
        }

        // ------------------------------------------------------------------ helpers
        static void TryDelete(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        static Image LoadImage(string path)
        {
            if (!File.Exists(path)) return null;
            using (FileStream fs = File.OpenRead(path))
            using (Image img = Image.FromStream(fs))
                return new Bitmap(img); // copy, so the file isn't kept locked
        }

        static Font MakeFont(string[] names, float size, FontStyle style)
        {
            foreach (string n in names)
            {
                try
                {
                    Font f = new Font(n, size, style, GraphicsUnit.Point);
                    if (string.Equals(f.Name, n, StringComparison.OrdinalIgnoreCase)) return f;
                    f.Dispose();
                }
                catch { }
            }
            return new Font(FontFamily.GenericSansSerif, size, style, GraphicsUnit.Point);
        }
    }
}
