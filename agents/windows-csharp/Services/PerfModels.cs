using System.Text.Json.Serialization;

namespace No1Launcher.Services;

public sealed class PerfReport
{
    [JsonPropertyName("engine")]
    public string Engine { get; set; } = "unknown";

    [JsonPropertyName("ts")]
    public long Ts { get; set; }

    [JsonPropertyName("target")]
    public string Target { get; set; } = "";

    [JsonPropertyName("network_ms")]
    public long? NetworkMs { get; set; }

    [JsonPropertyName("network_ok")]
    public bool NetworkOk { get; set; }

    [JsonPropertyName("network_label")]
    public string NetworkLabel { get; set; } = "";

    [JsonPropertyName("gpu_name")]
    public string? GpuName { get; set; }

    [JsonPropertyName("gpu_util")]
    public int? GpuUtil { get; set; }

    [JsonPropertyName("gpu_temp_c")]
    public int? GpuTempC { get; set; }

    [JsonPropertyName("vram_used_mb")]
    public int? VramUsedMb { get; set; }

    [JsonPropertyName("vram_total_mb")]
    public int? VramTotalMb { get; set; }

    [JsonPropertyName("gpu_label")]
    public string GpuLabel { get; set; } = "";

    [JsonPropertyName("summary")]
    public string Summary { get; set; } = "";

    public string EngineBadge =>
        Engine.Equals("rust", StringComparison.OrdinalIgnoreCase) ? "RUST" : "C#";

    public Color NetworkColor
    {
        get
        {
            if (!NetworkOk || NetworkMs is null) return Color.FromArgb(180, 50, 50);
            if (NetworkMs < 40) return Color.FromArgb(34, 160, 90);
            if (NetworkMs < 100) return Color.FromArgb(70, 170, 110);
            if (NetworkMs < 200) return Color.FromArgb(200, 140, 40);
            return Color.FromArgb(200, 80, 50);
        }
    }

    public Color GpuColor
    {
        get
        {
            if (GpuUtil is null && GpuTempC is null) return Color.FromArgb(110, 110, 120);
            if ((GpuTempC ?? 0) >= 85 || (GpuUtil ?? 0) >= 95) return Color.FromArgb(200, 60, 50);
            if ((GpuTempC ?? 0) >= 75 || (GpuUtil ?? 0) >= 80) return Color.FromArgb(200, 140, 40);
            return Color.FromArgb(34, 160, 90);
        }
    }
}
