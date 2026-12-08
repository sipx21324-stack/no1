using System.Text.Json;
using No1Launcher.Models;
using No1Launcher.Services;

namespace No1Launcher;

public sealed class MainForm : Form
{
    private readonly StationConfig _config;
    private readonly NetworkService _network = new();
    private readonly ErpClient _erp;
    private readonly System.Windows.Forms.Timer _heartbeat = new();

    private bool _allowClose;
    private bool _locked = true;

    private readonly Panel _wrap = new();
    private readonly Label _title = new();
    private readonly Label _status = new();
    private readonly Label _networkLabel = new();
    private readonly Label _games = new();
    private readonly TextBox _userBox = new();
    private readonly TextBox _passBox = new();
    private readonly Button _loginButton = new();
    private readonly Button _logoutButton = new();

    public MainForm(StationConfig config)
    {
        _config = config;
        _erp = new ErpClient(_network);
        BuildUi();
        WireEvents();
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        _ = BootstrapAsync();
    }

    private async Task BootstrapAsync()
    {
        UpdateNetworkLabel();
        ApplyCatalog(CatalogCache.Read(), offlineSuffix: false);
        await SendHeartbeatAsync();
        _heartbeat.Interval = 15_000;
        _heartbeat.Tick += async (_, _) => await SendHeartbeatAsync();
        _heartbeat.Start();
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

        _wrap.Size = new Size(520, 460);
        _wrap.BackColor = BackColor;
        Controls.Add(_wrap);

        _title.Text = "NO1 TECH CLUB";
        _title.ForeColor = Color.FromArgb(255, 42, 42);
        _title.Font = new Font("Tahoma", 22, FontStyle.Bold);
        _title.TextAlign = ContentAlignment.MiddleCenter;
        _title.AutoSize = false;
        _title.SetBounds(0, 0, 520, 48);
        _wrap.Controls.Add(_title);

        StyleLabel(_status, "This PC is locked. Sign in to play.", 11, 56, 48, Color.White);
        StyleLabel(_networkLabel, "Network: checking...", 9, 108, 56, Color.FromArgb(212, 212, 216));
        StyleLabel(_games, "Games: waiting for ERP.", 10, 168, 72, Color.White);
        _wrap.Controls.Add(_status);
        _wrap.Controls.Add(_networkLabel);
        _wrap.Controls.Add(_games);

        _userBox.SetBounds(120, 250, 280, 28);
        _userBox.Font = new Font("Tahoma", 12f);
        _passBox.SetBounds(120, 286, 280, 28);
        _passBox.Font = _userBox.Font;
        _passBox.UseSystemPasswordChar = true;
        _wrap.Controls.Add(_userBox);
        _wrap.Controls.Add(_passBox);

        _loginButton.Text = "Sign in and play";
        _loginButton.SetBounds(170, 328, 180, 36);
        _loginButton.BackColor = Color.FromArgb(185, 28, 28);
        _loginButton.ForeColor = Color.White;
        _loginButton.FlatStyle = FlatStyle.Flat;
        _wrap.Controls.Add(_loginButton);

        _logoutButton.Text = "End session and lock";
        _logoutButton.SetBounds(170, 372, 180, 32);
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
        label.SetBounds(0, top, 520, height);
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
        _status.Text = message;
        Show();
        WindowState = FormWindowState.Maximized;
        Activate();
    }

    private void HideForPlay(string message)
    {
        _locked = false;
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

    private async Task SendHeartbeatAsync()
    {
        try
        {
            await _network.SelectServerAsync(_config.LanServer, _config.Server);
            UpdateNetworkLabel();

            if (_network.LinkMode == LinkMode.Offline)
            {
                ApplyCatalog(null, offlineSuffix: true);
                if (!_locked) ShowLock("Server is offline. This PC is locked.");
                return;
            }

            var result = await _erp.SendAsync(new Dictionary<string, object?>
            {
                ["action"] = "heartbeat",
                ["stationCode"] = _config.StationCode,
                ["token"] = _config.Token
            });

            if (result.Status != 200) return;
            ApplyCatalog(result.Body.Catalog, offlineSuffix: false);

            // Match Android TV: staff open/close from ERP is applied on heartbeat.
            if (result.Body.Lock == false)
            {
                if (_locked)
                    HideForPlay($"Playing. Balance: {result.Body.Balance}");
                else
                    _status.Text = $"Playing. Balance: {result.Body.Balance}";
            }
            else if (!_locked)
            {
                ShowLock("Session ended. This PC is locked.");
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
        });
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
            });
        }

        ShowLock("This PC is locked.");
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _heartbeat.Stop();
        _heartbeat.Dispose();
        base.OnFormClosed(e);
    }

    public static StationConfig LoadConfig()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "station.json");
        if (!File.Exists(path))
            throw new FileNotFoundException("station.json next to the launcher was not found.", path);

        var json = File.ReadAllText(path);
        return JsonSerializer.Deserialize<StationConfig>(json, new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        }) ?? throw new InvalidOperationException("Invalid station.json");
    }
}
