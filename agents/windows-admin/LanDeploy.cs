using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace No1Admin;

public sealed class DeployResult
{
    public string Ip { get; init; } = "";
    public bool Ok { get; init; }
    public string Message { get; init; } = "";
}

public static class LanDeploy
{
    private const int RESOURCETYPE_DISK = 0x1;
    private const int CONNECT_TEMPORARY = 0x4;

    [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
    private static extern int WNetAddConnection2(ref NetResource netResource, string? password, string? username, int flags);

    [DllImport("mpr.dll", CharSet = CharSet.Unicode)]
    private static extern int WNetCancelConnection2(string name, int flags, bool force);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct NetResource
    {
        public int Scope;
        public int Type;
        public int DisplayType;
        public int Usage;
        public string LocalName;
        public string RemoteName;
        public string Comment;
        public string Provider;
    }

    public static string PreparePackage()
    {
        var root = AppContext.BaseDirectory;
        // Prefer sibling No1Launcher release next to No1Admin project output or workspace.
        var candidates = new[]
        {
            Path.GetFullPath(Path.Combine(root, "..", "..", "..", "..", "bin", "Release", "net11.0-windows")),
            Path.GetFullPath(Path.Combine(root, "..", "..", "..", "..", "..", "bin", "Release", "net11.0-windows")),
            Path.GetFullPath(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "no1Luncher", "bin", "Release", "net11.0-windows")),
        };

        var src = candidates.FirstOrDefault(Directory.Exists)
                  ?? throw new DirectoryNotFoundException("No1Launcher Release folder not found. Build No1Launcher first.");

        var packageDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "NO1",
            "deploy-package");
        Directory.CreateDirectory(packageDir);

        foreach (var file in Directory.GetFiles(packageDir))
            File.Delete(file);

        foreach (var name in new[]
                 {
                     "No1Launcher.exe",
                     "No1Launcher.dll",
                     "No1Launcher.deps.json",
                     "No1Launcher.runtimeconfig.json"
                 })
        {
            var from = Path.Combine(src, name);
            if (!File.Exists(from))
                throw new FileNotFoundException("Missing launcher file: " + name, from);
            File.Copy(from, Path.Combine(packageDir, name), true);
        }

        File.WriteAllText(Path.Combine(packageDir, "start-launcher.bat"),
            "@echo off\r\ncd /d \"%~dp0\"\r\nstart \"\" \"%~dp0No1Launcher.exe\"\r\n", Encoding.ASCII);

        File.WriteAllText(Path.Combine(packageDir, "station.example.json"),
            """
            {
              "server": "http://45.146.241.163:3000",
              "lanServer": "",
              "stationCode": "pc-XX",
              "token": "REPLACE_FROM_ERP_PACKAGE",
              "staffPin": "919763"
            }
            """, Encoding.UTF8);

        File.WriteAllText(Path.Combine(packageDir, "README.txt"),
            """
            NO1 Launcher (network deploy)

            1. Rename station.example.json to station.json
            2. In ERP create this PC station and download Windows package OR paste token/stationCode
            3. Double-click start-launcher.bat

            Without a valid station.json token the launcher cannot unlock from ERP.
            """, Encoding.UTF8);

        return packageDir;
    }

    public static async Task<DeployResult> DeployAsync(
        string ip,
        string username,
        string password,
        string packageDir,
        string remoteFolder = @"C$\NO1",
        IProgress<string>? progress = null,
        CancellationToken ct = default)
    {
        return await Task.Run(() =>
        {
            ct.ThrowIfCancellationRequested();
            var shareRoot = $@"\\{ip}\{remoteFolder.Trim('\\')}";
            // Connect to admin share root first (C$)
            var share = $@"\\{ip}\C$";
            progress?.Report($"{ip}: connecting {share} ...");

            try
            {
                Connect(share, username, password);
                try
                {
                    Directory.CreateDirectory(shareRoot);
                    foreach (var file in Directory.GetFiles(packageDir))
                    {
                        ct.ThrowIfCancellationRequested();
                        var dest = Path.Combine(shareRoot, Path.GetFileName(file));
                        progress?.Report($"{ip}: copy {Path.GetFileName(file)}");
                        File.Copy(file, dest, true);
                    }

                    // Drop a desktop shortcut helper bat note
                    var okMarker = Path.Combine(shareRoot, "DEPLOYED.txt");
                    File.WriteAllText(okMarker,
                        $"Deployed {DateTime.Now:yyyy-MM-dd HH:mm:ss} from {Environment.MachineName}\r\nPath: C:\\NO1\r\n",
                        Encoding.UTF8);

                    return new DeployResult
                    {
                        Ip = ip,
                        Ok = true,
                        Message = @"copied to C:\NO1"
                    };
                }
                finally
                {
                    Disconnect(share);
                }
            }
            catch (Exception ex)
            {
                return new DeployResult
                {
                    Ip = ip,
                    Ok = false,
                    Message = ex.Message
                };
            }
        }, ct);
    }

    private static void Connect(string remote, string username, string password)
    {
        // Drop previous connection quietly.
        WNetCancelConnection2(remote, 0, true);

        var nr = new NetResource
        {
            Type = RESOURCETYPE_DISK,
            LocalName = "",
            RemoteName = remote,
            Comment = "",
            Provider = ""
        };

        var user = username;
        // Allow .\Administrator or MACHINE\user or user
        var code = WNetAddConnection2(ref nr, password, user, CONNECT_TEMPORARY);
        if (code == 0) return;

        // Retry with localhost style if plain username given
        if (!user.Contains('\\') && !user.Contains('@'))
        {
            var host = remote.Trim('\\').Split('\\')[0];
            var domainUser = host + "\\" + user;
            code = WNetAddConnection2(ref nr, password, domainUser, CONNECT_TEMPORARY);
            if (code == 0) return;
        }

        throw new Win32Exception(code, ExplainSmbError(code, remote));
    }

    private static string ExplainSmbError(int code, string remote) => code switch
    {
        5 => $"Access denied to {remote}. یوزر باید Admin باشد و رمز درست باشد.",
        53 => $"Network path not found: {remote}. File Sharing روی مقصد خاموش است.",
        67 => $"Share name invalid: {remote}",
        86 or 1326 => $"Logon failure to {remote}. یوزر/رمز ویندوز مقصد اشتباه است.",
        1327 => $"Account restriction on {remote}.",
        1219 => $"Already connected to {remote} with different credentials. یک‌بار net use را قطع کن.",
        _ => $"SMB connect failed ({code}) to {remote}"
    };

    private static void Disconnect(string remote)
    {
        try { WNetCancelConnection2(remote, 0, true); } catch { }
    }

    public static string SelfIpHint()
    {
        try
        {
            return string.Join(", ",
                NetworkScanner.LocalSubnets().Select(s => s.Ip.ToString()));
        }
        catch
        {
            return Environment.MachineName;
        }
    }
}
