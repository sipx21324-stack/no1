using System.Net;
using System.Text;
using System.Text.Json;
using No1Launcher.Models;

namespace No1Launcher.Services;

/// <summary>Tiny LAN discovery + config + local open/close for NO1 Admin (works without ERP).</summary>
public sealed class DiscoveryServer : IDisposable
{
    public const int Port = 17891;

    private HttpListener? _listener;
    private readonly object _gate = new();
    private StationConfig _config;
    private bool _locked = true;
    private string _guest = "";
    private int _minutes;
    private CancellationTokenSource? _cts;

    /// <summary>Raised on UI thread? No — callers must marshal. Action: locked, guest, minutes.</summary>
    public Action<bool, string, int>? SessionChanged { get; set; }

    public DiscoveryServer(StationConfig config) => _config = config;

    public void UpdateConfig(StationConfig config)
    {
        lock (_gate) _config = config;
    }

    public void SetLocked(bool locked)
    {
        lock (_gate) _locked = locked;
    }

    public bool IsLocked
    {
        get { lock (_gate) return _locked; }
    }

    public void Start()
    {
        if (_listener != null) return;

        foreach (var prefix in new[]
                 {
                     $"http://+:{Port}/",
                     $"http://*:{Port}/",
                     $"http://127.0.0.1:{Port}/"
                 })
        {
            try
            {
                var listener = new HttpListener();
                listener.Prefixes.Add(prefix);
                listener.Start();
                _listener = listener;
                break;
            }
            catch
            {
                // try next prefix
            }
        }

        if (_listener is null) return;

        _cts = new CancellationTokenSource();
        _ = Task.Run(() => ServeAsync(_cts.Token));
    }

