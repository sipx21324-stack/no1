#!/usr/bin/env python3
"""NO1 gamenet station launcher for Windows gaming PCs.

This is a visible kiosk the club installs on its own PCs. It is not a hidden
service and it does not collect passwords beyond the login form it shows.

While locked, a fullscreen window covers the desktop. A player signs in with
the gamenet account. The server charges prepaid credit every minute. When the
credit runs out, or the player logs out, the window locks again.

Config file (next to this script or via --config):

{
  "server": "http://45.146.241.163:3000",
  "stationCode": "pc-01",
  "token": "PASTE_STATION_TOKEN",
  "staffPin": "CHANGE_ME"
}

Staff exit is Ctrl+Shift+Q or F12, then staffPin. A wrong pin leaves the PC locked.
staffPin is not a player login.
"""

from __future__ import annotations

import argparse
import json
import queue
import socket
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

try:
    import tkinter as tk
except ImportError:  # pragma: no cover - windows python includes tkinter
    tk = None


def network_fields() -> dict:
    hostname = socket.gethostname()
    ips = []
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("8.8.8.8", 80))
        ips.append(probe.getsockname()[0])
        probe.close()
    except OSError:
        pass
    return {
        "hostname": hostname,
        "os": "linux",
        "localIps": ips,
        "linkMode": "wan",
        "launcherVersion": "1",
    }


