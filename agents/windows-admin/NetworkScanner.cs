using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.RegularExpressions;

namespace No1Admin;

public sealed class LanDevice
{
    public string Ip { get; init; } = "";
    public string Mac { get; init; } = "";
    public string Hostname { get; set; } = "";
    public bool Alive { get; init; }
    public string Nic { get; init; } = "";
    public string MatchedStation { get; set; } = "";
    public bool HasLauncher { get; set; }
    public bool LauncherConfigured { get; set; }
    public string LauncherStation { get; set; } = "";
    public string LauncherHost { get; set; } = "";
    public bool LauncherLocked { get; set; } = true;
    public bool LanControl { get; set; }
    public string LauncherVersion { get; set; } = "";
    public bool IsAdminPc { get; set; }
    /// <summary>admin | pc | tv | other</summary>
    public string Kind { get; set; } = "other";
    public string FriendlyName { get; set; } = "";
    public bool OnWifi { get; set; }
}

public sealed class WifiNetworkInfo
{
    public string Ssid { get; init; } = "";
    public string Signal { get; init; } = "";
    public string Radio { get; init; } = "";
    public string Security { get; init; } = "";
}

public static class NetworkScanner
{
    private static readonly Regex ArpLine = new(
        @"^\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F\-]{11,17})\s+(\w+)",
        RegexOptions.Compiled);