    private async Task ServeAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _listener is { IsListening: true })
        {
            HttpListenerContext ctx;
            try { ctx = await _listener.GetContextAsync().WaitAsync(ct); }
            catch { break; }
            _ = Task.Run(() => Handle(ctx), ct);
        }
    }

    private void Handle(HttpListenerContext ctx)
    {
        try
        {
            var path = ctx.Request.Url?.AbsolutePath.TrimEnd('/').ToLowerInvariant() ?? "";
            if (ctx.Request.HttpMethod == "OPTIONS")
            {
                ctx.Response.AddHeader("Access-Control-Allow-Origin", "*");
                ctx.Response.AddHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                ctx.Response.AddHeader("Access-Control-Allow-Headers", "Content-Type");
                ctx.Response.StatusCode = 204;
                ctx.Response.Close();
                return;
            }

            if (ctx.Request.HttpMethod == "GET" && path is "" or "/" or "/no1" or "/health" or "/discover" or "/status")
            {
                StationConfig cfg;
                bool locked;
                string guest;
                int minutes;
                lock (_gate)
                {
                    cfg = _config;
                    locked = _locked;
                    guest = _guest;
                    minutes = _minutes;
                }
                WriteJson(ctx.Response, 200, new
                {
                    app = "no1-launcher",
                    kind = "pc",
                    version = Program.AppVersion,
                    hostname = Environment.MachineName,
                    stationCode = cfg.StationCode,
                    configured = IsConfigured(cfg),
                    server = cfg.Server,
                    discoveryPort = Port,
                    locked,
                    floorState = locked ? "locked" : "open",
                    guest,
                    minutes,
                    lanControl = true,
                    active = true
                });
                return;
            }

            // Wake / keep process answering (Admin "activate")
            if (ctx.Request.HttpMethod == "POST" && path is "/activate" or "/ping")
            {
                WriteJson(ctx.Response, 200, new
                {
                    ok = true,
                    version = Program.AppVersion,
                    locked = IsLocked,
                    floorState = IsLocked ? "locked" : "open"
                });
                return;
            }

            if (ctx.Request.HttpMethod == "POST" && path is "/session" or "/open" or "/close")
            {
                using var reader = new StreamReader(ctx.Request.InputStream, ctx.Request.ContentEncoding);
                var body = reader.ReadToEnd();
                var action = path switch
                {
                    "/open" => "open",
                    "/close" => "close",
                    _ => ""
                };
                string guest = "مهمان";
                int minutes = 60;
                if (!string.IsNullOrWhiteSpace(body))
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(body);
                        if (doc.RootElement.TryGetProperty("action", out var a))
                            action = a.GetString() ?? action;
                        if (doc.RootElement.TryGetProperty("guestName", out var g))
                            guest = g.GetString() ?? guest;
                        if (doc.RootElement.TryGetProperty("guest", out var g2))
                            guest = g2.GetString() ?? guest;
                        if (doc.RootElement.TryGetProperty("minutes", out var m) && m.TryGetInt32(out var mi))
                            minutes = mi;
                    }
                    catch { /* ignore bad json */ }
                }

                action = (action ?? "").Trim().ToLowerInvariant();
                if (action is "open" or "unlock")
                {
                    ApplySession(locked: false, guest, minutes);
                    WriteJson(ctx.Response, 200, new { ok = true, locked = false, floorState = "open", guest, minutes });
                    return;
                }
                if (action is "close" or "lock")
                {
                    ApplySession(locked: true, "", 0);
                    WriteJson(ctx.Response, 200, new { ok = true, locked = true, floorState = "locked" });
                    return;
                }

                WriteJson(ctx.Response, 400, new { error = "action open|close required" });
                return;
            }

            if (ctx.Request.HttpMethod == "POST" && path == "/configure")
            {
                using var reader = new StreamReader(ctx.Request.InputStream, ctx.Request.ContentEncoding);
                var body = reader.ReadToEnd();
                var incoming = JsonSerializer.Deserialize<StationConfig>(body, new JsonSerializerOptions
                {
                    PropertyNameCaseInsensitive = true
                });
                if (incoming is null || string.IsNullOrWhiteSpace(incoming.StationCode) || string.IsNullOrWhiteSpace(incoming.Token))
                {
                    WriteJson(ctx.Response, 400, new { error = "stationCode/token required" });
                    return;
                }

                if (string.IsNullOrWhiteSpace(incoming.Server))
                    incoming.Server = "http://45.146.241.163:3000";
                if (string.IsNullOrWhiteSpace(incoming.StaffPin))
                    incoming.StaffPin = "919763";

                var pathJson = Path.Combine(AppContext.BaseDirectory, "station.json");
                File.WriteAllText(pathJson, JsonSerializer.Serialize(incoming, new JsonSerializerOptions { WriteIndented = true }));
                UpdateConfig(incoming);
                WriteJson(ctx.Response, 200, new { ok = true, stationCode = incoming.StationCode });
                return;
            }

            WriteJson(ctx.Response, 404, new { error = "not found" });
        }
        catch (Exception ex)
        {
            try { WriteJson(ctx.Response, 500, new { error = ex.Message }); } catch { }
        }
    }

    private void ApplySession(bool locked, string guest, int minutes)
    {
        lock (_gate)
        {
            _locked = locked;
            _guest = guest;
            _minutes = minutes;
        }
        try { SessionChanged?.Invoke(locked, guest, minutes); } catch { }
    }

    private static bool IsConfigured(StationConfig cfg) =>
        !string.IsNullOrWhiteSpace(cfg.Token) &&
        !cfg.Token.StartsWith("PENDING", StringComparison.OrdinalIgnoreCase) &&
        !cfg.Token.StartsWith("REPLACE", StringComparison.OrdinalIgnoreCase) &&
        !string.IsNullOrWhiteSpace(cfg.StationCode);

    private static void WriteJson(HttpListenerResponse res, int code, object payload)
    {
        var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload));
        res.StatusCode = code;
        res.ContentType = "application/json; charset=utf-8";
        res.ContentLength64 = bytes.Length;
        res.AddHeader("Access-Control-Allow-Origin", "*");
        res.OutputStream.Write(bytes, 0, bytes.Length);
        res.OutputStream.Close();
    }

    public void Dispose()
    {
        try { _cts?.Cancel(); } catch { }
        try { _listener?.Stop(); } catch { }
        try { _listener?.Close(); } catch { }
    }
}