def post(server: str, payload: dict) -> tuple[int, dict]:
    data = json.dumps(payload).encode()
    req = urllib.request.Request(
        server.rstrip("/") + "/api/gamenet/agent",
        data=data,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as res:
            return res.status, json.loads(res.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode() or "{}"
        try:
            body = json.loads(raw)
        except json.JSONDecodeError:
            body = {"error": raw}
        return exc.code, body


class Launcher:
    def __init__(self, config: dict):
        self.server = config["server"]
        self.code = config["stationCode"]
        self.token = config["token"]
        self.staff_pin = str(config.get("staffPin") or "")
        self.lock = True
        self.message = "سیستم قفل است. برای بازی وارد شوید."
        self.balance = None
        self.stop = False
        self.events: queue.Queue = queue.Queue()
        self.root = tk.Tk()
        self.root.title("NO1 Gamenet")
        self.root.configure(bg="#14080c")
        self.root.attributes("-fullscreen", True)
        self.root.attributes("-topmost", True)
        self.root.protocol("WM_DELETE_WINDOW", self._ignore_close)
        self.root.bind_all("<Alt-F4>", lambda _e: "break")
        self.root.bind_all("<Escape>", lambda _e: "break")
        self.root.bind_all("<Control-Shift-Q>", self._staff_exit)
        self.root.bind_all("<Control-Shift-q>", self._staff_exit)
        self.root.bind_all("<F12>", self._staff_exit)

        wrap = tk.Frame(self.root, bg="#14080c")
        wrap.place(relx=0.5, rely=0.5, anchor="center")
        tk.Label(
            wrap,
            text="NO1 TECH CLUB",
            fg="#ff2a2a",
            bg="#14080c",
            font=("Tahoma", 28, "bold"),
        ).pack(pady=(0, 8))
        self.status = tk.Label(
            wrap, text=self.message, fg="#f4f4f5", bg="#14080c", font=("Tahoma", 14)
        )
        self.status.pack(pady=(0, 8))
        self.games = tk.Label(
            wrap,
            text="بازی‌ها از ERP خوانده نشده‌اند.",
            fg="#d4d4d8",
            bg="#14080c",
            font=("Tahoma", 11),
            justify="center",
        )
        self.games.pack(pady=(0, 16))
        self.user = tk.Entry(wrap, font=("Tahoma", 14), justify="center", width=28)
        self.user.pack(pady=4)
        self.user.insert(0, "")
        self.password = tk.Entry(wrap, show="*", font=("Tahoma", 14), justify="center", width=28)
        self.password.pack(pady=4)
        tk.Button(
            wrap,
            text="ورود و شروع بازی",
            command=self.login,
            bg="#b91c1c",
            fg="white",
            font=("Tahoma", 13, "bold"),
            padx=16,
            pady=8,
        ).pack(pady=12)
        tk.Button(
            wrap,
            text="پایان بازی و قفل",
            command=self.logout,
            bg="#27272a",
            fg="white",
            font=("Tahoma", 11),
            padx=12,
            pady=6,
        ).pack()
        self.root.after(500, self._keep_front)
        self.root.after(200, self._poll_events)
        self.root.after(1000, self._schedule_heartbeat)

    def _ignore_close(self):
        return None

    def _keep_front(self):
        if self.lock and not self.stop:
            self.root.attributes("-topmost", True)
            self.root.lift()
            self.root.focus_force()
            self._win_topmost()
        self.root.after(800, self._keep_front)

    def _win_topmost(self):
        if sys.platform != "win32":
            return
        try:
            import ctypes

            hwnd = ctypes.windll.user32.GetParent(self.root.winfo_id())
            ctypes.windll.user32.SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
            ctypes.windll.user32.SetForegroundWindow(hwnd)
        except Exception:
            return

    def _set_status(self, text: str):
        self.message = text
        self.status.configure(text=text)

    def _staff_exit(self, _event=None):
        if not self.lock or self.stop:
            return "break"
        if not self.staff_pin:
            self._set_status("رمز خروج مسئول در station.json تنظیم نشده است.")
            return "break"
        pin = self._ask_pin()
        if pin is None:
            return "break"
        if pin == self.staff_pin:
            self.stop = True
            self.root.destroy()
            return "break"
        self._set_status("رمز خروج اشتباه است. سیستم قفل ماند.")
        return "break"

    def _ask_pin(self):
        dialog = tk.Toplevel(self.root)
        dialog.title("خروج مسئول")
        dialog.configure(bg="#14080c")
        dialog.resizable(False, False)
        dialog.transient(self.root)
        value = tk.StringVar()
        cancelled = {"value": False}
        tk.Label(
            dialog,
            text="رمز خروج مسئول را وارد کنید",
            fg="white",
            bg="#14080c",
            font=("Tahoma", 12),
        ).pack(padx=16, pady=(14, 8))
        entry = tk.Entry(dialog, textvariable=value, show="*", font=("Tahoma", 14), justify="center")
        entry.pack(padx=16, pady=4)
        entry.focus_set()

        def close(_e=None):
            dialog.destroy()

        def cancel(_e=None):
            cancelled["value"] = True
            dialog.destroy()

        entry.bind("<Return>", close)
        dialog.protocol("WM_DELETE_WINDOW", cancel)
        tk.Button(dialog, text="خروج از قفل", command=close).pack(pady=(8, 14))
        dialog.grab_set()
        self.root.wait_window(dialog)
        if cancelled["value"]:
            return None
        return value.get()

    def login(self):
        try:
            code, body = post(
                self.server,
                {
                    "action": "login",
                    "stationCode": self.code,
                    "token": self.token,
                    "username": self.user.get().strip(),
                    "password": self.password.get(),
                },
            )
        except Exception:
            self.password.delete(0, "end")
            self._set_status("ارتباط با سرور برقرار نشد. سیستم قفل ماند.")
            return
        self.password.delete(0, "end")
        if code == 200 and body.get("lock") is False:
            self.lock = False
            self.balance = body.get("balance")
            self._set_keybinds(False)
            self.root.withdraw()
            self._set_status(f"در حال بازی. مانده: {self.balance}")
            return
        self.lock = True
        self.root.deiconify()
        self._set_status(body.get("error") or "ورود انجام نشد")

    def logout(self):
        try:
            post(
                self.server,
                {"action": "logout", "stationCode": self.code, "token": self.token},
            )
        except Exception:
            pass
        self.lock = True
        self._set_keybinds(True)
        self.root.deiconify()
        self.root.attributes("-fullscreen", True)
        self._set_status("سیستم قفل شد.")

    def _poll_events(self):
        try:
            while True:
                kind, payload = self.events.get_nowait()
                if kind == "relock":
                    self._relock(payload)
                elif kind == "catalog":
                    self.games.configure(text=payload)
        except queue.Empty:
            pass
        if not self.stop:
            self.root.after(200, self._poll_events)

    def _schedule_heartbeat(self):
        if self.stop:
            return
        threading.Thread(target=self._one_heartbeat, daemon=True).start()
        self.root.after(15000, self._schedule_heartbeat)

    def _one_heartbeat(self):
        try:
            code, body = post(
                self.server,
                {
                    "action": "heartbeat",
                    "stationCode": self.code,
                    "token": self.token,
                    **network_fields(),
                },
            )
        except Exception:
            return
        if code != 200:
            return
        self.events.put(("catalog", format_catalog(body.get("catalog"))))
        if body.get("lock") and not self.lock:
            self.events.put(("relock", body.get("balance")))
        elif body.get("lock") is False:
            self.balance = body.get("balance")

    def _set_keybinds(self, enabled: bool):
        sequences = ("<Alt-F4>", "<Escape>", "<Control-Shift-Q>", "<Control-Shift-q>", "<F12>")
        for sequence in sequences:
            self.root.unbind_all(sequence)
        if not enabled:
            return
        self.root.bind_all("<Alt-F4>", lambda _e: "break")
        self.root.bind_all("<Escape>", lambda _e: "break")
        self.root.bind_all("<Control-Shift-Q>", self._staff_exit)
        self.root.bind_all("<Control-Shift-q>", self._staff_exit)
        self.root.bind_all("<F12>", self._staff_exit)

    def _relock(self, balance):
        self.lock = True
        self._set_keybinds(True)
        self.root.deiconify()
        self.root.attributes("-fullscreen", True)
        self.root.attributes("-topmost", True)
        extra = f" مانده: {balance}" if balance is not None else ""
        self._set_status("شارژ تمام شد یا سشن بسته شد." + extra)

    def run(self):
        self.root.mainloop()


def format_catalog(catalog: dict | None) -> str:
    if not catalog:
        return "فهرست بازی از ERP نیامد."
    lines = [f"نوع ایستگاه: {catalog.get('stationType', '-')}" ]
    categories = catalog.get("categories") or []
    if not categories:
        lines.append("بازی‌ای برای این ایستگاه ثبت نشده است.")
    for category in categories:
        names = "، ".join(game.get("name") or game.get("slug") or "" for game in category.get("games") or [])
        lines.append(f"{category.get('nameFa')}: {names or '—'}")
    return "\n".join(lines)


def check_sync(config: dict) -> int:
    code, body = post(
        config["server"],
        {
            "action": "catalog",
            "stationCode": config["stationCode"],
            "token": config["token"],
            **network_fields(),
        },
    )
    catalog = body.get("catalog") or {}
    print(format_catalog(catalog))
    print(f"http={code}")
    games = [
        game.get("slug")
        for category in catalog.get("categories") or []
        for game in category.get("games") or []
    ]
    if code == 200 and catalog.get("stationType"):
        print("games=" + ",".join(games))
        print("sync-ok")
        return 0
    print(body.get("error") or "sync-failed")
    return 1


def main() -> int:
    parser = argparse.ArgumentParser(description="NO1 gamenet launcher")
    parser.add_argument("--config", default=str(Path(__file__).with_name("station.json")))
    parser.add_argument("--check-sync", action="store_true", help="print the ERP game list and exit")
    args = parser.parse_args()
    path = Path(args.config)
    if not path.exists():
        print(f"config not found: {path}", file=sys.stderr)
        print("Copy agents/config/station.example.json to station.json", file=sys.stderr)
        return 1
    config = json.loads(path.read_text(encoding="utf-8"))
    if args.check_sync:
        return check_sync(config)
    if tk is None:
        print("tkinter is required", file=sys.stderr)
        return 1
    Launcher(config).run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
