using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool smoke = args.SequenceEqual(new[] { "--smoke" });
        if (args.Length != 0 && !smoke) { Environment.ExitCode = 2; return; }
#if !DEBUG
        if (smoke) { Environment.ExitCode = 2; return; }
#endif
        Application.Run(new HostWindow(smoke));
    }
}
internal sealed class HostWindow : Form
{
    internal const string LocalOrigin = "https://helloview-app.test";
    internal const string FixtureOrigin = "https://helloview-native-demo.onrender.com";
    private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
    private readonly Label status = new Label { AutoSize = true, Padding = new Padding(6, 8, 6, 0), Text = "Avvio..." };
    private readonly FlowLayoutPanel bar = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 42, WrapContents = false, Padding = new Padding(8, 2, 8, 2), AutoScroll = true };
    private readonly List<Button> actions = new List<Button>();
    private readonly List<CoreWebView2Frame> frames = new List<CoreWebView2Frame>();
    private readonly string profile;
    private readonly bool smoke;
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private readonly string root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
    internal HostWindow(bool smoke)
    {
        this.smoke = smoke;
        Text = "HelloView 4.2 — Stremio Web / collaudo ospite";
        MinimumSize = new Size(800, 540);
        Size = new Size(1200, 800);
        profile = smoke ? Path.Combine(Path.GetTempPath(), "HelloView42-smoke-" + Guid.NewGuid().ToString("N")) :
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HelloView42", "GuestWebView2");
        Controls.Add(web);
        Controls.Add(bar);
        AddButton("Film di prova", () => OpenFixture("movie"));
        AddButton("S1 E1", () => OpenFixture("episode1"));
        AddButton("S1 E2", () => OpenFixture("episode2"));
        AddButton("Continua a guardare", () => NavigateLocal("/continuewatching"));
        bar.Controls.Add(status);
        Shown += async (sender, e) => await Initialize();
    }
    private void AddButton(string label, Func<Task> command)
    {
        var button = new Button { AutoSize = true, Text = label, Enabled = false };
        actions.Add(button);
        button.Click += async (sender, e) => {
            try { await command(); }
            catch (Exception ex) { status.Text = "Errore: " + ex.Message; }
        };
        bar.Controls.Add(button);
    }
    private static bool IsLocal(string url)
    {
        return Uri.TryCreate(url, UriKind.Absolute, out var u) &&
            u.Scheme == "https" && u.Host == "helloview-app.test" && u.IsDefaultPort && u.UserInfo.Length == 0;
    }
    private static bool IsFixtureFrame(string url)
    {
        return Uri.TryCreate(url, UriKind.Absolute, out var u) &&
            u.Scheme == "https" && u.Host == "helloview-native-demo.onrender.com" &&
            u.IsDefaultPort && u.UserInfo.Length == 0 && u.AbsolutePath == "/adapter-demo/player" &&
            u.Fragment.Length == 0;
    }
    private async Task Initialize()
    {
        try {
            if (!File.Exists(Path.Combine(root, "index.html"))) throw new FileNotFoundException("Estrarre l'intero pacchetto ZIP, inclusa la cartella web.");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            await web.EnsureCoreWebView2Async(environment);
            var core = web.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.SetVirtualHostNameToFolderMapping("helloview-app.test", root, CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (_, e) => { if (!IsLocal(e.Uri)) e.Cancel = true; };
            core.FrameNavigationStarting += (_, e) => {
                if (e.Uri != "about:blank" && !IsLocal(e.Uri) && !IsFixtureFrame(e.Uri)) e.Cancel = true;
            };
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (_, e) => e.Cancel = true;
            core.FrameCreated += (_, e) => {
                var frame = e.Frame;
                frames.Add(frame);
                frame.Destroyed += (s, a) => frames.Remove(frame);
            };
            core.ContainsFullScreenElementChanged += (_, e) => {
                bool full = core.ContainsFullScreenElement;
                bar.Visible = !full;
                FormBorderStyle = full ? FormBorderStyle.None : FormBorderStyle.Sizable;
                WindowState = full ? FormWindowState.Maximized : FormWindowState.Normal;
            };
            core.Navigate(LocalOrigin + "/index.html#/");
            await WaitFor(async () => await core.ExecuteScriptAsync("Boolean(window.core && window.helloViewOpenFixture)") == "true", 50, "Stremio Core non inizializzato");
            status.Text = "Profilo ospite isolato — non inserire credenziali";
            foreach (var b in actions) b.Enabled = true;
#if DEBUG
            if (smoke) { await SmokeTest(); Environment.ExitCode = 0; Close(); }
#endif
        } catch (Exception ex) {
            status.Text = ex.Message;
            Environment.ExitCode = 1;
            if (smoke) { Console.WriteLine("HELLOVIEW42_SMOKE_FAIL " + ex.Message); Close(); }
            else MessageBox.Show(this, ex.Message, "Avvio HelloView", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
    private async Task WaitFor(Func<Task<bool>> condition, int seconds, string error)
    {
        var until = DateTime.UtcNow.AddSeconds(seconds);
        do {
            try { if (await condition()) return; } catch { }
            await Task.Delay(350);
        } while (DateTime.UtcNow < until);
        throw new TimeoutException(error);
    }
    private async Task NavigateLocal(string path)
    {
        if (!IsLocal(web.Source.AbsoluteUri)) throw new InvalidOperationException("Origine locale inattesa");
        // Known fixed in-app route; no arbitrary URLs.
        if (path != "/continuewatching" && path != "/") throw new ArgumentException("Invalid route");
        await web.CoreWebView2.ExecuteScriptAsync("location.hash=" + json.Serialize("#" + path));
    }
    private async Task OpenFixture(string key)
    {
        if (!IsLocal(web.Source.AbsoluteUri)) throw new InvalidOperationException("Origine locale inattesa");
        if (!(key == "movie" || key == "episode1" || key == "episode2")) throw new ArgumentException("Unknown fixture");
        await web.CoreWebView2.ExecuteScriptAsync("window.__hvLaunchStatus='pending'; window.helloViewOpenFixture(" + json.Serialize(key) +
            ").then(()=>window.__hvLaunchStatus='ok',()=>window.__hvLaunchStatus='error'); true");
        await WaitFor(async () => {
            string value = await web.CoreWebView2.ExecuteScriptAsync("window.__hvLaunchStatus");
            if (value == "\"error\"") throw new InvalidOperationException("Avvio demo fallito");
            return value == "\"ok\"";
        }, 35, "Avvio contenuto non riuscito");
    }
#if DEBUG
    // CI only: fresh guest profile. Only the user's original silent test clips.
    // No host bridge or runtime script injection into any third-party player.
    private async Task<CoreWebView2Frame> DemoFrame(string clip)
    {
        CoreWebView2Frame result = null;
        await WaitFor(async () => {
            foreach (var frame in frames.ToArray()) {
                try {
                    var value = await frame.ExecuteScriptAsync("location.href");
                    var url = json.Deserialize<string>(value);
                    if (url != null && IsFixtureFrame(url) &&
                        System.Web.HttpUtility.ParseQueryString(new Uri(url).Query)["clip"] == clip) {
                        result = frame; return true;
                    }
                } catch { }
            }
            return false;
        }, 60, "Embedded player not mounted: " + clip);
        return result;
    }
    private async Task<int> CoreOffset(string id, string videoId)
    {
        var script = "window.__hvSmokeOffset=null; window.core.getState('player').then(p=>{const s=p.libraryItem;window.__hvSmokeOffset=s?._id===" +
            json.Serialize(id) + "&&s.state.video_id===" + json.Serialize(videoId) + "?s.state.timeOffset:-1});true";
        await web.CoreWebView2.ExecuteScriptAsync(script);
        await WaitFor(async () => await web.CoreWebView2.ExecuteScriptAsync("window.__hvSmokeOffset!==null") == "true", 8, "Core progress unavailable");
        var value = await web.CoreWebView2.ExecuteScriptAsync("window.__hvSmokeOffset");
        return int.TryParse(value, out var offset) ? offset : -1;
    }
    private async Task SeekFixture(string key, string clip, string id, string videoId, int seconds)
    {
        await OpenFixture(key);
        var frame = await DemoFrame(clip);
        string expectedLink = FixtureOrigin + "/adapter-demo/player?clip=" + clip + "&startAt=0";
        await web.CoreWebView2.ExecuteScriptAsync("window.__hvExternalSelected=null;window.core.getState('player').then(p=>window.__hvExternalSelected=p.selected?.stream?.externalUrl=== " + json.Serialize(expectedLink) + ");true");
        await WaitFor(async () => await web.CoreWebView2.ExecuteScriptAsync("window.__hvExternalSelected===true") == "true", 15, "Core selection did not preserve the addon externalUrl");
        await WaitFor(async () => await frame.ExecuteScriptAsync("Boolean(document.getElementById('video')?.readyState>=1)") == "true", 40, "Video metadata not loaded");
        // Script is limited to the owned fixture in the test-only build. Check
        // origin, path and clip inside the execution context again.
        string guard = "location.origin===" + json.Serialize(FixtureOrigin) + "&&location.pathname==='/adapter-demo/player'&&new URLSearchParams(location.search).get('clip')===" + json.Serialize(clip);
        await frame.ExecuteScriptAsync("if(" + guard + "){let v=document.getElementById('video');v.muted=true;v.play().catch(()=>{});}");
        await WaitFor(async () => await frame.ExecuteScriptAsync("Boolean(document.getElementById('video')?.currentTime>0.3)") == "true", 20, "Original video did not start");
        // Verify that the new episode has actually populated Core, rather than
        // seeking in the first few hundred milliseconds of a route transition.
        // This is an extra acceptance condition, not a bypass of the seek check.
        try {
            await WaitFor(async () => await CoreOffset(id, videoId) >= 300, 20, "Core did not receive initial playback for " + clip);
            await frame.ExecuteScriptAsync("if(" + guard + "){document.getElementById('video').pause();}");
            await WaitFor(async () => await frame.ExecuteScriptAsync("Boolean(document.getElementById('video')?.paused)") == "true", 8, "Pause did not take effect");
            await frame.ExecuteScriptAsync("if(" + guard + "){document.getElementById('video').currentTime=" + seconds + ";}");
            await WaitFor(async () => await frame.ExecuteScriptAsync("Boolean(!document.getElementById('video')?.seeking && Math.abs(document.getElementById('video')?.currentTime-" + seconds + ")<0.25)") == "true", 15, "Video did not complete forward seek");
            await WaitFor(async () => Math.Abs(await CoreOffset(id, videoId) - seconds * 1000) <= 1200, 20, "Core offset did not follow paused seek");
        } catch {
            // Diagnostics are for this original fixture only, do not log
            // credentials, library data unrelated to this selection, or URLs.
            Console.WriteLine("HELLOVIEW42_SEEK_DIAG " + clip + " offset=" + await CoreOffset(id, videoId) +
                " video=" + await frame.ExecuteScriptAsync("JSON.stringify({time:document.getElementById('video')?.currentTime,paused:document.getElementById('video')?.paused,seeking:document.getElementById('video')?.seeking})") +
                " status=" + await web.CoreWebView2.ExecuteScriptAsync("document.querySelector('section header [role=status]')?.textContent || ''"));
            throw;
        }
        await frame.ExecuteScriptAsync("if(" + guard + "){document.getElementById('video').currentTime=" + (seconds - 8) + ";}");
        await WaitFor(async () => Math.Abs(await CoreOffset(id, videoId) - (seconds - 8) * 1000) <= 1200, 20, "Core offset did not follow backward seek");
        await NavigateLocal("/");
        await Task.Delay(2500);
        await OpenFixture(key);
        var resumed = await DemoFrame(clip);
        var url = json.Deserialize<string>(await resumed.ExecuteScriptAsync("location.href"));
        var start = System.Web.HttpUtility.ParseQueryString(new Uri(url).Query)["startAt"];
        if (!double.TryParse(start, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var resumedSeconds) ||
            Math.Abs(resumedSeconds - (seconds - 8)) > 1.5) throw new Exception("Resume offset mismatch: " + clip);
        await NavigateLocal("/");
        await Task.Delay(1000);
        Console.WriteLine("HELLOVIEW42_FIXTURE_PASS " + clip);
    }
    private async Task SmokeTest()
    {
        await SeekFixture("movie", "movie", "helloview-demo:movie", "helloview-demo:movie", 26);
        await SeekFixture("episode1", "episode-1", "helloview-demo:series", "helloview-demo:series:1:1", 34);
        await SeekFixture("episode2", "episode-2", "helloview-demo:series", "helloview-demo:series:1:2", 42);
        Console.WriteLine("HELLOVIEW42_CORE_SMOKE_PASS");
    }
#endif
}
