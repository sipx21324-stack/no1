using System.Text.Json.Serialization;

namespace No1Launcher.Models;

public sealed class StationConfig
{
    [JsonPropertyName("server")]
    public string Server { get; set; } = "";

    [JsonPropertyName("lanServer")]
    public string LanServer { get; set; } = "";

    [JsonPropertyName("stationCode")]
    public string StationCode { get; set; } = "";

    [JsonPropertyName("token")]
    public string Token { get; set; } = "";

    [JsonPropertyName("staffPin")]
    public string StaffPin { get; set; } = "";
}
