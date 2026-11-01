using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Netfix Setup \u2014 Powerhouse PNW")]
[assembly: AssemblyDescription("Installer for Netfix \u2014 Network Diagnostics & Topology Hub")]
[assembly: AssemblyCompany("Powerhouse PNW")]
[assembly: AssemblyProduct("Netfix")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace PowerhousePNW.NetfixSetup
{
    internal static class SetupProgram
    {
        [STAThread]
        private static int Main(string[] args)
        {
            bool silent = false;
            foreach (var a in args)
            {
                if (string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(a, "/silent", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(a, "/quiet", StringComparison.OrdinalIgnoreCase))
                {
                    silent = true;
                }
            }

            string installDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                "Netfix"
            );

            try
            {
                Directory.CreateDirectory(installDir);

                var asm = Assembly.GetExecutingAssembly();
                using (var stream = asm.GetManifestResourceStream("Payload.zip"))
                {
                    if (stream == null)
                    {
                        if (!silent)
                        {
                            MessageBox.Show("Embedded payload not found in installer.", "Netfix Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
                        }
                        return 1;
                    }

                    string tempZip = Path.Combine(Path.GetTempPath(), "netfix-payload-" + Guid.NewGuid().ToString("N") + ".zip");
                    using (var fs = File.Create(tempZip))
                    {
                        stream.CopyTo(fs);
                    }

                    using (var archive = ZipFile.OpenRead(tempZip))
                    {
                        foreach (var entry in archive.Entries)
                        {
                            string fullPath = Path.Combine(installDir, entry.FullName);
                            if (string.IsNullOrEmpty(entry.Name))
                            {
                                Directory.CreateDirectory(fullPath);
                                continue;
                            }
                            Directory.CreateDirectory(Path.GetDirectoryName(fullPath));
                            entry.ExtractToFile(fullPath, true);
                        }
                    }

                    File.Delete(tempZip);
                }

                string exePath = Path.Combine(installDir, "Netfix.exe");
                CreateShortcuts(exePath, installDir);

                if (!silent)
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = exePath,
                        WorkingDirectory = installDir,
                        UseShellExecute = true
                    });
                }
                return 0;
            }
            catch (Exception ex)
            {
                if (!silent)
                {
                    MessageBox.Show("Installation failed: " + ex.Message, "Netfix Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }
        }

        private static void CreateShortcuts(string targetExe, string workingDir)
        {
            try
            {
                string startMenu = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),
                    "Programs",
                    "Netfix.lnk"
                );
                string desktop = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                    "Netfix.lnk"
                );

                Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                object shell = Activator.CreateInstance(shellType);

                foreach (var lnkPath in new[] { startMenu, desktop })
                {
                    object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                    Type scType = shortcut.GetType();
                    scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetExe });
                    scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDir });
                    scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "Netfix \u2014 Powerhouse PNW Network Diagnostics & Topology Hub" });
                    scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetExe + ",0" });
                    scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
                }
            }
            catch
            {
                // Ignore shortcut creation errors in restricted environments
            }
        }
    }
}
