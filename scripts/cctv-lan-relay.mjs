#!/usr/bin/env node
/**
 * Local RTSP → MJPEG relay for cameras on the club LAN.
 * Run this on a PC that CAN reach 192.168.x.x, then port-forward
 * the listen port (or expose via tunnel) and put the public URL
 * into the camera's "MJPEG relay" field in /cameras admin.
 *
 * Usage:
 *   node scripts/cctv-lan-relay.mjs \
 *     --rtsp 'rtsp://admin:PASS@192.168.100.144:554/stream' \
 *     --port 8787
 *
 * Then open: http://THIS-PC:8787/mjpeg
 */
import http from "node:http";
import { spawn } from "node:child_process";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(name);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

const rtsp =
  arg("--rtsp") ||
  process.env.CCTV_RTSP ||
  "rtsp://admin:password@192.168.100.144:554/stream";
const port = Number(arg("--port", process.env.PORT || "8787"));

function startFfmpeg() {
  return spawn(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-rtsp_transport",
      "tcp",
      "-i",
      rtsp,
      "-an",
      "-f",
      "mpjpeg",
      "-q:v",
      "7",
      "-r",
      "8",
      "pipe:1",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
}

const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url?.startsWith("/health")) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("cctv-lan-relay ok\n");
    return;
  }
  if (!req.url?.startsWith("/mjpeg") && !req.url?.startsWith("/stream")) {
    res.writeHead(404);
    res.end("not found");
    return;
  }

  const proc = startFfmpeg();
  res.writeHead(200, {
    "Content-Type": "multipart/x-mixed-replace; boundary=ffserver",
    "Cache-Control": "no-cache, no-store, must-revalidate",
    Connection: "close",
  });

  const onData = (chunk) => {
    if (!res.writableEnded) res.write(chunk);
  };
  proc.stdout.on("data", onData);
  proc.stderr.on("data", (c) => process.stderr.write(c));

  const cleanup = () => {
    try {
      proc.kill("SIGKILL");
    } catch {
      // ignore
    }
  };
  req.on("close", cleanup);
  proc.on("close", () => {
    if (!res.writableEnded) res.end();
  });
});

server.listen(port, "0.0.0.0", () => {
  const masked = rtsp.replace(/:[^:@/]+@/, ":****@");
  console.log(`CCTV LAN relay listening on http://0.0.0.0:${port}/mjpeg`);
  console.log(`Source: ${masked}`);
  console.log("Put this public URL into camera MJPEG field after port-forward/tunnel.");
});
