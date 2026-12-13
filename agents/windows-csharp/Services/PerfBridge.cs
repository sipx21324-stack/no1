using System.Diagnostics;
using System.Text.Json;

namespace No1Launcher.Services;

public sealed class PerfBridge
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    public async Task<PerfReport> CollectAsync(string erpBaseUrl, CancellationToken ct = default)
    {
        var fromRust = await TryRustAsync(erpBaseUrl, ct);
        if (fromRust is not null) return fromRust;
        return await CollectCsharpAsync(erpBaseUrl, ct);
    }

    private static async Task<PerfReport?> TryRustAsync(string erpBaseUrl, CancellationToken ct)
    {
        try
        {
            var exe = ResolveRustExe();
            if (exe is null) return null;

            using var proc = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = exe,
                    Arguments = $"\"{erpBaseUrl.TrimEnd('/')}\"",
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true
                }
            };
            proc.Start();
            var stdout = await proc.StandardOutput.ReadToEndAsync(ct);
            await proc.WaitForExitAsync(ct);
            if (proc.ExitCode != 0 || string.IsNullOrWhiteSpace(stdout)) return null;
            var report = JsonSerializer.Deserialize<PerfReport>(stdout.Trim(), JsonOpts);
            if (report is null) return null;
            report.Engine = "rust";
            return report;
        }
        catch
        {
            return null;
        }
    }

    private static string? ResolveRustExe()
    {
        var names = new[] { "no1-perf.exe", "no1-perf" };
        var dirs = new[]
        {
            AppContext.BaseDirectory,
            Path.Combine(AppContext.BaseDirectory, "perf"),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "no1-perf", "target", "release")),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "no1-perf", "target", "debug")),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Documents", "no1Luncher", "no1-perf", "target", "release")
        };

        foreach (var dir in dirs)
        {
            foreach (var name in names)
            {
                var path = Path.Combine(dir, name);
                if (File.Exists(path)) return path;
            }
        }

        return null;
    }

    public static async Task<PerfReport> CollectCsharpAsync(string erpBaseUrl, CancellationToken ct = default)
    {
        var target = erpBaseUrl.TrimEnd('/');
        var health = target + "/api/health";
        long? ms = null;
        var ok = false;
        var sw = Stopwatch.StartNew();
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
            using var res = await http.GetAsync(health, ct);
            ms = sw.ElapsedMilliseconds;
            ok = res.IsSuccessStatusCode;
        }
        catch
        {
            ms = sw.ElapsedMilliseconds;
            ok = false;
        }

        var networkLabel = (!ok, ms) switch
        {
            (true, _) => "قطع / بدون پاسخ",
            (_, long n) when n < 40 => $"عالی · {n}ms",
            (_, long n) when n < 100 => $"خوب · {n}ms",
            (_, long n) when n < 200 => $"متوسط · {n}ms",
            (_, long n) => $"کند · {n}ms",
            _ => "نامشخص"
        };

        var gpu = ReadNvidia();
        var gpuLabel = gpu is null
            ? "GPU یافت نشد (nvidia-smi)"
            : $"{gpu.Name} · GPU {gpu.Util?.ToString() ?? "-"}% · {gpu.Temp?.ToString() ?? "-"}°C";

        return new PerfReport
        {
            Engine = "csharp",
            Ts = DateTimeOffset.UtcNow.ToUnixTimeSeconds(),
            Target = target,
            NetworkMs = ms,
            NetworkOk = ok,
            NetworkLabel = networkLabel,
            GpuName = gpu?.Name,
            GpuUtil = gpu?.Util,
            GpuTempC = gpu?.Temp,
            VramUsedMb = gpu?.VramUsed,
            VramTotalMb = gpu?.VramTotal,
            GpuLabel = gpuLabel,
            Summary = $"شبکه: {networkLabel} | {gpuLabel}"
        };
    }

    private static NvidiaInfo? ReadNvidia()
    {
        try
        {
            using var proc = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = "nvidia-smi",
                    Arguments = "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total --format=csv,noheader,nounits",
                    RedirectStandardOutput = true,
                    UseShellExecute = false,
                    CreateNoWindow = true
                }
            };
            proc.Start();
            var line = proc.StandardOutput.ReadLine();
            proc.WaitForExit(2000);
            if (string.IsNullOrWhiteSpace(line)) return null;
            var parts = line.Split(',').Select(p => p.Trim()).ToArray();
            if (parts.Length < 5) return null;
            return new NvidiaInfo(
                parts[0],
                int.TryParse(parts[1], out var u) ? u : null,
                int.TryParse(parts[2], out var t) ? t : null,
                int.TryParse(parts[3], out var vu) ? vu : null,
                int.TryParse(parts[4], out var vt) ? vt : null);
        }
        catch
        {
            return null;
        }
    }

    private sealed record NvidiaInfo(string Name, int? Util, int? Temp, int? VramUsed, int? VramTotal);
}
