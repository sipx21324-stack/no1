using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace No1Admin;

public sealed class ErpApi
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(12) };
    public string BaseUrl { get; set; } = "http://45.146.241.163:3000";
    public string? SessionToken { get; private set; }

    public void SetToken(string? token)
    {
        SessionToken = token;
        _http.DefaultRequestHeaders.Remove("Authorization");
        _http.DefaultRequestHeaders.Remove("x-no1-session");
        if (!string.IsNullOrWhiteSpace(token))
        {
            _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            _http.DefaultRequestHeaders.Add("x-no1-session", token);
        }
    }

    public async Task<LoginUser> LoginAsync(string username, string password, CancellationToken ct = default)
    {
        using var res = await _http.PostAsJsonAsync(
            $"{BaseUrl.TrimEnd('/')}/api/auth/login",
            new { username, password },
            ct);
        var body = await res.Content.ReadFromJsonAsync<LoginResponse>(JsonOpts, ct)
                   ?? throw new InvalidOperationException("empty login response");
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException(body.Error ?? $"login failed ({(int)res.StatusCode})");
        if (string.IsNullOrWhiteSpace(body.SessionToken) || body.User is null)
            throw new InvalidOperationException("sessionToken/user missing");
        SetToken(body.SessionToken);
        return body.User;
    }

    public async Task<FloorLive> FloorAsync(CancellationToken ct = default)
    {
        using var res = await _http.GetAsync($"{BaseUrl.TrimEnd('/')}/api/dashboard/floor", ct);
        var text = await res.Content.ReadAsStringAsync(ct);
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException(ParseError(text) ?? $"floor failed ({(int)res.StatusCode})");
        return JsonSerializer.Deserialize<FloorLive>(text, JsonOpts)
               ?? throw new InvalidOperationException("floor parse failed");
    }

    public async Task OpenGuestAsync(string code, int minutes, string guestName, CancellationToken ct = default)
    {
        using var res = await _http.PostAsJsonAsync(
            $"{BaseUrl.TrimEnd('/')}/api/gamenet/stations/{code}/session",
            new { action = "open", mode = "guest", minutes, guestName },
            ct);
        await EnsureOk(res, "open");
    }

    public async Task CloseAsync(string code, CancellationToken ct = default)
    {
        using var res = await _http.PostAsJsonAsync(
            $"{BaseUrl.TrimEnd('/')}/api/gamenet/stations/{code}/session",
            new { action = "close" },
            ct);
        await EnsureOk(res, "close");
    }

    public async Task PauseAsync(string code, bool paused, CancellationToken ct = default)
    {
        using var res = await _http.PostAsJsonAsync(
            $"{BaseUrl.TrimEnd('/')}/api/gamenet/stations/{code}/pause",
            new { paused },
            ct);
        await EnsureOk(res, "pause");
    }

    public async Task<CreatedStation> CreateStationAsync(string code, string nameFa, string stationType = "pc", CancellationToken ct = default)
    {
        using var res = await _http.PostAsJsonAsync(
            $"{BaseUrl.TrimEnd('/')}/api/gamenet/stations",
            new { code, nameFa, stationType, ratePerHour = 60000, minPlayMinutes = 30 },
            ct);
        var text = await res.Content.ReadAsStringAsync(ct);
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException(ParseError(text) ?? $"create station failed ({(int)res.StatusCode})");
        return JsonSerializer.Deserialize<CreatedStation>(text, JsonOpts)
               ?? throw new InvalidOperationException("create station parse failed");
    }

    public async Task PushLauncherConfigAsync(string ip, StationPushConfig cfg, CancellationToken ct = default)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        using var res = await http.PostAsJsonAsync($"http://{ip}:17891/configure", cfg, ct);
        var text = await res.Content.ReadAsStringAsync(ct);
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException(ParseError(text) ?? $"configure failed ({(int)res.StatusCode})");
    }

    private static async Task EnsureOk(HttpResponseMessage res, string action)
    {
        var text = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode)
            throw new InvalidOperationException(ParseError(text) ?? $"{action} failed ({(int)res.StatusCode})");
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

public sealed class LoginResponse
{
    public bool? Ok { get; set; }
    public string? Error { get; set; }
    public string? SessionToken { get; set; }
    public LoginUser? User { get; set; }
}

