using System.Text.Json.Serialization;

namespace No1Launcher.Models;

public sealed class AgentResponse
{
    [JsonPropertyName("lock")]
    public bool? Lock { get; set; }

    [JsonPropertyName("balance")]
    public object? Balance { get; set; }

    [JsonPropertyName("error")]
    public string? Error { get; set; }

    [JsonPropertyName("catalog")]
    public Catalog? Catalog { get; set; }
}

public sealed class Catalog
{
    [JsonPropertyName("stationType")]
    public string? StationType { get; set; }

    [JsonPropertyName("categories")]
    public List<GameCategory> Categories { get; set; } = [];
}

public sealed class GameCategory
{
    [JsonPropertyName("nameFa")]
    public string? NameFa { get; set; }

    [JsonPropertyName("name")]
    public string? Name { get; set; }

    [JsonPropertyName("games")]
    public List<GameItem> Games { get; set; } = [];
}

public sealed class GameItem
{
    [JsonPropertyName("name")]
    public string? Name { get; set; }
}

public sealed class AgentResult
{
    public int Status { get; init; }
    public AgentResponse Body { get; init; } = new();
}
