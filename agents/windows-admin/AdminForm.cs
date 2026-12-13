using System.Diagnostics;

namespace No1Admin;

public sealed class AdminForm : Form
{
    private readonly ErpApi _api = new();
    private readonly LocalAgentHub _lanErp = new();
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 5000 };

    private readonly TextBox _server = new() { Text = "http://45.146.241.163:3000", Width = 260 };
    private readonly TextBox _user = new() { Width = 120 };
    private readonly TextBox _pass = new() { UseSystemPasswordChar = true, Width = 120 };
    private readonly TextBox _guest = new() { Text = "مهمان", Width = 120 };
    private readonly NumericUpDown _minutes = new() { Minimum = 5, Maximum = 600, Value = 60, Width = 70 };
    private readonly Label _status = new() { Dock = DockStyle.Fill, ForeColor = Color.Gainsboro, TextAlign = ContentAlignment.MiddleLeft };
    private readonly Label _counts = new() { AutoSize = true, Font = new Font("Segoe UI", 10, FontStyle.Bold) };
    private readonly Label _pcSummary = new() { AutoSize = true, ForeColor = Color.Silver };
    private readonly Label _tvSummary = new() { AutoSize = true, ForeColor = Color.Silver };
    private readonly Label _dashSummary = new() { AutoSize = true, ForeColor = Color.Silver };
    private readonly Label _scanSummary = new() { AutoSize = true, ForeColor = Color.Silver };
    private readonly Label _userLabel = new() { AutoSize = true, ForeColor = Color.Silver };

    private readonly FlowLayoutPanel _dashCards = NewCardHost();
    private readonly FlowLayoutPanel _pcCards = NewCardHost();
    private readonly FlowLayoutPanel _tvCards = NewCardHost();
    private readonly ListView _scanList = new()
    {
        Dock = DockStyle.Fill,
        View = View.Details,
        FullRowSelect = true,
        GridLines = true,
        BackColor = Color.FromArgb(22, 12, 16),
        ForeColor = Color.WhiteSmoke,
        BorderStyle = BorderStyle.None
    };
    private readonly ListView _wifiList = new();

    private readonly TabControl _tabs = new() { Dock = DockStyle.Fill };
    private readonly CheckBox _auto = new() { Text = "Auto refresh ERP 5s", Checked = true, AutoSize = true };
    private readonly Button _scanBtn = new();
    private readonly Button _deployBtn = new();
    private readonly Button _loginBtn = new();
    private readonly Button _logoutBtn = new();
    private readonly Button _openAllBtn = new();
    private readonly Button _closeAllBtn = new();
    private readonly TextBox _remoteUser = new() { Text = "Administrator", Width = 120 };
    private readonly TextBox _remotePass = new() { UseSystemPasswordChar = true, Width = 120 };

    private bool _busy;
    private bool _scanning;
    private bool _deploying;
    private CancellationTokenSource? _scanCts;
    private List<Station> _stations = [];
    private List<LanDevice> _devices = [];

    public AdminForm()
    {
        Text = "NO1 Admin";
        Width = 1320;
        Height = 860;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(14, 8, 10);
        ForeColor = Color.WhiteSmoke;
        Font = new Font("Segoe UI", 10f);

        BuildUi();
        try { _lanErp.Start(); } catch { }
        _timer.Tick += async (_, _) =>
        {
            if (!_auto.Checked || _busy) return;
            if (!string.IsNullOrEmpty(_api.SessionToken))
                await RefreshFloorAsync();
            else
                await RefreshLanDashboardAsync();
        };
        _timer.Start();
    }

    private static FlowLayoutPanel NewCardHost() => new()
    {
        Dock = DockStyle.Fill,
        AutoScroll = true,
        WrapContents = true,
        Padding = new Padding(12),
        BackColor = Color.FromArgb(14, 8, 10)
    };

    private void BuildUi()
    {
        var top = new Panel { Dock = DockStyle.Top, Height = 108, Padding = new Padding(12) };
        var title = new Label
        {
            Text = "NO1 ADMIN · Dashboard / Scan / PC / TV",
            Font = new Font("Segoe UI", 16, FontStyle.Bold),
            ForeColor = Color.FromArgb(220, 48, 48),
            AutoSize = true,
            Left = 8,
            Top = 6
        };

        var y = 44;
        Place(top, new Label { Text = "Server", AutoSize = true }, 8, y + 4);
        _server.Left = 60; _server.Top = y; top.Controls.Add(_server);
        Place(top, new Label { Text = "User", AutoSize = true }, 330, y + 4);
        _user.Left = 370; _user.Top = y; top.Controls.Add(_user);
        Place(top, new Label { Text = "Pass", AutoSize = true }, 500, y + 4);
        _pass.Left = 540; _pass.Top = y; top.Controls.Add(_pass);

        StyleBtn(_loginBtn, "Login ERP", 680, y, 100);
        StyleBtn(_logoutBtn, "Logout", 790, y, 80);
        _logoutBtn.Enabled = false;
        _loginBtn.Click += async (_, _) => await LoginAsync();
        _logoutBtn.Click += (_, _) => Logout();

        _userLabel.Left = 890;
        _userLabel.Top = y + 4;
        _userLabel.Text = "ERP: وارد نشده";
        top.Controls.Add(_userLabel);

        y = 78;
        Place(top, new Label { Text = "Min", AutoSize = true }, 8, y + 4);
        _minutes.Left = 40; _minutes.Top = y; top.Controls.Add(_minutes);
        Place(top, new Label { Text = "Guest", AutoSize = true }, 120, y + 4);
        _guest.Left = 170; _guest.Top = y; top.Controls.Add(_guest);
        _auto.Left = 310; _auto.Top = y + 4; top.Controls.Add(_auto);
        _counts.Left = 500; _counts.Top = y + 4; top.Controls.Add(_counts);

        top.Controls.Add(title);
        top.Controls.Add(_loginBtn);
        top.Controls.Add(_logoutBtn);

        // Dashboard tab — all stations open/close
        var dashTab = new TabPage("0) Dashboard") { BackColor = Color.FromArgb(14, 8, 10) };
        var dashHeader = new Panel { Dock = DockStyle.Top, Height = 48, Padding = new Padding(12, 8, 12, 0) };
        _dashSummary.Text = "بدون ERP هم کار می‌کند: Scan بزن → Open/Close روی LAN (پورت 17891).";
        _dashSummary.Left = 0;
        _dashSummary.Top = 10;
        StyleBtn(_openAllBtn, "Open همه locked", 520, 6, 150);
        StyleBtn(_closeAllBtn, "Close همه open", 680, 6, 140);
        _openAllBtn.Click += async (_, _) => await BulkSessionAsync(open: true);
        _closeAllBtn.Click += async (_, _) => await BulkSessionAsync(open: false);
        var dashRefresh = MkBtn("Refresh", 830, 6);
        dashRefresh.Click += async (_, _) =>
        {
            if (!string.IsNullOrEmpty(_api.SessionToken))
                await RefreshFloorAsync();
            else
                await RefreshLanDashboardAsync();
        };
        dashHeader.Controls.Add(_dashSummary);
        dashHeader.Controls.Add(_openAllBtn);
        dashHeader.Controls.Add(_closeAllBtn);
        dashHeader.Controls.Add(dashRefresh);
        dashTab.Controls.Add(_dashCards);
        dashTab.Controls.Add(dashHeader);

        // Scan tab
        var scanTab = new TabPage("1) Scan شبکه") { BackColor = Color.FromArgb(14, 8, 10) };
        var scanTop = new Panel { Dock = DockStyle.Top, Height = 78, Padding = new Padding(12, 8, 12, 0) };
        StyleBtn(_scanBtn, "شروع اسکن LAN", 0, 4, 150);
        _scanBtn.Click += async (_, _) => await RunScanAsync();
        var refreshErp = MkBtn("Refresh ERP", 160, 4);
        refreshErp.Click += async (_, _) => await RefreshFloorAsync();

        Place(scanTop, new Label { Text = "Admin user", AutoSize = true }, 290, 8);
        _remoteUser.Left = 370; _remoteUser.Top = 4; scanTop.Controls.Add(_remoteUser);
        Place(scanTop, new Label { Text = "Pass", AutoSize = true }, 500, 8);
        _remotePass.Left = 540; _remotePass.Top = 4; scanTop.Controls.Add(_remotePass);

        StyleBtn(_deployBtn, "Register در ERP", 680, 4, 150);
        _deployBtn.Click += async (_, _) => await RegisterSelectedAsync();
        var shareBtn = MkBtn("لینک نصب آسان", 840, 4);
        shareBtn.Width = 150;
        shareBtn.Click += (_, _) =>
        {
            var url = "http://10.10.10.5:8080/";
            Clipboard.SetText(url);
            Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
            MessageBox.Show(
                "روی سیستم مقصد:\nhttp://10.10.10.5:8080/\n\nآپدیت: Update-NO1.bat\nنصب اول: Install-NO1.bat\n(Run as Administrator)",
                "نصب آسان", MessageBoxButtons.OK, MessageBoxIcon.Information);
        };

        var openLanBtn = MkBtn("Open LAN", 1000, 4);
        openLanBtn.Width = 90;
        openLanBtn.Click += async (_, _) => await ScanLanSessionAsync(open: true);
        var closeLanBtn = MkBtn("Close LAN", 1095, 4);
        closeLanBtn.Width = 90;
        closeLanBtn.Click += async (_, _) => await ScanLanSessionAsync(open: false);
        var actBtn = MkBtn("Activate", 1190, 4);
        actBtn.Width = 90;
        actBtn.Click += async (_, _) => await ScanActivateAsync();

        _scanSummary.Left = 0; _scanSummary.Top = 42;
        _scanSummary.Text = "Scan → Version را ببین → Open/Close LAN یا Activate · آپدیت: http://10.10.10.5:8080/Update-NO1.bat";
        scanTop.Controls.Add(_scanBtn);
        scanTop.Controls.Add(refreshErp);
        scanTop.Controls.Add(_deployBtn);
        scanTop.Controls.Add(shareBtn);
        scanTop.Controls.Add(openLanBtn);
        scanTop.Controls.Add(closeLanBtn);
        scanTop.Controls.Add(actBtn);
        scanTop.Controls.Add(_scanSummary);

        _scanList.Columns.Add("IP", 110);
        _scanList.Columns.Add("Name", 130);
        _scanList.Columns.Add("Type", 60);
        _scanList.Columns.Add("Link", 70);
        _scanList.Columns.Add("Launcher", 70);
        _scanList.Columns.Add("Ver", 50);
        _scanList.Columns.Add("Station", 90);
        _scanList.Columns.Add("State", 70);
        _scanList.Columns.Add("Note", 280);
        _scanList.MultiSelect = true;
        _scanList.CheckBoxes = true;
        scanTab.Controls.Add(_scanList);
        scanTab.Controls.Add(scanTop);

        // WiFi tab
        var wifiTab = new TabPage("WiFi") { BackColor = Color.FromArgb(14, 8, 10) };
        var wifiTop = new Panel { Dock = DockStyle.Top, Height = 44, Padding = new Padding(12, 8, 12, 0) };
        var wifiBtn = MkBtn("اسکن WiFi", 0, 4);
        var wifiHint = new Label
        {
            AutoSize = true,
            Left = 130,
            Top = 10,
            ForeColor = Color.Silver,
            Text = "SSIDهای اطراف + دستگاه‌های WiFi روی همین LAN"
        };
        wifiBtn.Click += (_, _) => RefreshWifiTab();
        wifiTop.Controls.Add(wifiBtn);
        wifiTop.Controls.Add(wifiHint);
        _wifiList.Dock = DockStyle.Fill;
        _wifiList.View = View.Details;
        _wifiList.FullRowSelect = true;
        _wifiList.GridLines = true;
        _wifiList.BackColor = Color.FromArgb(22, 12, 16);
        _wifiList.ForeColor = Color.WhiteSmoke;
        _wifiList.BorderStyle = BorderStyle.None;
        _wifiList.Columns.Add("SSID / Device", 220);
        _wifiList.Columns.Add("Kind", 90);
        _wifiList.Columns.Add("IP", 120);
        _wifiList.Columns.Add("Signal/Link", 120);
        _wifiList.Columns.Add("Info", 360);
        wifiTab.Controls.Add(_wifiList);
        wifiTab.Controls.Add(wifiTop);

        // PC tab
        var pcTab = new TabPage("2) PC") { BackColor = Color.FromArgb(14, 8, 10) };
        var pcHeader = new Panel { Dock = DockStyle.Top, Height = 36, Padding = new Padding(12, 8, 12, 0) };
        _pcSummary.Text = "بعد از Login ERP، PCهای ثبت‌شده اینجا می‌آیند.";
        pcHeader.Controls.Add(_pcSummary);
        pcTab.Controls.Add(_pcCards);
        pcTab.Controls.Add(pcHeader);

        // TV tab
        var tvTab = new TabPage("3) TV") { BackColor = Color.FromArgb(14, 8, 10) };
        var tvHeader = new Panel { Dock = DockStyle.Top, Height = 36, Padding = new Padding(12, 8, 12, 0) };
        _tvSummary.Text = "TV / PS5های ثبت‌شده در ERP";
        tvHeader.Controls.Add(_tvSummary);
        tvTab.Controls.Add(_tvCards);
        tvTab.Controls.Add(tvHeader);

        _tabs.DrawMode = TabDrawMode.OwnerDrawFixed;
        _tabs.DrawItem += DrawTab;
        _tabs.SizeMode = TabSizeMode.Fixed;
        _tabs.ItemSize = new Size(140, 32);
        _tabs.TabPages.Add(dashTab);
        _tabs.TabPages.Add(scanTab);
        _tabs.TabPages.Add(wifiTab);
        _tabs.TabPages.Add(pcTab);
        _tabs.TabPages.Add(tvTab);

        var bottom = new Panel { Dock = DockStyle.Bottom, Height = 34, Padding = new Padding(12, 6, 12, 6) };
        bottom.Controls.Add(_status);
        _status.Text = "آماده · اول Scan شبکه را بزن.";

        Controls.Add(_tabs);
        Controls.Add(bottom);
        Controls.Add(top);
    }

    private static void Place(Control parent, Control c, int left, int top)
    {
        c.Left = left; c.Top = top; parent.Controls.Add(c);
    }

    private static void StyleBtn(Button b, string text, int left, int top, int width)
    {
        b.Text = text;
        b.Left = left;
        b.Top = top;
        b.Width = width;
        b.Height = 30;
        b.FlatStyle = FlatStyle.Flat;
        b.BackColor = Color.FromArgb(185, 28, 28);
        b.ForeColor = Color.White;
    }

    private static Button MkBtn(string text, int left, int top) => new()
    {
        Text = text,
        Left = left,
        Top = top,
        Width = 110,
        Height = 30,
        FlatStyle = FlatStyle.Flat,
        BackColor = Color.FromArgb(40, 22, 28),
        ForeColor = Color.White
    };

    private void DrawTab(object? sender, DrawItemEventArgs e)
    {
        var tab = _tabs.TabPages[e.Index];
        var selected = e.Index == _tabs.SelectedIndex;
        var bg = selected ? Color.FromArgb(185, 28, 28) : Color.FromArgb(30, 16, 20);
        using var brush = new SolidBrush(bg);
        e.Graphics.FillRectangle(brush, e.Bounds);
        TextRenderer.DrawText(
            e.Graphics,
            tab.Text,
            Font,
            e.Bounds,
            Color.White,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
    }

    private async Task LoginAsync()
    {
        if (_busy) return;
        _busy = true;
        try
        {
            _api.BaseUrl = _server.Text.Trim();
            var user = await _api.LoginAsync(_user.Text.Trim().ToLowerInvariant(), _pass.Text);
            _pass.Text = "";
            _loginBtn.Enabled = false;
            _logoutBtn.Enabled = true;
            _userLabel.Text = $"ERP: {user.Username} · {user.RoleNameFa}";
            _status.Text = "ورود موفق.";
            await RefreshFloorAsync();
            _tabs.SelectedIndex = 0;
            _timer.Start();
            RematchScan();
        }
        catch (Exception ex)
        {
            _status.Text = "خطای ورود: " + ex.Message;
            MessageBox.Show(ex.Message, "NO1 Admin", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            _busy = false;
        }
    }

    private void Logout()
    {
        _timer.Stop();
        _api.SetToken(null);
        _stations = [];
        _loginBtn.Enabled = true;
        _logoutBtn.Enabled = false;
        _userLabel.Text = "ERP: وارد نشده";
        _dashCards.Controls.Clear();
        _pcCards.Controls.Clear();
        _tvCards.Controls.Clear();
        _counts.Text = "";
        _dashSummary.Text = "بعد از Login ERP همه سیستم‌ها (PC + TV) اینجا می‌آیند — Open / Pause / Close.";
        RematchScan();
        _status.Text = "از ERP خارج شدید. اسکن LAN هنوز کار می‌کند.";
    }

    private async Task RunScanAsync()
    {
        if (_scanning) return;
        _scanning = true;
        _scanBtn.Enabled = false;
        _scanBtn.Text = "Scanning...";
        _scanCts?.Cancel();
        _scanCts = new CancellationTokenSource();
        var progress = new Progress<string>(msg =>
        {
            _scanSummary.Text = msg;
            _status.Text = msg;
        });

        try
        {
            var devices = await NetworkScanner.ScanAsync(progress, _scanCts.Token);
            NetworkScanner.MatchStations(devices, _stations);
            _devices = devices;
            RenderScan(devices);
            RefreshWifiTab();
            var tvCount = devices.Count(d => d.Kind == "tv");
            var launcherCount = devices.Count(d => d.HasLauncher);
            _tabs.TabPages[1].Text = $"1) Scan شبکه ({devices.Count})";
            _scanSummary.Text =
                $"پیدا شد: {devices.Count} دستگاه · Launcher {launcherCount} · TV {tvCount} · Admin مشخص با ★";
            _status.Text = _scanSummary.Text;
            await RefreshLanDashboardAsync();
            _tabs.SelectedIndex = 0;
        }
        catch (OperationCanceledException)
        {
            _status.Text = "اسکن لغو شد.";
        }
        catch (Exception ex)
        {
            _status.Text = "خطای اسکن: " + ex.Message;
        }
        finally
        {
            _scanning = false;
            _scanBtn.Enabled = true;
            _scanBtn.Text = "شروع اسکن LAN";
        }
    }

    private void OpenLocalInstallShare()
    {
        try
        {
            var pkg = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                "no1Luncher",
                "NO1-Install");
            Directory.CreateDirectory(pkg);

            // Ensure package files exist.
            var src = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                "no1Luncher",
                "bin",
                "Release",
                "net11.0-windows");
            foreach (var name in new[]
                     {
                         "No1Launcher.exe", "No1Launcher.dll",
                         "No1Launcher.deps.json", "No1Launcher.runtimeconfig.json"
                     })
            {
                var from = Path.Combine(src, name);
                if (File.Exists(from))
                    File.Copy(from, Path.Combine(pkg, name), true);
            }

            var bat = Path.Combine(pkg, "start-launcher.bat");
            if (!File.Exists(bat))
            {
                File.WriteAllText(bat,
                    "@echo off\r\ncd /d \"%~dp0\"\r\nstart \"\" \"%~dp0No1Launcher.exe\"\r\n");
            }

            var ip = NetworkScanner.LocalSubnets()
                .Select(s => s.Ip.ToString())
                .FirstOrDefault(x => x.StartsWith("10."))
                ?? NetworkScanner.LocalSubnets().FirstOrDefault().Ip?.ToString()
                ?? "THIS-PC";

            var unc = $@"\\{ip}\NO1-Install";
            Clipboard.SetText(unc);
            Process.Start(new ProcessStartInfo
            {
                FileName = "explorer.exe",
                Arguments = pkg,
                UseShellExecute = true
            });
            MessageBox.Show(
                "پوشه نصب روی همین PC آماده است.\n\n" +
                "روی سیستم‌های دیگر در Run یا Explorer این آدرس را باز کنید:\n" +
                unc + "\n\n" +
                "(کپی شد در Clipboard)\n\n" +
                "بعد محتویات را در C:\\NO1 کپی کنید.\n" +
                "ارسال مستقیم فقط وقتی کار می‌کند که یوزر/رمز Admin همان PC مقصد را بلد باشید.",
                "اشتراک شبکه",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information);
            _status.Text = "Share path: " + unc;
            _scanSummary.Text = _status.Text;
        }
        catch (Exception ex)
        {
            MessageBox.Show(ex.Message, "NO1 Share", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private async Task DeploySelectedAsync()
    {
        if (_deploying) return;

        var ips = _scanList.CheckedItems.Cast<ListViewItem>().Select(i => i.Text).Distinct().ToList();
        if (ips.Count == 0)
            ips = _scanList.SelectedItems.Cast<ListViewItem>().Select(i => i.Text).Distinct().ToList();

        // Never deploy to self LAN IPs accidentally without confirm — still allow, but filter empty.
        ips = ips.Where(ip => !string.IsNullOrWhiteSpace(ip)).ToList();
        if (ips.Count == 0)
        {
            MessageBox.Show("اول از لیست اسکن چند سیستم را تیک بزن یا Select کن.", "NO1 Deploy",
                MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        if (string.IsNullOrWhiteSpace(_remotePass.Text))
        {
            MessageBox.Show("رمز Admin ویندوز سیستم مقصد را وارد کن.\nFile Sharing / Admin share (C$) باید روشن باشد.",
                "NO1 Deploy", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        var confirm = MessageBox.Show(
            $"لانچر به {ips.Count} سیستم فرستاده می‌شود:\n{string.Join(", ", ips)}\n\nمسیر مقصد: C:\\NO1\nبعداً station.json مخصوص هر PC از ERP لازم است.",
            "ارسال لانچر",
            MessageBoxButtons.OKCancel,
            MessageBoxIcon.Question);
        if (confirm != DialogResult.OK) return;

        _deploying = true;
        _deployBtn.Enabled = false;
        try
        {
            string packageDir;
            try
            {
                packageDir = LanDeploy.PreparePackage();
            }
            catch (Exception ex)
            {
                MessageBox.Show("ساخت پکیج لانچر شکست خورد:\n" + ex.Message, "NO1 Deploy",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            var user = _remoteUser.Text.Trim();
            var pass = _remotePass.Text;
            var ok = 0;
            var fail = 0;
            var lines = new List<string>();

            foreach (var ip in ips)
            {
                // skip our own addresses
                if (NetworkScanner.LocalSubnets().Any(s => s.Ip.ToString() == ip))
                {
                    lines.Add($"{ip}: skipped (this PC)");
                    continue;
                }

                _status.Text = $"ارسال به {ip} ...";
                _scanSummary.Text = _status.Text;
                var progress = new Progress<string>(msg =>
                {
                    _status.Text = msg;
                    _scanSummary.Text = msg;
                });
                var result = await LanDeploy.DeployAsync(ip, user, pass, packageDir, progress: progress);
                lines.Add($"{result.Ip}: {(result.Ok ? "OK" : "FAIL")} — {result.Message}");
                if (result.Ok) ok++; else fail++;

                // update note column if row exists
                foreach (ListViewItem item in _scanList.Items)
                {
                    if (!string.Equals(item.Text, ip, StringComparison.OrdinalIgnoreCase)) continue;
                    item.SubItems[8].Text = result.Ok ? @"ارسال شد → C:\NO1" : ("ارسال ناموفق: " + result.Message);
                    item.ForeColor = result.Ok ? Color.FromArgb(120, 220, 140) : Color.FromArgb(255, 140, 140);
                }
            }

            _status.Text = $"Deploy تمام شد · OK {ok} / FAIL {fail}";
            _scanSummary.Text = _status.Text;
            MessageBox.Show(string.Join("\n", lines), "نتیجه ارسال", MessageBoxButtons.OK,
                fail == 0 ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
        }
        finally
        {
            _deploying = false;
            _deployBtn.Enabled = true;
        }
    }

    private void RematchScan()
    {
        if (_devices.Count == 0) return;
        NetworkScanner.MatchStations(_devices, _stations);
        // Refresh launcher version/lock live so dashboard is not stale after Update.
        _ = RefreshScanLauncherInfoAsync();
        RenderScan(_devices);
    }

    private async Task RefreshScanLauncherInfoAsync()
    {
        var targets = _devices.Where(d => d.HasLauncher || d.Kind is "pc" or "admin").ToList();
        await Parallel.ForEachAsync(targets, new ParallelOptions { MaxDegreeOfParallelism = 16 }, async (d, ct) =>
        {
            try
            {
                var st = await LanControl.ProbeAsync(d.Ip, ct);
                if (st is null) return;
                d.HasLauncher = true;
                d.LauncherVersion = st.Version ?? d.LauncherVersion;
                d.LanControl = st.LanControl || (st.Version?.StartsWith("2") ?? false);
                d.LauncherLocked = st.Locked ||
                    string.Equals(st.FloorState, "locked", StringComparison.OrdinalIgnoreCase);
                if (string.Equals(st.FloorState, "open", StringComparison.OrdinalIgnoreCase))
                    d.LauncherLocked = false;
                if (!string.IsNullOrWhiteSpace(st.StationCode))
                    d.LauncherStation = st.StationCode!;
            }
            catch { }
        });
        if (IsHandleCreated && !IsDisposed)
            BeginInvoke(() => RenderScan(_devices));
    }

    private void RenderScan(List<LanDevice> devices)
    {
        _scanList.BeginUpdate();
        _scanList.Items.Clear();

        var admin = devices.FirstOrDefault(d => d.IsAdminPc);
        if (admin != null)
        {
            _scanSummary.Text =
                $"★ ADMIN این سیستم: {admin.Ip}  /  {Environment.MachineName}  /  Launcher={(admin.HasLauncher ? "ON" : "OFF")}";
        }

        // Admin first, then TVs, then launchers, then others
        foreach (var d in devices
                     .OrderByDescending(x => x.IsAdminPc)
                     .ThenByDescending(x => x.Kind == "tv")
                     .ThenByDescending(x => x.HasLauncher)
                     .ThenBy(x => x.Ip))
        {
            var launcher = d.HasLauncher ? (d.LauncherConfigured ? "YES/OK" : "YES") : "-";
            var ver = d.HasLauncher
                ? (string.IsNullOrWhiteSpace(d.LauncherVersion) ? "1?" : d.LauncherVersion)
                : "-";
            var state = !d.HasLauncher ? "-" : (d.LauncherLocked ? "LOCKED" : "OPEN");
            var station = !string.IsNullOrWhiteSpace(d.LauncherStation) ? d.LauncherStation :
                (!string.IsNullOrWhiteSpace(d.MatchedStation) ? d.MatchedStation : "-");
            var kind = d.Kind.ToUpperInvariant();
            var link = d.IsAdminPc ? "ADMIN" : (d.OnWifi ? "WiFi" : (d.Kind == "tv" ? "LAN/WiFi" : "-"));
            string note;
            if (d.IsAdminPc)
            {
                note = d.HasLauncher
                    ? "★ ADMIN / این کامپیوتر — لانچر روشن است"
                    : "★ ADMIN / این کامپیوتر — لانچر خاموش است";
            }
            else if (d.Kind == "tv")
            {
                note = d.OnWifi
                    ? $"TV روی WiFi پیدا شد ({d.FriendlyName})"
                    : $"TV پیدا شد ({d.FriendlyName})";
            }
            else if (!d.HasLauncher)
            {
                note = "لانچر ندارد";
            }
            else if (string.IsNullOrWhiteSpace(d.LauncherVersion) || d.LauncherVersion.StartsWith("1"))
            {
                note = "نسخه قدیمی — Update-NO1.bat بزن";
            }
            else if (d.LanControl || d.LauncherVersion.StartsWith("2"))
            {
                note = d.LauncherLocked
                    ? "v2 آماده · از Scan → Open LAN بزن"
                    : "v2 باز است · Close LAN برای قفل";
            }
            else if (d.LauncherConfigured)
            {
                note = "لانچر فعال و به ERP وصل است";
            }
            else
            {
                note = "لانچر نصب شده — تیک بزن و Register را بزن";
            }

            var ipText = d.IsAdminPc ? $"★ {d.Ip}" : d.Ip;
            var hostText = !string.IsNullOrWhiteSpace(d.FriendlyName)
                ? d.FriendlyName
                : (string.IsNullOrWhiteSpace(d.Hostname) ? "-" : d.Hostname);
            if (d.IsAdminPc && !hostText.Contains("ADMIN", StringComparison.OrdinalIgnoreCase))
                hostText += " [ADMIN]";

            var item = new ListViewItem(ipText);
            item.Tag = d.Ip;
            item.SubItems.Add(hostText);
            item.SubItems.Add(kind);
            item.SubItems.Add(link);
            item.SubItems.Add(launcher);
            item.SubItems.Add(ver);
            item.SubItems.Add(string.IsNullOrWhiteSpace(station) ? "-" : station);
            item.SubItems.Add(state);
            item.SubItems.Add(note);
            if (d.IsAdminPc)
                item.ForeColor = Color.FromArgb(120, 180, 255);
            else if (d.Kind == "tv")
                item.ForeColor = Color.FromArgb(190, 140, 255);
            else if (d.HasLauncher && d.LauncherConfigured)
                item.ForeColor = Color.FromArgb(120, 220, 140);
            else if (d.HasLauncher)
                item.ForeColor = Color.FromArgb(255, 200, 80);
            _scanList.Items.Add(item);
        }
        _scanList.EndUpdate();
    }

    private void RefreshWifiTab()
    {
        _wifiList.BeginUpdate();
        _wifiList.Items.Clear();

        var ssids = NetworkScanner.ListWifiNetworks();
        if (ssids.Count == 0)
        {
            var item = new ListViewItem("(این PC کارت WiFi ندارد)");
            item.SubItems.Add("info");
            item.SubItems.Add("-");
            item.SubItems.Add("-");
            item.SubItems.Add("SSID اطراف از اینجا قابل اسکن نیست؛ دستگاه‌های WiFi روی LAN پایین لیست می‌شوند");
            item.ForeColor = Color.Silver;
            _wifiList.Items.Add(item);
        }
        else
        {
            foreach (var w in ssids)
            {
                var item = new ListViewItem(string.IsNullOrWhiteSpace(w.Ssid) ? "(hidden SSID)" : w.Ssid);
                item.SubItems.Add("SSID");
                item.SubItems.Add("-");
                item.SubItems.Add(w.Signal);
                item.SubItems.Add($"{w.Radio} · {w.Security}");
                item.ForeColor = Color.FromArgb(120, 200, 255);
                _wifiList.Items.Add(item);
            }
        }

        foreach (var d in _devices.Where(x => x.Kind == "tv" || x.OnWifi)
                     .OrderByDescending(x => x.Kind == "tv").ThenBy(x => x.Ip))
        {
            var item = new ListViewItem(string.IsNullOrWhiteSpace(d.FriendlyName) ? (d.Hostname ?? d.Ip) : d.FriendlyName);
            item.SubItems.Add(d.Kind.ToUpperInvariant());
            item.SubItems.Add(d.Ip);
            item.SubItems.Add(d.OnWifi ? "WiFi client" : "wired/unknown");
            item.SubItems.Add(d.HasLauncher ? "NO1 launcher visible" : "Cast/Android TV detected on LAN");
            item.ForeColor = Color.FromArgb(190, 140, 255);
            _wifiList.Items.Add(item);
        }

        _wifiList.EndUpdate();
        _tabs.TabPages[2].Text = $"WiFi ({ssids.Count}+{_devices.Count(d => d.Kind == "tv")})";
    }

    private List<string> SelectedScanIps()
    {
        static string CleanIp(ListViewItem i)
        {
            if (i.Tag is string tag && !string.IsNullOrWhiteSpace(tag)) return tag;
            return i.Text.Replace("★", "").Trim();
        }

        var ips = _scanList.CheckedItems.Cast<ListViewItem>().Select(CleanIp).Distinct().ToList();
        if (ips.Count == 0)
            ips = _scanList.SelectedItems.Cast<ListViewItem>().Select(CleanIp).Distinct().ToList();
        return ips;
    }

    private async Task ScanLanSessionAsync(bool open)
    {
        var ips = SelectedScanIps();
        if (ips.Count == 0)
        {
            MessageBox.Show("از لیست Scan سیستم را تیک بزن یا Select کن.", "LAN",
                MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        var lines = new List<string>();
        foreach (var ip in ips)
        {
            var d = _devices.FirstOrDefault(x => x.Ip == ip) ?? new LanDevice { Ip = ip, HasLauncher = true };
            try
            {
                if (open) await OpenDeviceAsync(d);
                else await CloseDeviceAsync(d);
                d.LauncherLocked = !open;
                lines.Add($"{ip}: OK {(open ? "OPEN" : "CLOSE")}");
            }
            catch (Exception ex)
            {
                lines.Add($"{ip}: {ex.Message}");
            }
        }

        await RefreshLanDashboardAsync();
        RematchScan();
        _status.Text = string.Join(" · ", lines);
        MessageBox.Show(string.Join("\n", lines), open ? "Open LAN" : "Close LAN",
            MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private async Task ScanActivateAsync()
    {
        var ips = SelectedScanIps();
        if (ips.Count == 0)
        {
            MessageBox.Show("سیستم را Select کن.", "Activate", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        var lines = new List<string>();
        foreach (var ip in ips)
        {
            try
            {
                await LanControl.ActivateAsync(ip);
                var st = await LanControl.ProbeAsync(ip);
                lines.Add($"{ip}: active v{st?.Version ?? "?"} · {(st?.Locked == false ? "OPEN" : "LOCKED")}");
            }
            catch (Exception ex)
            {
                lines.Add($"{ip}: {ex.Message}");
            }
        }

        _status.Text = string.Join(" · ", lines);
        MessageBox.Show(string.Join("\n", lines), "Activate", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private async Task RegisterSelectedAsync()
    {
        if (string.IsNullOrEmpty(_api.SessionToken))
        {
            MessageBox.Show("اول Login ERP را بزن.", "Register", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        static string CleanIp(ListViewItem i)
        {
            if (i.Tag is string tag && !string.IsNullOrWhiteSpace(tag)) return tag;
            return i.Text.Replace("★", "").Trim();
        }

        var ips = _scanList.CheckedItems.Cast<ListViewItem>().Select(CleanIp).Distinct().ToList();
        if (ips.Count == 0)
            ips = _scanList.SelectedItems.Cast<ListViewItem>().Select(CleanIp).Distinct().ToList();
        if (ips.Count == 0)
        {
            MessageBox.Show("سیستم‌هایی که لانچر دارند را تیک بزن.", "Register", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        var ok = 0;
        var lines = new List<string>();
        foreach (var ip in ips)
        {
            var dev = _devices.FirstOrDefault(d => d.Ip == ip);
            if (dev is null || !dev.HasLauncher)
            {
                lines.Add($"{ip}: لانچر پیدا نشد");
                continue;
            }

            try
            {
                _status.Text = $"Register {ip}...";
                var code = string.IsNullOrWhiteSpace(dev.LauncherStation)
                    ? ("pc-" + new string((dev.Hostname ?? ip).ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray()))
                    : dev.LauncherStation.Trim().ToLowerInvariant();
                if (code.Length > 32) code = code[..32];
                if (code.Length < 3) code = "pc-" + ip.Replace(".", "");

                CreatedStation created;
                try
                {
                    created = await _api.CreateStationAsync(code, dev.Hostname is { Length: > 0 } ? dev.Hostname : code, "pc");
                }
                catch (Exception ex) when (ex.Message.Contains("قبلاً") || ex.Message.Contains("unique", StringComparison.OrdinalIgnoreCase) || ex.Message.Contains("409"))
                {
                    // already exists — still try push with re-download package is hard; ask user to use new code
                    lines.Add($"{ip}: station {code} already in ERP — choose another code manually");
                    continue;
                }

                if (string.IsNullOrWhiteSpace(created.AgentToken))
                {
                    lines.Add($"{ip}: ERP token missing");
                    continue;
                }

                await _api.PushLauncherConfigAsync(ip, new StationPushConfig
                {
                    Server = _server.Text.Trim(),
                    StationCode = created.Code,
                    Token = created.AgentToken!,
                    StaffPin = "919763"
                });

                ok++;
                lines.Add($"{ip}: OK as {created.Code}");
            }
            catch (Exception ex)
            {
                lines.Add($"{ip}: FAIL {ex.Message}");
            }
        }

        await RefreshFloorAsync();
        await RunScanAsync();
        _status.Text = $"Register done · OK {ok}";
        MessageBox.Show(string.Join("\n", lines), "Register", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private async Task BulkSessionAsync(bool open)
    {
        var controllable = ControllableDevices().ToList();
        if (controllable.Count == 0)
        {
            MessageBox.Show(
                "سیستم قابل کنترل روی LAN پیدا نشد.\nاول Scan بزن و مطمئن شو لانچر جدید روی PC/TV روشن است.",
                "Dashboard", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        List<LanDevice> targets;
        string verb;
        if (open)
        {
            targets = controllable.Where(d => d.LauncherLocked).ToList();
            verb = "Open";
        }
        else
        {
            targets = controllable.Where(d => !d.LauncherLocked).ToList();
            verb = "Close";
        }

        if (targets.Count == 0)
        {
            _status.Text = open ? "سیستم locked برای Open نیست." : "سیستم open برای Close نیست.";
            return;
        }

        var confirm = MessageBox.Show(
            $"{verb} LAN برای {targets.Count} سیستم؟\n{string.Join(", ", targets.Select(t => t.Ip))}" +
            (open ? $"\n\nGuest: {_guest.Text}\nMinutes: {_minutes.Value}" : ""),
            $"Bulk {verb}",
            MessageBoxButtons.OKCancel,
            MessageBoxIcon.Question);
        if (confirm != DialogResult.OK) return;

        var ok = 0;
        var fail = 0;
        var lines = new List<string>();
        foreach (var d in targets)
        {
            try
            {
                _status.Text = $"{verb} {d.Ip}...";
                if (open) await OpenDeviceAsync(d);
                else await CloseDeviceAsync(d);
                d.LauncherLocked = !open;
                ok++;
                lines.Add($"{d.Ip}: OK");
            }
            catch (Exception ex)
            {
                fail++;
                lines.Add($"{d.Ip}: {ex.Message}");
            }
        }

        await RefreshLanDashboardAsync();
        if (!string.IsNullOrEmpty(_api.SessionToken))
        {
            try { await RefreshFloorAsync(); } catch { }
        }
        _status.Text = $"Bulk {verb} LAN · OK {ok} / FAIL {fail}";
        if (fail > 0)
            MessageBox.Show(string.Join("\n", lines), $"Bulk {verb}", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    private IEnumerable<LanDevice> ControllableDevices() =>
        _devices.Where(d => d.HasLauncher || d.LanControl || d.Kind == "tv");

    private async Task RefreshLanDashboardAsync()
    {
        // Re-probe launcher status over LAN (no ERP).
        var list = ControllableDevices().ToList();
        foreach (var d in list)
        {
            try
            {
                var st = await LanControl.ProbeAsync(d.Ip);
                if (st is null) continue;
                d.HasLauncher = true;
                d.LanControl = st.LanControl || true;
                d.LauncherLocked = st.Locked ||
                    string.Equals(st.FloorState, "locked", StringComparison.OrdinalIgnoreCase);
                if (string.Equals(st.FloorState, "open", StringComparison.OrdinalIgnoreCase))
                    d.LauncherLocked = false;
                if (!string.IsNullOrWhiteSpace(st.StationCode))
                    d.LauncherStation = st.StationCode!;
                if (!string.IsNullOrWhiteSpace(st.Hostname))
                    d.LauncherHost = st.Hostname!;
                if (string.Equals(st.Kind, "tv", StringComparison.OrdinalIgnoreCase))
                    d.Kind = "tv";
            }
            catch { }
        }

        // Also include cast TVs that may get control after APK update (probe 17891).
        foreach (var d in _devices.Where(x => x.Kind == "tv" && !x.HasLauncher))
        {
            try
            {
                var st = await LanControl.ProbeAsync(d.Ip);
                if (st is null) continue;
                d.HasLauncher = true;
                d.LanControl = true;
                d.LauncherLocked = st.Locked;
                d.LauncherStation = st.StationCode ?? d.LauncherStation;
            }
            catch { }
        }

        list = ControllableDevices()
            .OrderByDescending(d => d.IsAdminPc)
            .ThenBy(d => d.Kind)
            .ThenBy(d => d.Ip)
            .ToList();

        var open = list.Count(d => !d.LauncherLocked);
        var locked = list.Count(d => d.LauncherLocked);
        _dashSummary.Text =
            $"LAN (بدون ERP) · {list.Count} سیستم · OPEN {open} · LOCKED {locked} · Agent {_lanErp.BaseUrl} · Guest={_guest.Text}";
        _counts.Text = $"LAN  OPEN {open}  LOCKED {locked}  TOTAL {list.Count}";
        _tabs.TabPages[0].Text = $"0) Dashboard ({list.Count})";

        _dashCards.SuspendLayout();
        _dashCards.Controls.Clear();
        if (list.Count == 0)
        {
            _dashCards.Controls.Add(new Label
            {
                Text = "لانچری روی LAN نیست. Scan بزن یا No1Launcher / TV launcher را روشن کن.",
                AutoSize = true,
                ForeColor = Color.Gray,
                Margin = new Padding(12)
            });
        }
        else
        {
            foreach (var d in list)
                _dashCards.Controls.Add(MakeLanCard(d));
        }
        _dashCards.ResumeLayout();
        _status.Text = _dashSummary.Text;
    }

    private Control MakeLanCard(LanDevice d)
    {
        var locked = d.LauncherLocked;
        var color = locked ? Color.FromArgb(180, 50, 50) : Color.FromArgb(34, 160, 90);
        var state = locked ? "LOCKED" : "OPEN";
        var kind = d.Kind.Equals("tv", StringComparison.OrdinalIgnoreCase) ? "TV" :
            (d.IsAdminPc ? "ADMIN" : "PC");

        var card = new Panel
        {
            Width = 380,
            Height = 168,
            Margin = new Padding(8),
            BackColor = Color.FromArgb(22, 12, 16)
        };
        card.Paint += (_, e) =>
        {
            using var pen = new Pen(color, 2);
            e.Graphics.DrawRectangle(pen, 1, 1, card.Width - 3, card.Height - 3);
        };

        var code = !string.IsNullOrWhiteSpace(d.LauncherStation) ? d.LauncherStation :
            (!string.IsNullOrWhiteSpace(d.MatchedStation) ? d.MatchedStation : d.Ip);
        var title = new Label
        {
            Text = $"{code.ToUpperInvariant()}  ·  {state}  ·  {kind}",
            ForeColor = color,
            Font = new Font("Segoe UI", 11, FontStyle.Bold),
            AutoSize = true,
            Left = 10,
            Top = 10
        };
        var name = new Label
        {
            Text = string.IsNullOrWhiteSpace(d.FriendlyName) ? (d.Hostname ?? "") : d.FriendlyName,
            Left = 10,
            Top = 36,
            AutoSize = true
        };
        var meta = new Label
        {
            Text = $"IP: {d.Ip}\nLAN control · بدون نیاز به ERP\nLauncher: {(d.HasLauncher ? "ON" : "-")}",
            Left = 10,
            Top = 58,
            Width = 350,
            Height = 54
        };

        var open = SmallBtn("Open", 10, 122);
        var close = SmallBtn("Close", 90, 122);
        var probe = SmallBtn("Check", 170, 122);

        open.Click += async (_, _) =>
        {
            try
            {
                await OpenDeviceAsync(d);
                d.LauncherLocked = false;
                _status.Text = $"{d.Ip} opened (LAN)";
                await RefreshLanDashboardAsync();
            }
            catch (Exception ex) { _status.Text = ex.Message; MessageBox.Show(ex.Message, "Open LAN"); }
        };
        close.Click += async (_, _) =>
        {
            try
            {
                await CloseDeviceAsync(d);
                d.LauncherLocked = true;
                _status.Text = $"{d.Ip} closed (LAN)";
                await RefreshLanDashboardAsync();
            }
            catch (Exception ex) { _status.Text = ex.Message; MessageBox.Show(ex.Message, "Close LAN"); }
        };
        probe.Click += async (_, _) =>
        {
            var st = await LanControl.ProbeAsync(d.Ip);
            _status.Text = st is null
                ? $"{d.Ip}: لانچر جواب نداد"
                : $"{d.Ip}: {(st.Locked ? "LOCKED" : "OPEN")} · {st.StationCode}";
            await RefreshLanDashboardAsync();
        };

        card.Controls.Add(title);
        card.Controls.Add(name);
        card.Controls.Add(meta);
        card.Controls.Add(open);
        card.Controls.Add(close);
        card.Controls.Add(probe);
        return card;
    }

    private async Task RefreshFloorAsync()
    {
        // Always refresh LAN board first so Open/Close works offline.
        await RefreshLanDashboardAsync();

        if (string.IsNullOrEmpty(_api.SessionToken))
        {
            _status.Text = "Dashboard روی LAN فعال است · برای همگام‌سازی ERP Login بزن.";
            return;
        }

        _busy = true;
        try
        {
            var floor = await _api.FloorAsync();
            _stations = floor.Stations
                .OrderBy(s => s.Category)
                .ThenBy(s => s.Code, StringComparer.OrdinalIgnoreCase)
                .ToList();

            var pcs = _stations.Where(s => s.Category == "pc").ToList();
            var tvs = _stations.Where(s => s.Category == "tv").ToList();
            var onlinePc = pcs.Count(s => !string.Equals(s.FloorState, "offline", StringComparison.OrdinalIgnoreCase));
            var onlineTv = tvs.Count(s => !string.Equals(s.FloorState, "offline", StringComparison.OrdinalIgnoreCase));

            _counts.Text =
                $"ERP  OPEN {floor.Counts.Open}  LOCKED {floor.Counts.Locked}  OFFLINE {floor.Counts.Offline}  TOTAL {floor.Counts.Total}";
            _pcSummary.Text = $"PC ثبت‌شده در ERP: {pcs.Count} · فعال/آنلاین: {onlinePc}";
            _tvSummary.Text = $"TV/PS5 ثبت‌شده در ERP: {tvs.Count} · فعال/آنلاین: {onlineTv}";
            _tabs.TabPages[3].Text = $"2) PC ({pcs.Count})";
            _tabs.TabPages[4].Text = $"3) TV ({tvs.Count})";

            // Dashboard stays LAN-controlled; ERP fills PC/TV tabs.
            RenderCards(_pcCards, pcs, showNetwork: true);
            RenderCards(_tvCards, tvs, showNetwork: true);
            RematchScan();
            _status.Text =
                $"LAN dashboard فعال · ERP: PC {pcs.Count}/TV {tvs.Count} · OPEN {floor.Counts.Open} LOCKED {floor.Counts.Locked}";
            if (_tabs.SelectedIndex is < 0 or > 4)
                _tabs.SelectedIndex = 0;
        }
        catch (Exception ex)
        {
            _status.Text = "خطای کف سالن: " + ex.Message;
        }
        finally
        {
            _busy = false;
        }
    }

    private void RenderCards(FlowLayoutPanel host, List<Station> stations, bool showNetwork)
    {
        host.SuspendLayout();
        host.Controls.Clear();
        if (stations.Count == 0)
        {
            host.Controls.Add(new Label
            {
                Text = "موردی در ERP نیست. اول در پنل gamenet بساز، بعد لانچر نصب کن.",
                AutoSize = true,
                ForeColor = Color.Gray,
                Margin = new Padding(12)
            });
        }
        else
        {
            foreach (var s in stations)
                host.Controls.Add(MakeCard(s, showNetwork));
        }
        host.ResumeLayout();
    }

    private Control MakeCard(Station s, bool showNetwork)
    {
        var state = (s.FloorState ?? "unknown").ToLowerInvariant();
        var color = state switch
        {
            "open" => Color.FromArgb(34, 160, 90),
            "paused" => Color.FromArgb(200, 140, 40),
            "offline" => Color.FromArgb(110, 110, 120),
            _ => Color.FromArgb(180, 50, 50)
        };

        var card = new Panel
        {
            Width = 380,
            Height = showNetwork ? 198 : 168,
            Margin = new Padding(8),
            BackColor = Color.FromArgb(22, 12, 16)
        };
        card.Paint += (_, e) =>
        {
            using var pen = new Pen(color, 2);
            e.Graphics.DrawRectangle(pen, 1, 1, card.Width - 3, card.Height - 3);
        };

        var kind = (s.StationType ?? s.Category).ToUpperInvariant();
        var title = new Label
        {
            Text = $"{s.Code.ToUpperInvariant()}  ·  {state.ToUpperInvariant()}  ·  {kind}",
            ForeColor = color,
            Font = new Font("Segoe UI", 11, FontStyle.Bold),
            AutoSize = true,
            Left = 10,
            Top = 10
        };
        var name = new Label { Text = s.NameFa ?? "", Left = 10, Top = 36, AutoSize = true };
        var who = s.DisplayName ?? s.AccountUsername ?? "-";
        var meta = new Label
        {
            Text = $"player: {who}   remain: {s.RemainingMinutes?.ToString() ?? "-"}m\n{s.NetworkText}",
            Left = 10,
            Top = 58,
            Width = 350,
            Height = 78
        };

        var btnTop = 148;
        var open = SmallBtn("Open", 10, btnTop);
        var pause = SmallBtn(state == "paused" ? "Resume" : "Pause", 90, btnTop);
        var close = SmallBtn("Close", 180, btnTop);

        open.Click += async (_, _) =>
        {
            try
            {
                if (await TryLanSessionAsync(s, open: true))
                    _status.Text = $"{s.Code} opened (LAN)";
                else
                {
                    await _api.OpenGuestAsync(s.Code, (int)_minutes.Value, _guest.Text.Trim());
                    _status.Text = $"{s.Code} opened (ERP)";
                }
                await RefreshFloorAsync();
            }
            catch (Exception ex) { _status.Text = ex.Message; MessageBox.Show(ex.Message, "Open"); }
        };
        pause.Click += async (_, _) =>
        {
            try
            {
                await _api.PauseAsync(s.Code, state != "paused");
                _status.Text = $"{s.Code} {(state == "paused" ? "resumed" : "paused")}";
                await RefreshFloorAsync();
            }
            catch (Exception ex) { _status.Text = ex.Message; }
        };
        close.Click += async (_, _) =>
        {
            try
            {
                if (await TryLanSessionAsync(s, open: false))
                    _status.Text = $"{s.Code} closed (LAN)";
                else
                {
                    await _api.CloseAsync(s.Code);
                    _status.Text = $"{s.Code} closed (ERP)";
                }
                await RefreshFloorAsync();
            }
            catch (Exception ex) { _status.Text = ex.Message; MessageBox.Show(ex.Message, "Close"); }
        };

        card.Controls.Add(title);
        card.Controls.Add(name);
        card.Controls.Add(meta);
        card.Controls.Add(open);
        card.Controls.Add(pause);
        card.Controls.Add(close);
        return card;
    }

    private async Task OpenDeviceAsync(LanDevice d)
    {
        var code = StationCodeOf(d);

        // 1) New PC launcher: direct /session
        try
        {
            await LanControl.OpenAsync(d.Ip, (int)_minutes.Value, _guest.Text.Trim());
            _lanErp.SetOpen(d.Ip, _guest.Text.Trim(), (int)_minutes.Value);
            _lanErp.SetOpen(code, _guest.Text.Trim(), (int)_minutes.Value);
            return;
        }
        catch { }

        // 2) Old PC launcher: point it at LAN ERP hub, then open gate
        if (d.HasLauncher || d.Kind is "pc" or "admin")
        {
            await ConfigureLanErpAsync(d.Ip, code);
            _lanErp.SetOpen(d.Ip, _guest.Text.Trim(), (int)_minutes.Value);
            _lanErp.SetOpen(code, _guest.Text.Trim(), (int)_minutes.Value);
            return;
        }

        // 3) TV: only flip LAN ERP gate (do NOT push Download/station.json — breaks asset config)
        _lanErp.SetOpen(d.Ip, _guest.Text.Trim(), (int)_minutes.Value);
        _lanErp.SetOpen(code, _guest.Text.Trim(), (int)_minutes.Value);
        _lanErp.SetOpen("tv-101010129", _guest.Text.Trim(), (int)_minutes.Value);
        await BringTvFrontAsync(d.Ip);
    }

    private async Task CloseDeviceAsync(LanDevice d)
    {
        var code = StationCodeOf(d);
        try
        {
            await LanControl.CloseAsync(d.Ip);
        }
        catch { }

        if (d.HasLauncher || d.Kind is "pc" or "admin")
            await ConfigureLanErpAsync(d.Ip, code);

        _lanErp.SetLocked(d.Ip);
        _lanErp.SetLocked(code);
        _lanErp.SetLocked("tv-101010129");
        if (d.Kind == "tv")
            await BringTvFrontAsync(d.Ip);
    }

    private static string StationCodeOf(LanDevice d)
    {
        if (!string.IsNullOrWhiteSpace(d.LauncherStation)) return d.LauncherStation.Trim();
        if (!string.IsNullOrWhiteSpace(d.MatchedStation)) return d.MatchedStation.Trim();
        if (d.Kind == "tv") return "tv-" + d.Ip.Replace(".", "");
        return "pc-" + d.Ip.Replace(".", "");
    }

    private async Task ConfigureLanErpAsync(string ip, string stationCode)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };
            var body = new StationPushConfig
            {
                Server = _lanErp.BaseUrl,
                LanServer = _lanErp.BaseUrl,
                StationCode = stationCode,
                Token = "LAN-LOCAL",
                StaffPin = "919763"
            };
            using var res = await http.PostAsJsonAsync($"http://{ip}:17891/configure", body);
            res.EnsureSuccessStatusCode();
        }
        catch
        {
            // launcher may be offline
        }
    }

    private async Task BringTvFrontAsync(string ip)
    {
        var adb = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
            "no1", "tools", "scrcpy", "scrcpy-win64-v3.3.3", "adb.exe");
        if (!File.Exists(adb)) return;

        async Task Run(params string[] args)
        {
            var psi = new ProcessStartInfo
            {
                FileName = adb,
                Arguments = string.Join(" ", args.Select(a => a.Contains(' ') ? $"\"{a}\"" : a)),
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            };
            using var p = Process.Start(psi);
            if (p is null) return;
            await p.WaitForExitAsync();
        }

        await Run("connect", $"{ip}:5555");
        // remove broken Download overrides that block assets/station.json
        await Run("-s", $"{ip}:5555", "shell", "rm", "-f",
            "/sdcard/Download/station.json", "/sdcard/Download/NO1-station.json");
        await Run("-s", $"{ip}:5555", "shell", "am", "start", "-n", "club.no1.tvlauncher/.MainActivity");
    }

    private async Task<bool> TryLanSessionAsync(Station s, bool open)
    {
        var ips = new List<string>();
        void add(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return;
            foreach (var part in raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                if (!ips.Contains(part)) ips.Add(part);
        }
        add(s.LocalIps);
        add(s.LastIp);
        foreach (var d in _devices.Where(x =>
                     string.Equals(x.LauncherStation, s.Code, StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(x.MatchedStation, s.Code, StringComparison.OrdinalIgnoreCase)))
            add(d.Ip);

        foreach (var ip in ips)
        {
            try
            {
                if (open)
                    await LanControl.OpenAsync(ip, (int)_minutes.Value, _guest.Text.Trim());
                else
                    await LanControl.CloseAsync(ip);
                return true;
            }
            catch { }
        }
        return false;
    }

    private static Button SmallBtn(string text, int left, int top) => new()
    {
        Text = text,
        Left = left,
        Top = top,
        Width = 70,
        Height = 28,
        FlatStyle = FlatStyle.Flat,
        BackColor = Color.FromArgb(50, 24, 30),
        ForeColor = Color.White
    };

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        // Auto-start first scan so user immediately sees LAN devices.
        _ = RunScanAsync();
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _scanCts?.Cancel();
        _timer.Stop();
        _timer.Dispose();
        _lanErp.Dispose();
        base.OnFormClosed(e);
    }
}
