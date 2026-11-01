using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Netfix \u2014 Network Diagnostics & Topology Hub")]
[assembly: AssemblyDescription("Powerhouse PNW Real-Time Network Diagnostics, Active LAN Scanner & Topology Hub")]
[assembly: AssemblyCompany("Powerhouse PNW")]
[assembly: AssemblyProduct("Netfix")]
[assembly: AssemblyCopyright("Copyright \u00A9 Powerhouse PNW (powerhousepnw.com)")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace PowerhousePNW.Netfix
{
    public class NetfixAppContext : ApplicationContext
    {
        private readonly NotifyIcon _trayIcon;
        private Process _serverProcess;
        private Process _proxyProcess;
        private System.Threading.Timer _healthTimer;
        private readonly object _syncLock = new object();
        private readonly string _appBaseDir;
        private readonly string _localAppDataDir;
        private readonly int _port = 3000;
        private Form _splashForm;

        public NetfixAppContext()
        {
            _appBaseDir = AppDomain.CurrentDomain.BaseDirectory;
            _localAppDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Netfix"
            );
            Directory.CreateDirectory(Path.Combine(_localAppDataDir, "data"));

            Icon appIcon = SystemIcons.Application;
            try
            {
                appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application;
            }
            catch
            {
                // Fallback to default icon
            }

            var menu = new ContextMenuStrip();
            var openItem = new ToolStripMenuItem("Open Netfix Dashboard");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += (s, e) => OpenDashboardWindow();

            var browserItem = new ToolStripMenuItem("Open in Web Browser (http://localhost:3000)");
            browserItem.Click += (s, e) => Process.Start(new ProcessStartInfo("http://127.0.0.1:" + _port) { UseShellExecute = true });

            var lanItem = new ToolStripMenuItem("Open LAN URL (http://netfix.local)");
            lanItem.Click += (s, e) => Process.Start(new ProcessStartInfo("http://netfix.local") { UseShellExecute = true });

            var rescanItem = new ToolStripMenuItem("Trigger Active LAN Rescan");
            rescanItem.Click += (s, e) => TriggerLanRescan();

            var quitItem = new ToolStripMenuItem("Exit Netfix");
            quitItem.Click += (s, e) => ExitApplication();

            menu.Items.Add(openItem);
            menu.Items.Add(browserItem);
            menu.Items.Add(lanItem);
            menu.Items.Add(rescanItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(quitItem);

            _trayIcon = new NotifyIcon
            {
                Icon = appIcon,
                Text = "Netfix \u2014 Powerhouse PNW Network Hub (http://netfix.local)",
                ContextMenuStrip = menu,
                Visible = true
            };
            _trayIcon.DoubleClick += (s, e) => OpenDashboardWindow();

            ShowSplashScreen(appIcon);

            ThreadPool.QueueUserWorkItem(_ =>
            {
                EnsureBackendRunning();
                WaitForServerReady();
                CloseSplashScreen();
                OpenDashboardWindow();
                _healthTimer = new System.Threading.Timer(__ => EnsureBackendRunning(), null, 10000, 10000);
            });
        }

        private void ShowSplashScreen(Icon icon)
        {
            _splashForm = new Form
            {
                Text = "Netfix \u2014 Starting Network Discovery Engine...",
                Size = new Size(520, 290),
                StartPosition = FormStartPosition.CenterScreen,
                FormBorderStyle = FormBorderStyle.None,
                BackColor = Color.FromArgb(5, 11, 22),
                ForeColor = Color.FromArgb(248, 250, 252),
                Icon = icon,
                TopMost = true
            };

            string splashImgPath = Path.Combine(_appBaseDir, "Assets", "SplashScreen.png");
            if (File.Exists(splashImgPath))
            {
                try
                {
                    var pic = new PictureBox
                    {
                        Image = Image.FromFile(splashImgPath),
                        SizeMode = PictureBoxSizeMode.Zoom,
                        Dock = DockStyle.Top,
                        Height = 230
                    };
                    _splashForm.Controls.Add(pic);
                }
                catch { }
            }

            var subLabel = new Label
            {
                Text = "Starting local LAN scanner & topology engine...  (100% Local Telemetry \u2022 AES-256-GCM Vault)",
                Font = new Font("Segoe UI", 9.0f, FontStyle.Regular),
                ForeColor = Color.FromArgb(148, 163, 184),
                AutoSize = false,
                TextAlign = ContentAlignment.MiddleCenter,
                Dock = DockStyle.Bottom,
                Height = 50
            };

            _splashForm.Controls.Add(subLabel);
            _splashForm.Show();
            Application.DoEvents();
        }

        private void CloseSplashScreen()
        {
            if (_splashForm != null && !_splashForm.IsDisposed)
            {
                try
                {
                    _splashForm.Invoke((MethodInvoker)delegate
                    {
                        _splashForm.Close();
                        _splashForm.Dispose();
                    });
                }
                catch
                {
                    // Ignore
                }
            }
        }

        private bool IsServerReachable()
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _port + "/api/snapshot");
                req.Timeout = 2500;
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        private bool IsProxyReachable()
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:3001/");
                req.Timeout = 1500;
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        private string ResolveNodeExecutable()
        {
            // Prefer system Node.js first if installed, as it carries Windows Defender Firewall
            // Inbound Allow permissions for LAN HTTP (80/3000) and mDNS/LLMNR multicast (5353/5355)
            string programFilesNode = @"C:\Program Files\nodejs\node.exe";
            if (File.Exists(programFilesNode)) return programFilesNode;

            string bundledNode = Path.Combine(_appBaseDir, "runtime", "node.exe");
            if (File.Exists(bundledNode)) return bundledNode;

            return "node.exe";
        }

        private string ResolveServerScript()
        {
            string packagedServer = Path.Combine(_appBaseDir, "app", "server.js");
            if (File.Exists(packagedServer)) return packagedServer;

            string devStandalone = Path.Combine(_appBaseDir, ".next", "standalone", "server.js");
            if (File.Exists(devStandalone)) return devStandalone;

            return packagedServer;
        }

        private void EnsureBackendRunning()
        {
            lock (_syncLock)
            {
                string nodeExe = ResolveNodeExecutable();

                bool serverProcessAlive = _serverProcess != null && !_serverProcess.HasExited;
                if (!serverProcessAlive && !IsServerReachable())
                {
                    string serverJs = ResolveServerScript();
                    if (File.Exists(serverJs))
                    {
                        string serverWorkDir = Path.GetDirectoryName(serverJs);
                        string dbPath = Path.Combine(_localAppDataDir, "data", "netfix.db");

                        var psi = new ProcessStartInfo
                        {
                            FileName = nodeExe,
                            Arguments = "\"" + serverJs + "\"",
                            WorkingDirectory = serverWorkDir,
                            UseShellExecute = false,
                            CreateNoWindow = true,
                            WindowStyle = ProcessWindowStyle.Hidden
                        };
                        psi.EnvironmentVariables["PORT"] = _port.ToString();
                        psi.EnvironmentVariables["HOSTNAME"] = "0.0.0.0";
                        psi.EnvironmentVariables["NODE_ENV"] = "production";
                        psi.EnvironmentVariables["NETFIX_DB_PATH"] = dbPath;
                        psi.EnvironmentVariables["NETFIX_HOSTNAME"] = Environment.MachineName;

                        try
                        {
                            _serverProcess = Process.Start(psi);
                        }
                        catch
                        {
                            // Ignore launch failure if already externally supervised
                        }
                    }
                }

                bool proxyProcessAlive = _proxyProcess != null && !_proxyProcess.HasExited;
                if (!proxyProcessAlive && !IsProxyReachable())
                {
                    string proxyJs = Path.Combine(_appBaseDir, "app", "scripts", "lan-proxy.mjs");
                    if (File.Exists(proxyJs))
                    {
                        var proxyPsi = new ProcessStartInfo
                        {
                            FileName = nodeExe,
                            Arguments = "\"" + proxyJs + "\"",
                            WorkingDirectory = Path.GetDirectoryName(proxyJs),
                            UseShellExecute = false,
                            CreateNoWindow = true,
                            WindowStyle = ProcessWindowStyle.Hidden
                        };
                        try
                        {
                            _proxyProcess = Process.Start(proxyPsi);
                        }
                        catch
                        {
                            // Ignore
                        }
                    }
                }
            }
        }

        private void WaitForServerReady()
        {
            for (int i = 0; i < 25; i++)
            {
                if (IsServerReachable())
                {
                    return;
                }
                Thread.Sleep(400);
            }
        }

        private void TriggerLanRescan()
        {
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _port + "/api/snapshot?rescan=1");
                    req.Timeout = 10000;
                    using (var resp = req.GetResponse()) { }
                }
                catch
                {
                    // Ignore
                }
            });
        }

        public void OpenDashboardWindow()
        {
            string url = "http://127.0.0.1:" + _port;
            string[] edgePaths = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe")
            };

            foreach (var edge in edgePaths)
            {
                if (File.Exists(edge))
                {
                    try
                    {
                        string profileDir = Path.Combine(_localAppDataDir, "EdgeAppProfile");
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = edge,
                            Arguments = "--app=" + url + " --window-size=1480,940 --user-data-dir=\"" + profileDir + "\"",
                            UseShellExecute = false
                        });
                        return;
                    }
                    catch
                    {
                        // Fall through to default browser
                    }
                }
            }

            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch
            {
                // Ignore
            }
        }

        private void ExitApplication()
        {
            _trayIcon.Visible = false;
            try
            {
                if (_healthTimer != null)
                {
                    _healthTimer.Dispose();
                }
            }
            catch { }

            try
            {
                if (_serverProcess != null && !_serverProcess.HasExited)
                {
                    _serverProcess.Kill();
                }
            }
            catch { }

            try
            {
                if (_proxyProcess != null && !_proxyProcess.HasExited)
                {
                    _proxyProcess.Kill();
                }
            }
            catch { }

            Application.Exit();
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            bool createdNew;
            using (var mutex = new Mutex(true, @"Global\PowerhousePNW_Netfix_SingleInstance", out createdNew))
            {
                if (!createdNew)
                {
                    // Already running: open the dashboard window directly
                    try
                    {
                        Process.Start(new ProcessStartInfo("http://127.0.0.1:3000") { UseShellExecute = true });
                    }
                    catch { }
                    return;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new NetfixAppContext());
            }
        }
    }
}
