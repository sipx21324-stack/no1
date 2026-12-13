using System.Net;
using System.Text;
using System.Text.Json;
using No1Launcher.Models;

namespace No1Launcher.Services;

public sealed class ErpClient
{
    public const string LauncherVersion = "1.1-perf";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly NetworkService _network;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(8) };

    public ErpClient(NetworkService network)
    {
        _network = network;
    }

    public async Task<AgentResult> SendAsync(
        Dictionary<string, object?> payload,
        PerfReport? perf = null,
        CancellationToken ct = default)
    {
        payload["hostname"] = Environment.MachineName;
        payload["os"] = "windows";
        payload["localIps"] = _network.GetLocalIPv4().ToArray();
        payload["linkMode"] = _network.LinkMode switch
        {
            LinkMode.Lan => "lan",
            LinkMode.Wan => "wan",
            _ => "offline"
        };
        payload["launcherVersion"] = LauncherVersion;
        if (perf is not null)
        {
            payload["perf"] = new Dictionary<string, object?>
            {
                ["engine"] = perf.Engine,
                ["networkMs"] = perf.NetworkMs,
                ["networkOk"] = perf.NetworkOk,
                ["networkLabel"] = perf.NetworkLabel,
                ["gpuName"] = perf.GpuName,
                ["gpuUtil"] = perf.GpuUtil,
                ["gpuTempC"] = perf.GpuTempC,
                ["vramUsedMb"] = perf.VramUsedMb,
                ["vramTotalMb"] = perf.VramTotalMb,
                ["gpuLabel"] = perf.GpuLabel,
                ["summary"] = perf.Summary
            };
        }

        if (_network.LinkMode == LinkMode.Offline || string.IsNullOrWhiteSpace(_network.ActiveServer))
        {
            return new AgentResult
            {
                Status = 0,
                Body = new AgentResponse { Error = "server unreachable" }
            };
        }

        var json = JsonSerializer.Serialize(payload);
        var content = new StringContent(json, Encoding.UTF8, "application/json");
        var url = _network.ActiveServer.TrimEnd('/') + "/api/gamenet/agent";

        try
        {
            using var res = await _http.PostAsync(url, content, ct);
            var text = await res.Content.ReadAsStringAsync(ct);
            var body = SafeParse(text);
            return new AgentResult { Status = (int)res.StatusCode, Body = body };
        }
        catch (HttpRequestException ex) when (ex.StatusCode is HttpStatusCode status)
        {
            return new AgentResult
            {
                Status = (int)status,
                Body = new AgentResponse { Error = ex.Message }
            };
        }
        catch
        {
            return new AgentResult
            {
                Status = 0,
                Body = new AgentResponse { Error = "server unreachable" }
            };
        }
    }

    private static AgentResponse SafeParse(string text)
    {
        try
        {
            return JsonSerializer.Deserialize<AgentResponse>(text, JsonOptions) ?? new AgentResponse();
        }
        catch
        {
            return new AgentResponse { Error = text };
        }
    }
}
