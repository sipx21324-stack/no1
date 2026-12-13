using System.Text.Json;
using No1Launcher.Controls;
using No1Launcher.Models;
using No1Launcher.Services;

namespace No1Launcher;

public sealed class MainForm : Form
{
    private StationConfig _config;
    private readonly NetworkService _network = new();
    private readonly ErpClient _erp;
    private readonly PerfBridge _perf = new();
    private readonly DiscoveryServer _discovery;
    private readonly System.Windows.Forms.Timer _heartbeat = new();
    private readonly System.Windows.Forms.Timer _perfTimer = new();
    private readonly System.Windows.Forms.Timer _configWatch = new();

    private bool _allowClose;
    private bool _locked = true;
    /// <summary>When Admin opens/closes over LAN, ignore ERP offline auto-lock.</summary>
    private bool _lanOverride;
    private PerfReport? _lastPerf;

    private readonly Panel _wrap = new();
    private readonly Label _title = new();
    private readonly Label _status = new();
    private readonly Label _networkLabel = new();
    private readonly Label _games = new();
    private readonly PerfPanel _perfPanel = new();
    private readonly TextBox _userBox = new();
    private readonly TextBox _passBox = new();
    private readonly Button _loginButton = new();
    private readonly Button _logoutButton = new();

    public MainForm(StationConfig config)
    {
        _config = config;
        _erp = new ErpClient(_network);
        _discovery = new DiscoveryServer(_config);
        _discovery.SessionChanged = OnLanSessionChanged;
        BuildUi();
        WireEvents();
    }

    private void OnLanSessionChanged(bool locked, string guest, int minutes)
    {
        void apply()
        {
            _lanOverride = true;
            _discovery.SetLocked(locked);
            if (locked)
                ShowLock("بسته شد از Admin (LAN).");
            else
                HideForPlay(string.IsNullOrWhiteSpace(guest)
                    ? "باز شد از Admin (LAN)."
                    : $"باز شد از Admin · {guest}" + (minutes > 0 ? $" · {minutes}m" : ""));
        }

        if (IsHandleCreated && !IsDisposed)
            BeginInvoke(apply);
        else
            apply();
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try { _discovery.Start(); } catch { /* urlacl may be missing until install script */ }
        _ = BootstrapAsync();
    }

    private async Task BootstrapAsync()
    {
        UpdateNetworkLabel();
        ApplyCatalog(CatalogCache.Read(), offlineSuffix: false);
        await RefreshPerfAsync();
        if (IsConfigured(_config))
            await SendHeartbeatAsync();
        else
            _status.Text = "Installed. Waiting for NO1 Admin to Register this PC on LAN...";

        _heartbeat.Interval = 15_000;
        _heartbeat.Tick += async (_, _) => await SendHeartbeatAsync();
        _heartbeat.Start();
        _perfTimer.Interval = 8_000;
        _perfTimer.Tick += async (_, _) => await RefreshPerfAsync();
        _perfTimer.Start();
        _configWatch.Interval = 3_000;
        _configWatch.Tick += (_, _) => ReloadConfigIfChanged();
        _configWatch.Start();
    }

    private static bool IsConfigured(StationConfig cfg) =>
        !string.IsNullOrWhiteSpace(cfg.Token) &&
        !cfg.Token.StartsWith("PENDING", StringComparison.OrdinalIgnoreCase) &&
        !cfg.Token.StartsWith("REPLACE", StringComparison.OrdinalIgnoreCase) &&
        !string.IsNullOrWhiteSpace(cfg.StationCode);

    private static bool IsLanLocalToken(StationConfig cfg) =>
        string.Equals(cfg.Token, "LAN-LOCAL", StringComparison.OrdinalIgnoreCase) ||
        (cfg.LanServer?.Contains(":17892", StringComparison.Ordinal) ?? false) ||
        (cfg.Server?.Contains(":17892", StringComparison.Ordinal) ?? false);

    private void ReloadConfigIfChanged()
    {
        try
        {
            var path = Path.Combine(AppContext.BaseDirectory, "station.json");
            if (!File.Exists(path)) return;
            var json = File.ReadAllText(path);
            var cfg = JsonSerializer.Deserialize<StationConfig>(json, new JsonSerializerOptions
            {
                PropertyNameCaseInsensitive = true
            });
            if (cfg is null) return;
            if (cfg.Token == _config.Token && cfg.StationCode == _config.StationCode) return;
            _config = cfg;
            _discovery.UpdateConfig(cfg);
            _status.Text = IsConfigured(cfg)
                ? $"Registered as {cfg.StationCode}. Syncing ERP..."
                : "Waiting for NO1 Admin Register...";
            if (IsConfigured(cfg))
                _ = SendHeartbeatAsync();
        }
        catch
        {
            // ignore
        }
    }