    public static IReadOnlyList<(string Nic, IPAddress Ip, int Prefix)> LocalSubnets()
    {
        var list = new List<(string, IPAddress, int)>();
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.OperationalStatus != OperationalStatus.Up) continue;
            if (nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
                continue;
            var name = nic.Name ?? "";
            if (name.Contains("singbox", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("vpn", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("tun", StringComparison.OrdinalIgnoreCase))
                continue;

            foreach (var addr in nic.GetIPProperties().UnicastAddresses)
            {
                if (addr.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                var ip = addr.Address.ToString();
                if (ip.StartsWith("127.") || ip.StartsWith("169.254.")) continue;
                var prefix = addr.PrefixLength;
                if (prefix is < 16 or > 30) continue;
                // avoid huge scans
                if (prefix < 24) prefix = 24;
                list.Add((nic.Name ?? "nic", addr.Address, prefix));
            }
        }
        return list;
    }

    public static async Task<List<LanDevice>> ScanAsync(
        IProgress<string>? progress = null,
        CancellationToken ct = default)
    {
        var subnets = LocalSubnets();
        if (subnets.Count == 0)
            return [];

        var targets = new HashSet<string>(StringComparer.Ordinal);
        var nicByIp = new Dictionary<string, string>(StringComparer.Ordinal);
        var selfIps = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (nic, ip, prefix) in subnets)
        {
            selfIps.Add(ip.ToString());
            targets.Add(ip.ToString()); // always include this admin PC
            nicByIp[ip.ToString()] = nic;
            foreach (var host in EnumerateHosts(ip, prefix))
            {
                targets.Add(host);
                nicByIp[host] = nic;
            }
            progress?.Report($"subnet {ip}/{prefix} on {nic}");
        }

        // Seed from current ARP so quiet devices still appear after a short ping wave.
        var arpBefore = ReadArpTable();
        foreach (var kv in arpBefore)
        {
            targets.Add(kv.Key);
            nicByIp.TryAdd(kv.Key, "arp");
        }

        progress?.Report($"ping {targets.Count} hosts...");
        var alive = new ConcurrentDictionary<string, bool>(StringComparer.Ordinal);
        foreach (var ip in selfIps) alive[ip] = true; // this PC is always alive
        await Parallel.ForEachAsync(
            targets,
            new ParallelOptions { MaxDegreeOfParallelism = 64, CancellationToken = ct },
            async (ip, token) =>
            {
                if (selfIps.Contains(ip)) return;
                try
                {
                    using var ping = new Ping();
                    var reply = await ping.SendPingAsync(ip, 400);
                    if (reply.Status == IPStatus.Success)
                        alive[ip] = true;
                }
                catch
                {
                    // ignore
                }
            });

        // Refresh ARP after ping sweep.
        var arp = ReadArpTable();
        foreach (var kv in arp)
            alive.TryAdd(kv.Key, true);

        var devices = new List<LanDevice>();
        foreach (var ip in alive.Keys.OrderBy(ParseIp).ThenBy(s => s))
        {
            arp.TryGetValue(ip, out var mac);
            nicByIp.TryGetValue(ip, out var nic);
            var isSelf = selfIps.Contains(ip);
            devices.Add(new LanDevice
            {
                Ip = ip,
                Mac = mac ?? "",
                Alive = true,
                Nic = isSelf ? "THIS-PC" : (nic ?? ""),
                Hostname = isSelf ? Environment.MachineName : "",
                IsAdminPc = isSelf,
                Kind = isSelf ? "admin" : "other",
                FriendlyName = isSelf ? $"ADMIN / {Environment.MachineName}" : "",
            });
        }

        progress?.Report($"resolve hostnames ({devices.Count})...");
        await Parallel.ForEachAsync(
            devices,
            new ParallelOptions { MaxDegreeOfParallelism = 16, CancellationToken = ct },
            async (dev, token) =>
            {
                try
                {
                    using var cts = CancellationTokenSource.CreateLinkedTokenSource(token);
                    cts.CancelAfter(700);
                    var entry = await Dns.GetHostEntryAsync(dev.Ip, cts.Token);
                    if (!string.IsNullOrWhiteSpace(entry.HostName))
                        dev.Hostname = entry.HostName;
                }
                catch
                {
                    // no PTR
                }
            });

        progress?.Report($"probe NO1 launchers ({devices.Count})...");
        using var http = new HttpClient { Timeout = TimeSpan.FromMilliseconds(900) };
        await Parallel.ForEachAsync(
            devices,
            new ParallelOptions { MaxDegreeOfParallelism = 32, CancellationToken = ct },
            async (dev, token) =>
            {
                var urls = dev.IsAdminPc
                    ? new[] { $"http://127.0.0.1:17891/discover", $"http://{dev.Ip}:17891/discover" }
                    : new[] { $"http://{dev.Ip}:17891/discover" };

                foreach (var url in urls)
                {
                    try
                    {
                        using var res = await http.GetAsync(url, token);
                        if (!res.IsSuccessStatusCode) continue;
                        var json = await res.Content.ReadAsStringAsync(token);
                        using var doc = System.Text.Json.JsonDocument.Parse(json);
                        var root = doc.RootElement;
                        if (root.TryGetProperty("app", out var app) &&
                            string.Equals(app.GetString(), "no1-launcher", StringComparison.OrdinalIgnoreCase))
                        {
                            dev.HasLauncher = true;
                            if (root.TryGetProperty("configured", out var conf) &&
                                conf.ValueKind == System.Text.Json.JsonValueKind.True)
                                dev.LauncherConfigured = true;
                            if (root.TryGetProperty("stationCode", out var code))
                                dev.LauncherStation = code.GetString() ?? "";
                            if (root.TryGetProperty("hostname", out var host))
                                dev.LauncherHost = host.GetString() ?? "";
                            if (root.TryGetProperty("version", out var ver))
                                dev.LauncherVersion = ver.GetString() ?? "";
                            if (root.TryGetProperty("locked", out var lk))
                                dev.LauncherLocked = lk.ValueKind != System.Text.Json.JsonValueKind.False;
                            if (root.TryGetProperty("floorState", out var fs))
                            {
                                var state = fs.GetString() ?? "";
                                if (state.Equals("open", StringComparison.OrdinalIgnoreCase))
                                    dev.LauncherLocked = false;
                                else if (state.Equals("locked", StringComparison.OrdinalIgnoreCase))
                                    dev.LauncherLocked = true;
                            }
                            if (root.TryGetProperty("lanControl", out var lc) &&
                                lc.ValueKind == System.Text.Json.JsonValueKind.True)
                                dev.LanControl = true;
                            // older launchers still accept /session after update; mark controllable if discover ok
                            if (root.TryGetProperty("kind", out var kindEl))
                            {
                                var k = kindEl.GetString() ?? "";
                                if (k.Equals("tv", StringComparison.OrdinalIgnoreCase) ||
                                    k.Equals("android-tv", StringComparison.OrdinalIgnoreCase))
                                    dev.Kind = "tv";
                            }
                            if (string.IsNullOrWhiteSpace(dev.Hostname) && !string.IsNullOrWhiteSpace(dev.LauncherHost))
                                dev.Hostname = dev.LauncherHost;
                            break;
                        }
                    }
                    catch
                    {
                        // try next url
                    }
                }
            });

        progress?.Report($"probe Android/Cast TVs ({devices.Count})...");
        await Parallel.ForEachAsync(
            devices.Where(d => !d.IsAdminPc),
            new ParallelOptions { MaxDegreeOfParallelism = 24, CancellationToken = ct },
            async (dev, token) =>
            {
                try
                {
                    using var res = await http.GetAsync($"http://{dev.Ip}:8008/setup/eureka_info", token);
                    if (!res.IsSuccessStatusCode) return;
                    var json = await res.Content.ReadAsStringAsync(token);
                    using var doc = System.Text.Json.JsonDocument.Parse(json);
                    var root = doc.RootElement;
                    var name = root.TryGetProperty("name", out var n) ? n.GetString() : null;
                    var eth = root.TryGetProperty("ethernet_connected", out var e) && e.ValueKind == System.Text.Json.JsonValueKind.True;
                    var connected = !root.TryGetProperty("connected", out var c) || c.ValueKind != System.Text.Json.JsonValueKind.False;
                    if (!connected && string.IsNullOrWhiteSpace(name)) return;

                    dev.Kind = "tv";
                    if (!string.IsNullOrWhiteSpace(name))
                    {
                        dev.FriendlyName = name!;
                        if (string.IsNullOrWhiteSpace(dev.Hostname) || dev.Hostname.Contains(".", StringComparison.Ordinal))
                            dev.Hostname = name!;
                    }
                    else
                    {
                        dev.FriendlyName = "Android/Cast TV";
                    }
                    dev.OnWifi = !eth;
                }
                catch
                {
                    // not a cast TV
                }

                if (dev.HasLauncher && dev.Kind == "other")
                    dev.Kind = "pc";
            });

        foreach (var d in devices)
        {
            if (d.IsAdminPc) { d.Kind = "admin"; continue; }
            if (d.Kind == "tv") continue;
            if (d.HasLauncher) d.Kind = "pc";
        }

        progress?.Report(
            $"found {devices.Count} devices / launcher {devices.Count(d => d.HasLauncher)} / TV {devices.Count(d => d.Kind == "tv")}");
        return devices;
    }

    public static List<WifiNetworkInfo> ListWifiNetworks()
    {
        var list = new List<WifiNetworkInfo>();
        try
        {
            var hasWifi = NetworkInterface.GetAllNetworkInterfaces().Any(n =>
            {
                var name = (n.Name + " " + n.Description).ToLowerInvariant();
                return name.Contains("wi-fi") || name.Contains("wifi") || name.Contains("wireless") || name.Contains("802.11");
            });
            if (!hasWifi) return list;

            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = "net",
                    Arguments = "start WlanSvc",
                    CreateNoWindow = true,
                    UseShellExecute = false
                })?.WaitForExit(5000);
            }
            catch { }

