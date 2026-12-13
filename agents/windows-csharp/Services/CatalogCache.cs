using System.Text.Json;
using No1Launcher.Models;

namespace No1Launcher.Services;

public static class CatalogCache
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        WriteIndented = true
    };

    public static string CacheDir => Path.Combine(AppContext.BaseDirectory, "cache");
    public static string CachePath => Path.Combine(CacheDir, "catalog.json");

    public static void Save(Catalog? catalog)
    {
        if (catalog is null) return;
        Directory.CreateDirectory(CacheDir);
        File.WriteAllText(CachePath, JsonSerializer.Serialize(catalog, JsonOptions));
    }

    public static Catalog? Read()
    {
        try
        {
            if (!File.Exists(CachePath)) return null;
            return JsonSerializer.Deserialize<Catalog>(File.ReadAllText(CachePath), JsonOptions);
        }
        catch
        {
            return null;
        }
    }

    public static string Format(Catalog? catalog)
    {
        if (catalog is null)
            return "Game list has not arrived from ERP.";

        var lines = new List<string> { $"Station type: {catalog.StationType}" };
        if (catalog.Categories.Count == 0)
            lines.Add("No games for this station yet.");

        foreach (var category in catalog.Categories)
        {
            var title = string.IsNullOrWhiteSpace(category.NameFa) ? category.Name : category.NameFa;
            var names = string.Join(", ", category.Games.Select(g => g.Name).Where(n => !string.IsNullOrWhiteSpace(n)));
            if (string.IsNullOrWhiteSpace(names)) names = "-";
            lines.Add($"{title}: {names}");
        }

        return string.Join(Environment.NewLine, lines);
    }
}