    private void BuildUi()
    {
        Text = "NO1 TECH CLUB";
        FormBorderStyle = FormBorderStyle.None;
        WindowState = FormWindowState.Maximized;
        TopMost = true;
        BackColor = Color.FromArgb(20, 8, 12);
        KeyPreview = true;
        StartPosition = FormStartPosition.CenterScreen;

        _wrap.Size = new Size(560, 640);
        _wrap.BackColor = BackColor;
        Controls.Add(_wrap);

        _title.Text = "NO1 TECH CLUB";
        _title.ForeColor = Color.FromArgb(255, 42, 42);
        _title.Font = new Font("Tahoma", 22, FontStyle.Bold);
        _title.TextAlign = ContentAlignment.MiddleCenter;
        _title.AutoSize = false;
        _title.SetBounds(20, 0, 520, 48);
        _wrap.Controls.Add(_title);

        StyleLabel(_status, "This PC is locked. Sign in to play.", 11, 52, 40, Color.White);
        StyleLabel(_networkLabel, "Network: checking...", 9, 96, 48, Color.FromArgb(212, 212, 216));
        StyleLabel(_games, "Games: waiting for ERP.", 10, 148, 56, Color.White);
        _wrap.Controls.Add(_status);
        _wrap.Controls.Add(_networkLabel);
        _wrap.Controls.Add(_games);

        _perfPanel.Left = 20;
        _perfPanel.Top = 210;
        _wrap.Controls.Add(_perfPanel);

        _userBox.SetBounds(140, 360, 280, 28);
        _userBox.Font = new Font("Tahoma", 12f);
        _passBox.SetBounds(140, 396, 280, 28);
        _passBox.Font = _userBox.Font;
        _passBox.UseSystemPasswordChar = true;
        _wrap.Controls.Add(_userBox);
        _wrap.Controls.Add(_passBox);

        _loginButton.Text = "Sign in and play";
        _loginButton.SetBounds(190, 440, 180, 36);
        _loginButton.BackColor = Color.FromArgb(185, 28, 28);
        _loginButton.ForeColor = Color.White;
        _loginButton.FlatStyle = FlatStyle.Flat;
        _wrap.Controls.Add(_loginButton);

        _logoutButton.Text = "End session and lock";
        _logoutButton.SetBounds(190, 486, 180, 32);
        _logoutButton.FlatStyle = FlatStyle.Flat;
        _wrap.Controls.Add(_logoutButton);
    }

    private void StyleLabel(Label label, string text, float size, int top, int height, Color color)
    {
        label.Text = text;
        label.ForeColor = color;
        label.BackColor = BackColor;
        label.Font = new Font("Tahoma", size);
        label.TextAlign = ContentAlignment.MiddleCenter;
        label.AutoSize = false;
        label.SetBounds(20, top, 520, height);
    }

    private void WireEvents()
    {
        FormClosing += (_, e) =>
        {
            if (!_allowClose) e.Cancel = true;
        };

        Resize += (_, _) =>
        {
            _wrap.Left = Math.Max(0, (ClientSize.Width - _wrap.Width) / 2);
            _wrap.Top = Math.Max(0, (ClientSize.Height - _wrap.Height) / 2);
        };

        KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.F12 || (e.Control && e.Shift && e.KeyCode == Keys.Q))
            {
                e.SuppressKeyPress = true;
                ShowStaffExit();
            }

