using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;

namespace No1Admin;

/// <summary>
/// Fake LAN ERP agent endpoint so Android TV (existing APK) can open/close
/// without internet: TV station.json lanServer → http://ADMIN-IP:17892
/// </summary>
public sealed class LocalAgentHub : IDisposable
{
    public const int Port = 17892;

    private readonly ConcurrentDictionary<string, StationGate> _gates =
        new(StringComparer.OrdinalIgnoreCase);

    private HttpListener? _listener;
    private CancellationTokenSource? _cts;

    public string BaseUrl
    {
        get
        {
            var ip = NetworkScanner.LocalSubnets()
                .Select(s => s.Ip.ToString())
                .FirstOrDefault(x => x.StartsWith("10."))
                ?? NetworkScanner.LocalSubnets().FirstOrDefault().Ip?.ToString()
                ?? "127.0.0.1";
            return $"http://{ip}:{Port}";
        }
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
                var l = new HttpListener();
                l.Prefixes.Add(prefix);
                l.Start();
                _listener = l;
                break;
            }
            catch { }
        }
        if (_listener is null) return;
        try
        {
            // urlacl may already exist
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
            {
                FileName = "netsh",
                Arguments = $"http add urlacl url=http://+:{Port}/ user=Everyone",
                CreateNoWindow = true,
                UseShellExecute = false
            })?.WaitForExit(2000);
        }
        catch { }

        _cts = new CancellationTokenSource();
        _ = Task.Run(() => ServeAsync(_cts.Token));
    }

    public void SetOpen(string key, string guest, int minutes)
    {
        var g = _gates.GetOrAdd(Norm(key), _ => new StationGate());
        g.Locked = false;
        g.Guest = guest;
        g.Minutes = minutes;
        g.UpdatedUtc = DateTime.UtcNow;
    }

    public void SetLocked(string key)
    {
        var g = _gates.GetOrAdd(Norm(key), _ => new StationGate());
        g.Locked = true;
        g.Guest = "";
        g.Minutes = 0;
        g.UpdatedUtc = DateTime.UtcNow;
    }

    public bool IsLocked(string key)
    {
        if (_gates.TryGetValue(Norm(key), out var g)) return g.Locked;
        return true;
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
                ctx.Response.StatusCode = 204;
                ctx.Response.AddHeader("Access-Control-Allow-Origin", "*");
                ctx.Response.Close();
                return;
            }

            if (ctx.Request.HttpMethod == "GET" &&
                path is "" or "/" or "/health" or "/api/health")
            {
                WriteJson(ctx.Response, 200, new { ok = true, app = "no1-local-agent", port = Port });
                return;
            }

            if (ctx.Request.HttpMethod == "POST" &&
                (path == "/api/gamenet/agent" || path.EndsWith("/api/gamenet/agent")))
            {
                using var reader = new StreamReader(ctx.Request.InputStream, ctx.Request.ContentEncoding);
                var body = reader.ReadToEnd();
                string code = "";
                string action = "heartbeat";
                try
                {
                    using var doc = JsonDocument.Parse(body);
                    if (doc.RootElement.TryGetProperty("stationCode", out var c))
                        code = c.GetString() ?? "";
                    if (doc.RootElement.TryGetProperty("action", out var a))
                        action = a.GetString() ?? "heartbeat";
                }
                catch { }

                // Also key by remote IP so Admin can control by TV IP.
                var remote = ctx.Request.RemoteEndPoint?.Address?.ToString() ?? "";
                var gate = ResolveGate(code, remote);

                if (action is "logout" or "close")
                {
                    gate.Locked = true;
                    gate.Guest = "";
                }
                if (action is "login" or "open")
                {
                    gate.Locked = false;
                    if (string.IsNullOrWhiteSpace(gate.Guest)) gate.Guest = "مهمان";
                }

                // Keep payload minimal — old Windows launcher JSON parser is picky.
                var payload = new Dictionary<string, object?>
                {
                    ["ok"] = true,
                    ["lock"] = gate.Locked,
                    ["paused"] = false,
                    ["floorState"] = gate.Locked ? "locked" : "open",
                    ["displayName"] = gate.Locked ? "" : (string.IsNullOrWhiteSpace(gate.Guest) ? "مهمان" : gate.Guest),
                    ["balance"] = gate.Minutes > 0 ? gate.Minutes * 1000L : 60_000L,
                    ["lan"] = true,
                    ["server"] = "local-agent"
                };
                WriteJson(ctx.Response, 200, payload);
                return;
            }

            WriteJson(ctx.Response, 404, new { error = "not found" });
        }
        catch (Exception ex)
        {
            try { WriteJson(ctx.Response, 500, new { error = ex.Message }); } catch { }
        }
    }

    private StationGate ResolveGate(string code, string remoteIp)
    {
        foreach (var key in new[] { code, remoteIp }.Where(k => !string.IsNullOrWhiteSpace(k)))
        {
            if (_gates.TryGetValue(Norm(key), out var g)) return g;
        }
        // default locked gate shared by first known key
        var primary = !string.IsNullOrWhiteSpace(code) ? Norm(code) :
            (!string.IsNullOrWhiteSpace(remoteIp) ? Norm(remoteIp) : "default");
        return _gates.GetOrAdd(primary, _ => new StationGate());
    }

    private static string Norm(string key) => key.Trim().ToLowerInvariant();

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

    private sealed class StationGate
    {
        public bool Locked { get; set; } = true;
        public string Guest { get; set; } = "";
        public int Minutes { get; set; }
        public DateTime UpdatedUtc { get; set; } = DateTime.UtcNow;
    }
}
