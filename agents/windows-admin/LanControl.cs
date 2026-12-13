using System.Net.Http.Json;
using System.Text.Json;

namespace No1Admin;

/// <summary>Open/close stations over LAN (port 17891) — no ERP required.</summary>
public static class LanControl
{
    public const int Port = 17891;

    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    public static async Task<LanStatus?> ProbeAsync(string ip, CancellationToken ct = default)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
        foreach (var url in Urls(ip, "/discover", "/status", "/"))
        {
            try
            {
                using var res = await http.GetAsync(url, ct);
                if (!res.IsSuccessStatusCode) continue;
                var text = await res.Content.ReadAsStringAsync(ct);
                var st = JsonSerializer.Deserialize<LanStatus>(text, JsonOpts);
                if (st is null) continue;
                if (!string.Equals(st.App, "no1-launcher", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(st.App, "no1-tv", StringComparison.OrdinalIgnoreCase))
                    continue;
                st.Ip = ip;
                return st;
            }
            catch { }
        }
        return null;
    }

    public static async Task OpenAsync(string ip, int minutes, string guest, CancellationToken ct = default)
    {
        await PostSessionAsync(ip, new { action = "open", minutes, guestName = guest, guest }, ct);
    }

    public static async Task CloseAsync(string ip, CancellationToken ct = default)
    {
        await PostSessionAsync(ip, new { action = "close" }, ct);
    }

    public static async Task ActivateAsync(string ip, CancellationToken ct = default)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
        Exception? last = null;
        foreach (var url in Urls(ip, "/activate", "/ping", "/discover"))
        {
            try
            {
                if (url.EndsWith("/discover"))
                {
                    using var get = await http.GetAsync(url, ct);
                    if (get.IsSuccessStatusCode) return;
                    last = new InvalidOperationException($"activate failed ({(int)get.StatusCode})");
                    continue;
                }
                using var res = await http.PostAsync(url, null, ct);
                if (res.IsSuccessStatusCode) return;
                last = new InvalidOperationException($"activate failed ({(int)res.StatusCode})");
            }
            catch (Exception ex) { last = ex; }
        }
        throw last ?? new InvalidOperationException("activate unreachable");
    }

    private static async Task PostSessionAsync(string ip, object body, CancellationToken ct)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
        Exception? last = null;
        foreach (var url in Urls(ip, "/session"))
        {
            try
            {
                using var res = await http.PostAsJsonAsync(url, body, ct);
                var text = await res.Content.ReadAsStringAsync(ct);
                if (res.IsSuccessStatusCode) return;
                last = new InvalidOperationException(ParseError(text) ?? $"LAN control failed ({(int)res.StatusCode})");
            }
            catch (Exception ex)
            {
                last = ex;
            }
        }
        throw last ?? new InvalidOperationException("LAN control unreachable — لانچر روی آن سیستم روشن است؟");
    }

    private static IEnumerable<string> Urls(string ip, params string[] paths)
    {
        var host = string.Equals(ip, "127.0.0.1", StringComparison.Ordinal) || IsLocalIp(ip)
            ? new[] { "127.0.0.1", ip }
            : new[] { ip };
        foreach (var h in host.Distinct(StringComparer.OrdinalIgnoreCase))
        foreach (var p in paths)
            yield return $"http://{h}:{Port}{p}";
    }

    private static bool IsLocalIp(string ip)
    {
        try
        {
            return NetworkScanner.LocalSubnets().Any(s => s.Ip.ToString() == ip);
        }
        catch { return false; }
    }

    private static string? ParseError(string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            if (doc.RootElement.TryGetProperty("error", out var err))
                return err.GetString();
        }
        catch { }
        return null;
    }
}

public sealed class LanStatus
{
    public string? App { get; set; }
    public string? Kind { get; set; }
    public string? Hostname { get; set; }
    public string? StationCode { get; set; }
    public string? Version { get; set; }
    public bool Configured { get; set; }
    public bool Locked { get; set; } = true;
    public string? FloorState { get; set; }
    public bool LanControl { get; set; }
    public string Ip { get; set; } = "";
}
