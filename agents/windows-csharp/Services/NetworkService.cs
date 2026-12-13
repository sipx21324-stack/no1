using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace No1Launcher.Services;

public enum LinkMode
{
    Offline,
    Lan,
    Wan
}

public sealed class NetworkService
{
    private static readonly HttpClient HealthClient = CreateClient(TimeSpan.FromSeconds(2));

    public string ActiveServer { get; private set; } = "";
    public LinkMode LinkMode { get; private set; } = LinkMode.Offline;

    public IReadOnlyList<string> GetLocalIPv4()
    {
        var ips = new List<string>();
        try
        {
            foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.OperationalStatus != OperationalStatus.Up)
                    continue;
                if (nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
                    continue;

                foreach (var addr in nic.GetIPProperties().UnicastAddresses)
                {
                    if (addr.Address.AddressFamily != AddressFamily.InterNetwork)
                        continue;
                    var ip = addr.Address.ToString();
                    if (ip.StartsWith("127.") || ip.StartsWith("169.254."))
                        continue;
                    if (!ips.Contains(ip))
                        ips.Add(ip);
                }
            }
        }
        catch
        {
            // keep empty
        }

        return ips;
    }

    public async Task SelectServerAsync(string? lanServer, string wanServer, CancellationToken ct = default)
    {
        if (!string.IsNullOrWhiteSpace(lanServer) && await IsHealthyAsync(lanServer, ct))
        {
            ActiveServer = lanServer.TrimEnd('/');
            LinkMode = LinkMode.Lan;
            return;
        }

        if (!string.IsNullOrWhiteSpace(wanServer) && await IsHealthyAsync(wanServer, ct))
        {
            ActiveServer = wanServer.TrimEnd('/');
            LinkMode = LinkMode.Wan;
            return;
        }

        LinkMode = LinkMode.Offline;
    }

    public string LinkLabel() => LinkMode switch
    {
        LinkMode.Lan => "intranet",
        LinkMode.Wan => "internet",
        _ => "offline"
    };

    private static async Task<bool> IsHealthyAsync(string url, CancellationToken ct)
    {
        try
        {
            using var res = await HealthClient.GetAsync(url.TrimEnd('/') + "/api/health", ct);
            return (int)res.StatusCode == 200;
        }
        catch
        {
            return false;
        }
    }

    private static HttpClient CreateClient(TimeSpan timeout)
    {
        return new HttpClient
        {
            Timeout = timeout
        };
    }
}