            if (e.Alt && e.KeyCode == Keys.F4)
                e.SuppressKeyPress = true;
        };

        _loginButton.Click += async (_, _) => await LoginAsync();
        _logoutButton.Click += async (_, _) => await LogoutAsync();
        _passBox.KeyDown += async (_, e) =>
        {
            if (e.KeyCode == Keys.Enter)
            {
                e.SuppressKeyPress = true;
                await LoginAsync();
            }
        };
    }

    private void ShowStaffExit()
    {
        using var dlg = new Form
        {
            Text = "NO1",
            FormBorderStyle = FormBorderStyle.FixedDialog,
            StartPosition = FormStartPosition.CenterParent,
            ClientSize = new Size(320, 120),
            MaximizeBox = false,
            MinimizeBox = false,
            TopMost = true
        };
        var box = new TextBox
        {
            UseSystemPasswordChar = true,
            Width = 260,
            Left = 30,
            Top = 24
        };
        var ok = new Button { Text = "OK", Left = 120, Top = 70, DialogResult = DialogResult.OK };
        dlg.Controls.Add(box);
        dlg.Controls.Add(ok);
        dlg.AcceptButton = ok;
        if (dlg.ShowDialog(this) != DialogResult.OK) return;

        if (box.Text == _config.StaffPin && !string.IsNullOrEmpty(box.Text))
        {
            _allowClose = true;
            Close();
        }
        else if (!string.IsNullOrEmpty(box.Text))
        {
            _status.Text = "Wrong staff password. This PC stays locked.";
        }
    }

    private void UpdateNetworkLabel()
    {
        var ips = string.Join(", ", _network.GetLocalIPv4());
        if (string.IsNullOrWhiteSpace(ips)) ips = "-";
        _networkLabel.Text =
            $"PC: {Environment.MachineName}{Environment.NewLine}" +
            $"IPs: {ips}{Environment.NewLine}" +
            $"Link: {_network.LinkLabel()}  Server: {_network.ActiveServer}";
    }

    private void ShowLock(string message)
    {
        _locked = true;
        _discovery.SetLocked(true);
        _status.Text = message;
        Show();
        WindowState = FormWindowState.Maximized;
        Activate();
    }

    private void HideForPlay(string message)
    {
        _locked = false;
        _discovery.SetLocked(false);
        _status.Text = message;
        Hide();
    }

    private void ApplyCatalog(Catalog? catalog, bool offlineSuffix)
    {
        if (catalog is not null)
        {
            CatalogCache.Save(catalog);
            _games.Text = CatalogCache.Format(catalog);
            return;
        }

        var cached = CatalogCache.Read();
        if (cached is not null)
        {
            var text = CatalogCache.Format(cached);
            if (offlineSuffix) text += Environment.NewLine + "(last sync, offline)";
            _games.Text = text;
        }
    }

    private async Task RefreshPerfAsync()
    {
        try
        {
            var target = string.IsNullOrWhiteSpace(_network.ActiveServer)
                ? _config.Server
                : _network.ActiveServer;
            var report = await _perf.CollectAsync(target);
            _lastPerf = report;
            if (IsHandleCreated && !IsDisposed)
                BeginInvoke(() => _perfPanel.Apply(report));
        }
        catch
        {
            // ignore probe errors
        }
    }

    private async Task SendHeartbeatAsync()
    {
        try
        {
            await _network.SelectServerAsync(_config.LanServer, _config.Server);
            UpdateNetworkLabel();

            if (_network.LinkMode == LinkMode.Offline)
            {
                ApplyCatalog(null, offlineSuffix: true);
                // LAN Admin can keep a station open without ERP.
                if (!_locked && !_lanOverride)
                    ShowLock("Server is offline. This PC is locked.");
                else if (_lanOverride && !_locked)
                    _status.Text = "باز (LAN) · ERP آفلاین — مشکلی نیست";
                return;
            }

            if (_lastPerf is null)
                await RefreshPerfAsync();

            if (!IsConfigured(_config))
            {
                if (_lanOverride)
                    return;
                _status.Text = "Installed. Waiting for NO1 Admin to Register this PC on LAN...";
                return;
            }

            var result = await _erp.SendAsync(new Dictionary<string, object?>
            {
                ["action"] = "heartbeat",
                ["stationCode"] = _config.StationCode,
                ["token"] = _config.Token
            }, _lastPerf);

            if (result.Status != 200) return;
            ApplyCatalog(result.Body.Catalog, offlineSuffix: false);

            var lanLocal = IsLanLocalToken(_config);
            // ERP sync wins only when Admin has not forced a LAN override this cycle.
            // Clear override once ERP confirms same state.
            if (result.Body.Lock == false)
            {
                // LAN-LOCAL stations: unlock ONLY via Admin /session (not heartbeat),
                // otherwise window looks like it "crashes" (Hide) right after start.
                if (lanLocal && !_lanOverride)
                {
                    if (!_locked)
                        ShowLock("قفل است. از NO1 Admin → Open بزن.");
                    return;
                }

                if (_locked)
                    HideForPlay($"Playing. Balance: {result.Body.Balance}");
                else
                    _status.Text = $"Playing. Balance: {result.Body.Balance}";
                if (_lanOverride && !_locked) _lanOverride = false;
            }
            else if (!_locked)
            {
                if (_lanOverride && !lanLocal)
                    return; // keep LAN-open until Admin closes
                ShowLock("Session ended. This PC is locked.");
                _lanOverride = false;
            }
        }
        catch
        {
            // keep UI responsive
        }
    }

    private async Task LoginAsync()
    {
        await _network.SelectServerAsync(_config.LanServer, _config.Server);
        UpdateNetworkLabel();

        if (_network.LinkMode == LinkMode.Offline)
        {
            _status.Text = "No route to the ERP server. Stay locked.";
            return;
        }

        var result = await _erp.SendAsync(new Dictionary<string, object?>
        {
            ["action"] = "login",
            ["stationCode"] = _config.StationCode,
            ["token"] = _config.Token,
            ["username"] = _userBox.Text.Trim(),
            ["password"] = _passBox.Text
        }, _lastPerf);
        _passBox.Text = "";

        if (result.Status == 200 && result.Body.Lock == false)
        {
            ApplyCatalog(result.Body.Catalog, offlineSuffix: false);
            HideForPlay($"Playing. Balance: {result.Body.Balance}");
            return;
        }

        _status.Text = string.IsNullOrWhiteSpace(result.Body.Error) ? "Sign-in failed." : result.Body.Error!;
    }

    private async Task LogoutAsync()
    {
        if (_network.LinkMode != LinkMode.Offline)
        {
            await _erp.SendAsync(new Dictionary<string, object?>
            {
                ["action"] = "logout",
                ["stationCode"] = _config.StationCode,
                ["token"] = _config.Token
            }, _lastPerf);
        }

        ShowLock("This PC is locked.");
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _heartbeat.Stop();
        _heartbeat.Dispose();
        _perfTimer.Stop();
        _perfTimer.Dispose();
        _configWatch.Stop();
        _configWatch.Dispose();
        _discovery.Dispose();
        base.OnFormClosed(e);
    }
}
