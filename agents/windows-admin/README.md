# NO1 Admin (Windows)

WinForms dashboard for LAN station control (PC / TV), network scan, and ERP floor sync.

Build:

```bat
dotnet build -c Release
```

Run:

```bat
start-admin.bat
```

Or `bin\Release\net11.0-windows\No1Admin.exe`.

Notes:
- Works on LAN without ERP login (local agent discovery).
- Login to ERP to sync PC/TV session tabs.
