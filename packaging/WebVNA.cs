using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("WebVNA")]
[assembly: AssemblyProduct("WebVNA")]
[assembly: AssemblyDescription("Local WebVNA launcher: serves the built app on 127.0.0.1 and opens it in an Edge/Chrome app window.")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

/// <summary>
/// Single-file launcher for WebVNA. The built web app is embedded as app.zip, unpacked to
/// %LOCALAPPDATA%\WebVNA\app and served on http://127.0.0.1:8735/ (a stable origin, so
/// localStorage settings survive restarts). Edge or Chrome is launched in --app mode with a
/// dedicated profile: Web Serial / WebUSB need a real Chromium engine, not a webview.
/// </summary>
static class Program
{
    private const string Prefix = "http://127.0.0.1:8735/";
    private const string ResourceName = "webvna.app.zip";

    private static readonly Dictionary<string, string> Mime =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".js", "text/javascript; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" },
            { ".webmanifest", "application/manifest+json; charset=utf-8" },
            { ".svg", "image/svg+xml" },
            { ".png", "image/png" },
            { ".jpg", "image/jpeg" },
            { ".ico", "image/x-icon" },
            { ".woff2", "font/woff2" },
            { ".txt", "text/plain; charset=utf-8" },
            { ".xml", "application/xml; charset=utf-8" },
        };

    [STAThread]
    private static void Main(string[] args)
    {
        // --serve-only: run the local server and let the user open the URL in any browser.
        bool serveOnly = args.Length > 0 && string.Equals(args[0], "--serve-only", StringComparison.OrdinalIgnoreCase);
        // --selftest: console build only; hits the server itself and prints the result.
        bool selfTest = args.Length > 0 && string.Equals(args[0], "--selftest", StringComparison.OrdinalIgnoreCase);

        string baseDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WebVNA");
        string appDir = Path.Combine(baseDir, "app");
        string profileDir = Path.Combine(baseDir, "profile");
        LogDir = baseDir;
        Log("start args=" + string.Join(" ", args));

        try
        {
            Unpack(baseDir, appDir);
            Log("unpacked to " + appDir);
        }
        catch (Exception e)
        {
            Log("unpack failed: " + e);
            MessageBox.Show("Cannot unpack the embedded app:\r\n" + e.Message, "WebVNA",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        HttpListener listener = new HttpListener();
        listener.Prefixes.Add(Prefix);
        bool started = true;
        try
        {
            listener.Start();
        }
        catch (Exception)
        {
            started = false; // another WebVNA instance already serves this port
        }

        if (started)
        {
            Thread server = new Thread(delegate() { Serve(listener, appDir); });
            server.IsBackground = true;
            server.Start();
        }

        if (started)
        {
            Log("listening on " + Prefix);
        }
        else
        {
            Log("port busy; reusing an already running instance");
        }

        if (selfTest)
        {
            SelfTest(started);
            if (started)
            {
                try { listener.Stop(); } catch (Exception) { }
            }
            return;
        }

        if (serveOnly)
        {
            Trace.WriteLine("WebVNA serving " + Prefix);
            Thread.Sleep(Timeout.Infinite);
        }
        else
        {
            OpenWindow(profileDir);
        }

        if (started)
        {
            try { listener.Stop(); } catch (Exception) { }
        }
    }

    /// <summary>Append a line to %LOCALAPPDATA%\WebVNA\WebVNA.log (best effort).</summary>
    private static string LogDir;
    private static void Log(string message)
    {
        try
        {
            if (LogDir == null) return;
            Directory.CreateDirectory(LogDir);
            File.AppendAllText(Path.Combine(LogDir, "WebVNA.log"),
                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message + Environment.NewLine);
        }
        catch (Exception) { }
    }

    /// <summary>Console-build diagnostic: fetch a few URLs from the local server.</summary>
    private static void SelfTest(bool started)
    {
        Log("selftest: listener started=" + started);
        Console.WriteLine("listener started: " + started);
        if (!started) return;
        string[] paths = { "/", "/sw.js", "/manifest.webmanifest", "/missing-page" };
        foreach (string path in paths)
        {
            try
            {
                WebRequest req = WebRequest.Create(Prefix.TrimEnd('/') + path);
                req.Timeout = 5000;
                using (WebResponse res = req.GetResponse())
                using (Stream body = res.GetResponseStream())
                {
                    byte[] buf = new byte[65536];
                    int n = body.Read(buf, 0, buf.Length);
                    string line = path + " -> " + (int)((HttpWebResponse)res).StatusCode + ", " + n + " bytes, " + res.ContentType;
                    Log("selftest: " + line);
                    Console.WriteLine(line);
                }
            }
            catch (Exception e)
            {
                Log("selftest: " + path + " FAIL " + e.Message);
                Console.WriteLine(path + " -> FAIL " + e.Message);
            }
        }
    }

    /// <summary>Extract app.zip next to the profile dir unless the embedded build is unchanged.</summary>
    private static void Unpack(string baseDir, string appDir)
    {
        Assembly asm = Assembly.GetExecutingAssembly();
        using (Stream packed = asm.GetManifestResourceStream(ResourceName))
        {
            if (packed == null) throw new InvalidOperationException("embedded " + ResourceName + " is missing");

            string marker = Path.Combine(baseDir, "build.txt");
            string signature = packed.Length.ToString();
            if (File.Exists(marker) && File.ReadAllText(marker) == signature && File.Exists(Path.Combine(appDir, "index.html")))
                return;

            if (Directory.Exists(appDir)) Directory.Delete(appDir, true);
            Directory.CreateDirectory(appDir);
            using (ZipArchive zip = new ZipArchive(packed, ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    if (entry.FullName.EndsWith("/", StringComparison.Ordinal)) continue;
                    string dest = Path.Combine(appDir, entry.FullName.Replace('/', Path.DirectorySeparatorChar));
                    string parent = Path.GetDirectoryName(dest);
                    if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                    entry.ExtractToFile(dest, true);
                }
            }
            File.WriteAllText(marker, signature);
        }
    }

    private static void Serve(HttpListener listener, string root)
    {
        string rootFull = Path.GetFullPath(root) + Path.DirectorySeparatorChar;
        while (true)
        {
            HttpListenerContext ctx;
            try { ctx = listener.GetContext(); }
            catch (Exception) { return; }
            ThreadPool.QueueUserWorkItem(delegate(object state) { Handle((HttpListenerContext)state, rootFull); }, ctx);
        }
    }

    private static void Handle(HttpListenerContext ctx, string rootFull)
    {
        try
        {
            string path = Uri.UnescapeDataString(ctx.Request.Url.AbsolutePath);
            if (string.IsNullOrEmpty(path) || path == "/") path = "/index.html";
            string file = Path.GetFullPath(Path.Combine(rootFull, path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar)));
            if (!file.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase))
            {
                Respond(ctx, 403, "text/plain", new byte[0]);
                return;
            }
            if (!File.Exists(file)) file = Path.Combine(rootFull, "index.html"); // single-page app fallback
            if (!File.Exists(file))
            {
                Respond(ctx, 404, "text/plain", new byte[0]);
                return;
            }
            byte[] body = File.ReadAllBytes(file);
            string type;
            if (!Mime.TryGetValue(Path.GetExtension(file), out type)) type = "application/octet-stream";
            ctx.Response.Headers["Cache-Control"] =
                path.StartsWith("/assets/", StringComparison.OrdinalIgnoreCase) ? "public, max-age=31536000, immutable" : "no-cache";
            Respond(ctx, 200, type, body);
        }
        catch (Exception)
        {
            try { ctx.Response.Abort(); } catch (Exception) { }
        }
    }

    private static void Respond(HttpListenerContext ctx, int status, string type, byte[] body)
    {
        ctx.Response.StatusCode = status;
        ctx.Response.ContentType = type;
        ctx.Response.ContentLength64 = body.Length;
        if (body.Length > 0) ctx.Response.OutputStream.Write(body, 0, body.Length);
        ctx.Response.OutputStream.Close();
    }

    /// <summary>Run Edge/Chrome in app mode and block until the app window closes.</summary>
    private static void OpenWindow(string profileDir)
    {
        string browser = FindBrowser();
        if (browser == null)
        {
            MessageBox.Show(
                "WebVNA needs Microsoft Edge or Google Chrome for Web Serial / WebUSB, but neither was found.\r\n" +
                "Install Edge (it ships with Windows) and start WebVNA again.",
                "WebVNA", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        Directory.CreateDirectory(profileDir);
        ProcessStartInfo psi = new ProcessStartInfo(browser);
        psi.Arguments = "--app=" + Prefix + " --user-data-dir=\"" + profileDir + "\" --window-size=1440,900 --no-first-run --no-default-browser-check";
        psi.UseShellExecute = false;
        try
        {
            Process p = Process.Start(psi);
            if (p != null) p.WaitForExit();
        }
        catch (Exception e)
        {
            MessageBox.Show("Cannot start the browser:\r\n" + e.Message, "WebVNA",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static string FindBrowser()
    {
        string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string[] candidates =
        {
            Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(local, @"Google\Chrome\Application\chrome.exe"),
        };
        foreach (string c in candidates) if (File.Exists(c)) return c;

        foreach (string exe in new string[] { "msedge.exe", "chrome.exe" })
        {
            foreach (Microsoft.Win32.RegistryKey hive in new Microsoft.Win32.RegistryKey[]
                { Microsoft.Win32.Registry.LocalMachine, Microsoft.Win32.Registry.CurrentUser })
            {
                try
                {
                    using (Microsoft.Win32.RegistryKey key = hive.OpenSubKey(
                        @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe))
                    {
                        if (key == null) continue;
                        string value = key.GetValue("") as string;
                        if (!string.IsNullOrEmpty(value) && File.Exists(value)) return value;
                    }
                }
                catch (Exception) { }
            }
        }
        return null;
    }
}