public sealed class LoginUser
{
    public string Username { get; set; } = "";
    public string? FullName { get; set; }
    public string? RoleNameFa { get; set; }
}

public sealed class FloorLive
{
    public FloorCounts Counts { get; set; } = new();
    public List<Station> Stations { get; set; } = [];
    public string? ServerTime { get; set; }
}

public sealed class FloorCounts
{
    public int Open { get; set; }
    public int Locked { get; set; }
    public int Paused { get; set; }
    public int Offline { get; set; }
    public int Total { get; set; }
}

public sealed class CreatedStation
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public string? StationType { get; set; }
    public string? AgentToken { get; set; }
}

public sealed class StationPushConfig
{
    [JsonPropertyName("server")]
    public string Server { get; set; } = "http://45.146.241.163:3000";
    [JsonPropertyName("lanServer")]
    public string LanServer { get; set; } = "";
    [JsonPropertyName("stationCode")]
    public string StationCode { get; set; } = "";
    [JsonPropertyName("token")]
    public string Token { get; set; } = "";
    [JsonPropertyName("staffPin")]
    public string StaffPin { get; set; } = "919763";
}

public sealed class Station
{
    public string Code { get; set; } = "";
    public string? NameFa { get; set; }
    public string? StationType { get; set; }
    public string? FloorState { get; set; }
    public string? DisplayName { get; set; }
    public string? AccountUsername { get; set; }
    public long? RemainingMinutes { get; set; }
    public double? CreditBalance { get; set; }
    public string? LastHostname { get; set; }
    public string? LastIp { get; set; }
    public string? LinkMode { get; set; }
    public string? PerfEngine { get; set; }
    public long? NetworkMs { get; set; }
    public int? GpuUtil { get; set; }
    public int? GpuTempC { get; set; }
    public string? PerfSummary { get; set; }

    [JsonConverter(typeof(LocalIpsConverter))]
    public string? LocalIps { get; set; }

    public string Category
    {
        get
        {
            var t = (StationType ?? "").Trim().ToLowerInvariant();
            if (t is "tv" or "android-tv" or "android_tv" or "ps5")
                return "tv";
            return "pc"; // pc, vr, unknown -> show under PC network board by default; vr can stay with pcs
        }
    }

    public string NetworkText
    {
        get
        {
            var ips = string.IsNullOrWhiteSpace(LocalIps) ? "-" : LocalIps.Trim();
            var wan = string.IsNullOrWhiteSpace(LastIp) ? "-" : LastIp.Trim();
            var host = string.IsNullOrWhiteSpace(LastHostname) ? "-" : LastHostname.Trim();
            var link = string.IsNullOrWhiteSpace(LinkMode) ? "-" : LinkMode.Trim();
            return $"LAN: {ips}\nWAN/seen: {wan}   link: {link}\nhost: {host}";
        }
    }

    public string PerfText
    {
        get
        {
            if (!string.IsNullOrWhiteSpace(PerfSummary))
                return PerfSummary!;
            var eng = string.IsNullOrWhiteSpace(PerfEngine) ? "-" : PerfEngine.ToUpperInvariant();
            var net = NetworkMs is null ? "net:-" : $"net:{NetworkMs}ms";
            var gpu = GpuUtil is null && GpuTempC is null
                ? "gpu:-"
                : $"gpu:{GpuUtil?.ToString() ?? "-"}% {GpuTempC?.ToString() ?? "-"}°C";
            return $"[{eng}] {net} · {gpu}";
        }
    }
}

/// <summary>Accepts localIps as string or string[].</summary>
public sealed class LocalIpsConverter : JsonConverter<string?>
{
    public override string? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.Null) return null;
        if (reader.TokenType == JsonTokenType.String) return reader.GetString();
        if (reader.TokenType == JsonTokenType.StartArray)
        {
            var list = new List<string>();
            while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
            {
                if (reader.TokenType == JsonTokenType.String)
                {
                    var s = reader.GetString();
                    if (!string.IsNullOrWhiteSpace(s)) list.Add(s);
                }
            }
            return list.Count == 0 ? null : string.Join(", ", list);
        }
        reader.Skip();
        return null;
    }

    public override void Write(Utf8JsonWriter writer, string? value, JsonSerializerOptions options)
        => writer.WriteStringValue(value);
}
