using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("nodeshift.pw")]
[assembly: AssemblyDescription("NodeShift Messenger Desktop Launcher")]
[assembly: AssemblyProduct("nodeshift.pw")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace NodeShiftLauncher
{
    internal static class Program
    {
        private const string AppName = "nodeshift.pw";
        private const string MutexName = "Local\\NodeShiftMessenger_SingleInstance_v1";
        private const int PreferredPortStart = 47831;
        private const int PreferredPortEnd = 47840;

        private static HttpListener _listener;
        private static byte[] _htmlBytes;
        private static byte[] _icoBytes;
        private static volatile bool _running = true;

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        private const int SW_RESTORE = 9;

        [STAThread]
        private static int Main(string[] args)
        {
            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                string dataRoot = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    AppName);
                string profileDir = Path.Combine(dataRoot, "profile");
                string portFile = Path.Combine(dataRoot, "port.txt");

                Directory.CreateDirectory(profileDir);

                if (!createdNew)
                {
                    ActivateExistingInstance(portFile, profileDir);
                    return 0;
                }

                try
                {
                    _htmlBytes = LoadEmbeddedResource("nodeshift.pw.html");
                    if (_htmlBytes == null || _htmlBytes.Length == 0)
                    {
                        MessageBox.Show(
                            "Embedded messenger payload (nodeshift.pw.html) is missing.",
                            AppName,
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error);
                        return 1;
                    }

                    _icoBytes = LoadEmbeddedResource("favicon.ico");

                    int port = StartHttpServer();
                    if (port <= 0)
                    {
                        MessageBox.Show(
                            "Unable to start local loopback server on 127.0.0.1.",
                            AppName,
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error);
                        return 1;
                    }

                    try
                    {
                        File.WriteAllText(portFile, port.ToString(), Encoding.ASCII);
                    }
                    catch
                    {
                    }

                    string url = string.Format("http://127.0.0.1:{0}/", port);
                    string browserPath = FindChromiumBrowser();

                    if (!string.IsNullOrEmpty(browserPath))
                    {
                        RunAppWindow(browserPath, url, profileDir);
                    }
                    else
                    {
                        // Fallback: open in system default browser if Edge/Chrome/Brave are unavailable
                        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                        Thread.Sleep(TimeSpan.FromMinutes(30));
                    }

                    return 0;
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "Failed to launch " + AppName + ":\r\n" + ex.Message,
                        AppName,
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    return 1;
                }
                finally
                {
                    StopHttpServer();
                    try
                    {
                        if (File.Exists(portFile))
                        {
                            File.Delete(portFile);
                        }
                    }
                    catch
                    {
                    }
                }
            }
        }

        private static byte[] LoadEmbeddedResource(string resourceName)
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream stream = asm.GetManifestResourceStream(resourceName))
            {
                if (stream == null)
                {
                    return null;
                }
                using (MemoryStream ms = new MemoryStream())
                {
                    stream.CopyTo(ms);
                    return ms.ToArray();
                }
            }
        }

        private static int StartHttpServer()
        {
            // Try deterministic ports first so IndexedDB, localStorage, and mic/camera permissions
            // remain bound to a stable origin across restarts.
            for (int port = PreferredPortStart; port <= PreferredPortEnd; port++)
            {
                if (TryStartListener(port))
                {
                    return port;
                }
            }

            // Fallback to an OS-assigned ephemeral port.
            for (int attempt = 0; attempt < 5; attempt++)
            {
                int freePort = GetEphemeralPort();
                if (freePort > 0 && TryStartListener(freePort))
                {
                    return freePort;
                }
            }

            return -1;
        }

        private static int GetEphemeralPort()
        {
            TcpListener probe = new TcpListener(IPAddress.Loopback, 0);
            try
            {
                probe.Start();
                return ((IPEndPoint)probe.LocalEndpoint).Port;
            }
            catch
            {
                return -1;
            }
            finally
            {
                try { probe.Stop(); } catch { }
            }
        }

        private static bool TryStartListener(int port)
        {
            HttpListener listener = new HttpListener();
            listener.Prefixes.Add(string.Format("http://127.0.0.1:{0}/", port));
            try
            {
                listener.Start();
                _listener = listener;
                Thread serverThread = new Thread(ServeLoop);
                serverThread.IsBackground = true;
                serverThread.Name = "NodeShiftHttpLoop";
                serverThread.Start();
                return true;
            }
            catch
            {
                try { listener.Close(); } catch { }
                return false;
            }
        }

        private static void ServeLoop()
        {
            while (_running && _listener != null && _listener.IsListening)
            {
                HttpListenerContext ctx;
                try
                {
                    ctx = _listener.GetContext();
                }
                catch (HttpListenerException)
                {
                    break;
                }
                catch (ObjectDisposedException)
                {
                    break;
                }
                catch
                {
                    continue;
                }

                ThreadPool.QueueUserWorkItem(HandleRequest, ctx);
            }
        }

        private static void HandleRequest(object state)
        {
            HttpListenerContext ctx = (HttpListenerContext)state;
            HttpListenerResponse res = ctx.Response;
            try
            {
                string path = ctx.Request.Url != null ? ctx.Request.Url.AbsolutePath : "/";
                res.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate";
                res.Headers["Pragma"] = "no-cache";

                if (path == "/__health")
                {
                    byte[] ok = Encoding.UTF8.GetBytes("ok");
                    res.StatusCode = 200;
                    res.ContentType = "text/plain; charset=utf-8";
                    res.ContentLength64 = ok.Length;
                    res.OutputStream.Write(ok, 0, ok.Length);
                }
                else if (path == "/favicon.ico" && _icoBytes != null)
                {
                    res.StatusCode = 200;
                    res.ContentType = "image/x-icon";
                    res.ContentLength64 = _icoBytes.Length;
                    res.OutputStream.Write(_icoBytes, 0, _icoBytes.Length);
                }
                else if (path == "/" || path == "/index.html" || path == "/nodeshift.pw.html")
                {
                    res.StatusCode = 200;
                    res.ContentType = "text/html; charset=utf-8";
                    res.ContentLength64 = _htmlBytes.Length;
                    res.OutputStream.Write(_htmlBytes, 0, _htmlBytes.Length);
                }
                else
                {
                    res.StatusCode = 404;
                    res.ContentLength64 = 0;
                }
            }
            catch
            {
            }
            finally
            {
                try { res.OutputStream.Close(); } catch { }
                try { res.Close(); } catch { }
            }
        }

        private static void StopHttpServer()
        {
            _running = false;
            HttpListener listener = _listener;
            _listener = null;
            if (listener != null)
            {
                try { listener.Stop(); } catch { }
                try { listener.Close(); } catch { }
            }
        }

        private static void RunAppWindow(string browserPath, string url, string profileDir)
        {
            string arguments = string.Format(
                "--app=\"{0}\" --user-data-dir=\"{1}\" --window-size=1180,780 --no-first-run --no-default-browser-check --disable-background-mode --disable-sync",
                url,
                profileDir);

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = browserPath,
                Arguments = arguments,
                UseShellExecute = false,
                CreateNoWindow = true
            };

            using (Process proc = Process.Start(psi))
            {
                if (proc != null)
                {
                    proc.WaitForExit();
                }
            }
        }

        private static void ActivateExistingInstance(string portFile, string profileDir)
        {
            // First try to focus an already-visible nodeshift.pw window.
            IntPtr found = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hWnd))
                {
                    return true;
                }
                StringBuilder sb = new StringBuilder(256);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();
                if (!string.IsNullOrEmpty(title) &&
                    title.IndexOf(AppName, StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    found = hWnd;
                    return false;
                }
                return true;
            }, IntPtr.Zero);

            if (found != IntPtr.Zero)
            {
                if (IsIconic(found))
                {
                    ShowWindow(found, SW_RESTORE);
                }
                SetForegroundWindow(found);
                return;
            }

            // Otherwise, ask the running browser profile to open the existing local URL.
            try
            {
                if (File.Exists(portFile))
                {
                    string portText = File.ReadAllText(portFile, Encoding.ASCII).Trim();
                    int port;
                    if (int.TryParse(portText, out port) && port > 0)
                    {
                        string browserPath = FindChromiumBrowser();
                        if (!string.IsNullOrEmpty(browserPath))
                        {
                            string url = string.Format("http://127.0.0.1:{0}/", port);
                            ProcessStartInfo psi = new ProcessStartInfo
                            {
                                FileName = browserPath,
                                Arguments = string.Format("--app=\"{0}\" --user-data-dir=\"{1}\"", url, profileDir),
                                UseShellExecute = false,
                                CreateNoWindow = true
                            };
                            Process.Start(psi);
                        }
                    }
                }
            }
            catch
            {
            }
        }

        private static string FindChromiumBrowser()
        {
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            List<string> candidates = new List<string>();

            // 1. Microsoft Edge (preinstalled on Windows 10/11)
            AddIfNotEmpty(candidates, programFilesX86, @"Microsoft\Edge\Application\msedge.exe");
            AddIfNotEmpty(candidates, programFiles, @"Microsoft\Edge\Application\msedge.exe");
            AddIfNotEmpty(candidates, localAppData, @"Microsoft\Edge\Application\msedge.exe");
            AddRegistryAppPath(candidates, "msedge.exe");

            // 2. Google Chrome
            AddIfNotEmpty(candidates, programFiles, @"Google\Chrome\Application\chrome.exe");
            AddIfNotEmpty(candidates, programFilesX86, @"Google\Chrome\Application\chrome.exe");
            AddIfNotEmpty(candidates, localAppData, @"Google\Chrome\Application\chrome.exe");
            AddRegistryAppPath(candidates, "chrome.exe");

            // 3. Brave
            AddIfNotEmpty(candidates, programFiles, @"BraveSoftware\Brave-Browser\Application\brave.exe");
            AddIfNotEmpty(candidates, localAppData, @"BraveSoftware\Brave-Browser\Application\brave.exe");

            for (int i = 0; i < candidates.Count; i++)
            {
                if (!string.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i]))
                {
                    return candidates[i];
                }
            }

            return null;
        }

        private static void AddIfNotEmpty(List<string> list, string root, string relativePath)
        {
            if (!string.IsNullOrEmpty(root))
            {
                list.Add(Path.Combine(root, relativePath));
            }
        }

        private static void AddRegistryAppPath(List<string> list, string exeName)
        {
            string subKey = @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exeName;
            try
            {
                using (RegistryKey key = Registry.LocalMachine.OpenSubKey(subKey))
                {
                    if (key != null)
                    {
                        string val = key.GetValue(null) as string;
                        if (!string.IsNullOrEmpty(val))
                        {
                            list.Add(val.Trim('"'));
                        }
                    }
                }
            }
            catch
            {
            }

            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(subKey))
                {
                    if (key != null)
                    {
                        string val = key.GetValue(null) as string;
                        if (!string.IsNullOrEmpty(val))
                        {
                            list.Add(val.Trim('"'));
                        }
                    }
                }
            }
            catch
            {
            }
        }
    }
}
