# NO1 Windows C# launcher (.NET 11 WinForms)

PC kiosk launcher for NO1 stations (ERP session + LAN discovery/control).

Build:

```bat
dotnet build -c Release
```

Run:

```bat
start-launcher.bat
```

Or `bin\Release\net11.0-windows\No1Launcher.exe`.

Config:

1. Copy `station.example.json` to `station.json`
2. Fill `server`, `lanServer`, `stationCode`, `token`, and `staffPin` from ERP

Related:

- Admin dashboard: `../windows-admin`
- Install / update scripts: `../windows-install`
