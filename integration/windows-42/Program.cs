using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool startupCheck = args.SequenceEqual(new[] { "--startup-check" });
        if (args.Length != 0 && !startupCheck) { Environment.ExitCode = 2; return; }
#if !DEBUG
        if (startupCheck) { Environment.ExitCode = 2; return; }
#endif
        Application.Run(new HostWindow(startupCheck));
    }
}
internal sealed class HostWindow : Form
{
    internal const string LocalOrigin = "https://helloview-app.test";
    private const string ExternalHost = "vixsrc.to";
    private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
    private readonly Label status = new Label { AutoSize = true, Padding = new Padding(6, 8, 6, 0), Text = "Avvio..." };
    private readonly FlowLayoutPanel bar = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 42, WrapContents = false, Padding = new Padding(8, 2, 8, 2), AutoScroll = true };
    private readonly System.Collections.Generic.List<Button> actions = new System.Collections.Generic.List<Button>();
    private readonly string profile;
    private readonly bool startupCheck;
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private readonly string root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
    internal HostWindow(bool startupCheck)
    {
        this.startupCheck = startupCheck;
        Text = "HelloView 4.2 — Player web incorporato";
        MinimumSize = new Size(800, 540);
        Size = new Size(1200, 800);
        profile = startupCheck ? Path.Combine(Path.GetTempPath(), "HelloView42-startup-" + Guid.NewGuid().ToString("N")) :
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HelloView42", "ExternalGuestWebView2");
        Controls.Add(web);
        Controls.Add(bar);
        AddButton("Collega addon Eugenio", InstallAddon);
        AddButton("Home", () => NavigateLocal("/"));
        AddButton("Continua a guardare", () => NavigateLocal("/continuewatching"));
        bar.Controls.Add(status);
        Shown += async (sender, e) => await Initialize();
    }
    private void AddButton(string label, Func<Task> command)
    {
        var b = new Button { AutoSize = true, Text = label, Enabled = false };
        actions.Add(b);
        b.Click += async (sender, e) => {
            b.Enabled = false;
            try { await command(); }
            catch (Exception ex) { status.Text = "Errore: " + ex.Message; }
            finally { b.Enabled = true; }
        };
        bar.Controls.Add(b);
    }
    private static bool IsLocal(string url)
    {
        return Uri.TryCreate(url, UriKind.Absolute, out var u) &&
            u.Scheme == "https" && u.Host == "helloview-app.test" &&
            u.IsDefaultPort && u.UserInfo.Length == 0;
    }
    private static bool IsExternalPage(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) ||
            u.Scheme != "https" || u.Host != ExternalHost || !u.IsDefaultPort ||
            u.UserInfo.Length != 0 || u.Fragment.Length != 0) return false;
        // Only the ordinary movie/episode page link from the installed addon.
        // No HLS, proxy, alternative domains, arbitrary navigation or bypass.
        return Regex.IsMatch(u.AbsolutePath,
            @"^/(?:movie/(?:tt[0-9]{7,16}|[1-9][0-9]{0,15})|tv/(?:tt[0-9]{7,16}|[1-9][0-9]{0,15})/(?:0|[1-9][0-9]{0,5})/[1-9][0-9]{0,5})/?$",
            RegexOptions.CultureInvariant);
    }
    private static string PageKey(string url)
    {
        var u = new Uri(url);
        return u.GetLeftPart(UriPartial.Authority) + u.AbsolutePath.TrimEnd('/');
    }
    private async Task Initialize()
    {
        try {
            if (!File.Exists(Path.Combine(root, "index.html")))
                throw new FileNotFoundException("Estrarre l'intero ZIP, inclusa la cartella web.");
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
                if (e.Uri != "about:blank" && !IsLocal(e.Uri) && !IsExternalPage(e.Uri)) e.Cancel = true;
            };
            // Prevent the selected remote iframe from silently changing to a
            // different title. Respect site-provided embedding restrictions.
            core.FrameCreated += (_, e) => {
                string pinnedPage = null;
                e.Frame.NavigationStarting += (sender, args) => {
                    if (args.Uri == "about:blank") return;
                    if (IsExternalPage(args.Uri)) {
                        var key = PageKey(args.Uri);
                        if (pinnedPage == null) pinnedPage = key;
                        else if (pinnedPage != key) args.Cancel = true;
                    } else if (pinnedPage != null) args.Cancel = true;
                };
            };
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (_, e) => e.Cancel = true;
            core.ContainsFullScreenElementChanged += (_, e) => {
                bool full = core.ContainsFullScreenElement;
                bar.Visible = !full;
                FormBorderStyle = full ? FormBorderStyle.None : FormBorderStyle.Sizable;
                WindowState = full ? FormWindowState.Maximized : FormWindowState.Normal;
            };
            core.Navigate(LocalOrigin + "/index.html#/");
            await WaitFor(async () => await core.ExecuteScriptAsync("Boolean(window.core && window.helloViewConnectAddon)") == "true", 50, "Stremio Core non inizializzato");
            status.Text = "Seleziona un film o episodio attraverso l'addon";
            foreach (var b in actions) b.Enabled = true;
#if DEBUG
            if (startupCheck) {
                // Local rendering/initialization and URL validation only.
                // No provider navigation, no film/episode playback or account access.
                if (IsExternalPage("https://vixsrc.to.evil.invalid/movie/9999999999999999") ||
                    IsExternalPage("http://vixsrc.to/movie/9999999999999999") ||
                    !IsExternalPage("https://vixsrc.to/tv/9999999999999999/0/1?lang=it"))
                    throw new Exception("URL guard failed");
                Console.WriteLine("HELLOVIEW42_STARTUP_CHECK_PASS");
                Environment.ExitCode = 0;
                Close();
            }
#endif
        } catch (Exception ex) {
            status.Text = ex.Message; Environment.ExitCode = 1;
            if (startupCheck) { Console.WriteLine("HELLOVIEW42_STARTUP_CHECK_FAIL " + ex.Message); Close(); }
            else MessageBox.Show(this, ex.Message, "Avvio HelloView", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
    private async Task WaitFor(Func<Task<bool>> condition, int seconds, string error)
    {
        var until = DateTime.UtcNow.AddSeconds(seconds);
        do { if (await condition()) return; await Task.Delay(350); } while (DateTime.UtcNow < until);
        throw new TimeoutException(error);
    }
    private async Task NavigateLocal(string path)
    {
        if (!IsLocal(web.Source.AbsoluteUri) || (path != "/" && path != "/continuewatching"))
            throw new InvalidOperationException("Rotta locale inattesa");
        await web.CoreWebView2.ExecuteScriptAsync("location.hash=" + json.Serialize("#" + path));
    }
    private async Task InstallAddon()
    {
        if (!IsLocal(web.Source.AbsoluteUri)) throw new InvalidOperationException("Origine locale inattesa");
        status.Text = "Collegamento addon...";
        await web.CoreWebView2.ExecuteScriptAsync("window.__hvConnectStatus='pending'; window.helloViewConnectAddon().then(x=>window.__hvConnectStatus=x,()=>window.__hvConnectStatus='error'); true");
        string result = null;
        await WaitFor(async () => {
            result = json.Deserialize<string>(await web.CoreWebView2.ExecuteScriptAsync("window.__hvConnectStatus"));
            return result != "pending";
        }, 35, "Manifest non raggiungibile");
        status.Text = result == "already" ? "Addon già collegato" :
            result == "connected" ? "Addon collegato — seleziona un titolo" :
            "Manifest non raggiungibile: controlla l'addon in Stremio";
    }
}