            var psi = new ProcessStartInfo
            {
                FileName = "netsh",
                Arguments = "wlan show networks mode=bssid",
                RedirectStandardOutput = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            using var p = Process.Start(psi);
            if (p is null) return list;
            var output = p.StandardOutput.ReadToEnd();
            p.WaitForExit(8000);

            string? ssid = null, signal = null, radio = null, auth = null;
            foreach (var raw in output.Split('\n'))
            {
                var line = raw.Trim();
                if (line.StartsWith("SSID ", StringComparison.OrdinalIgnoreCase) && line.Contains(':'))
                {
                    if (!string.IsNullOrWhiteSpace(ssid))
                    {
                        list.Add(new WifiNetworkInfo
                        {
                            Ssid = ssid,
                            Signal = signal ?? "-",
                            Radio = radio ?? "-",
                            Security = auth ?? "-"
                        });
                    }
                    ssid = line[(line.IndexOf(':') + 1)..].Trim();
                    signal = radio = auth = null;
                }
                else if (line.StartsWith("Signal", StringComparison.OrdinalIgnoreCase) && line.Contains(':'))
                    signal = line[(line.IndexOf(':') + 1)..].Trim();
                else if (line.StartsWith("Radio type", StringComparison.OrdinalIgnoreCase) && line.Contains(':'))
                    radio = line[(line.IndexOf(':') + 1)..].Trim();
                else if (line.StartsWith("Authentication", StringComparison.OrdinalIgnoreCase) && line.Contains(':'))
                    auth = line[(line.IndexOf(':') + 1)..].Trim();
            }
            if (!string.IsNullOrWhiteSpace(ssid))
            {
                list.Add(new WifiNetworkInfo
                {
                    Ssid = ssid!,
                    Signal = signal ?? "-",
                    Radio = radio ?? "-",
                    Security = auth ?? "-"
                });
            }
        }
        catch
        {
            // no wifi capability
        }
        return list;
    }

    public static void MatchStations(IEnumerable<LanDevice> devices, IEnumerable<Station> stations)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in stations)
        {
            void add(string? ip)
            {
                if (string.IsNullOrWhiteSpace(ip)) return;
                foreach (var part in ip.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                    map[part] = s.Code;
            }
            add(s.LastIp);
            add(s.LocalIps);
        }

        foreach (var d in devices)
        {
            if (map.TryGetValue(d.Ip, out var code))
                d.MatchedStation = code;
        }
    }

    private static IEnumerable<string> EnumerateHosts(IPAddress ip, int prefix)
    {
        var bytes = ip.GetAddressBytes();
        if (BitConverter.IsLittleEndian) Array.Reverse(bytes);
        var addr = BitConverter.ToUInt32(bytes, 0);
        var mask = prefix == 0 ? 0u : uint.MaxValue << (32 - prefix);
        var network = addr & mask;
        var broadcast = network | ~mask;
        var start = network + 1;
        var end = broadcast - 1;
        // safety: max 254 hosts per subnet slice
        var count = 0;
        for (var cur = start; cur <= end && count < 254; cur++, count++)
        {
            var b = BitConverter.GetBytes(cur);
            if (BitConverter.IsLittleEndian) Array.Reverse(b);
            yield return new IPAddress(b).ToString();
        }
    }

    private static Dictionary<string, string> ReadArpTable()
    {
        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = "arp",
                Arguments = "-a",
                RedirectStandardOutput = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            using var p = Process.Start(psi);
            if (p is null) return map;
            var output = p.StandardOutput.ReadToEnd();
            p.WaitForExit(3000);
            foreach (var line in output.Split('\n'))
            {
                var m = ArpLine.Match(line);
                if (!m.Success) continue;
                var ip = m.Groups[1].Value;
                var mac = m.Groups[2].Value.Replace('-', ':').ToLowerInvariant();
                if (mac is "ff:ff:ff:ff:ff:ff" or "00:00:00:00:00:00") continue;
                if (ip.EndsWith(".255")) continue;
                map[ip] = mac;
            }
        }
        catch
        {
            // ignore
        }
        return map;
    }

    private static long ParseIp(string ip)
    {
        if (!IPAddress.TryParse(ip, out var addr)) return long.MaxValue;
        var b = addr.GetAddressBytes();
        if (b.Length != 4) return long.MaxValue;
        return ((long)b[0] << 24) | ((long)b[1] << 16) | ((long)b[2] << 8) | b[3];
    }
}
