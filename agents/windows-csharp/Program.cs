using System.Text.Json;
using No1Launcher.Models;

namespace No1Launcher;

static class Program
{
    public const string AppVersion = "2.1";

    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => LogFatal("UI", e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
            LogFatal("Domain", e.ExceptionObject as Exception ?? new Exception("" + e.ExceptionObject));

        StationConfig config;
        try
        {
            config = LoadOrCreateConfig();
        }
        catch (Exception ex)
        {
            LogFatal("Config", ex);
            MessageBox.Show(ex.Message, "NO1", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        try
        {
            Application.Run(new MainForm(config));
        }
        catch (Exception ex)
        {
            LogFatal("Run", ex);
            MessageBox.Show("Launcher crashed:\n" + ex.Message + "\n\nLog: %LOCALAPPDATA%\\NO1\\launcher.log",
                "NO1", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    public static void LogFatal(string where, Exception ex)
    {
        try
        {
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NO1");
            Directory.CreateDirectory(dir);
            File.AppendAllText(
                Path.Combine(dir, "launcher.log"),
                $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {where}: {ex}\r\n");
        }
        catch { }
    }

    static StationConfig LoadOrCreateConfig()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "station.json");
        if (!File.Exists(path))
        {
            var code = "pc-" + new string(Environment.MachineName.ToLowerInvariant()
                .Where(ch => char.IsAsciiLetterOrDigit(ch)).ToArray());
            if (code.Length < 4) code = "pc-pc";
            if (code.Length > 32) code = code[..32];

            var pending = new StationConfig
            {
                Server = "http://45.146.241.163:3000",
                LanServer = "",
                StationCode = code,
                Token = "PENDING",
                StaffPin = "919763"
            };
            File.WriteAllText(path, JsonSerializer.Serialize(pending, new JsonSerializerOptions { WriteIndented = true }));
            return pending;
        }

        var json = File.ReadAllText(path);
        return JsonSerializer.Deserialize<StationConfig>(json, new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        }) ?? throw new InvalidOperationException("Invalid station.json");
    }
}
