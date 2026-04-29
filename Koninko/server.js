const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3001;
const ROOT = __dirname;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

const rooms = new Map();

const server = http.createServer((req, res) => {
  const safePath = path.normalize(req.url === "/" ? "/index.html" : req.url).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(ROOT, safePath);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws) => {
  ws.userId = crypto.randomUUID().slice(0, 8);
  ws.userName = "unknown";
  ws.roomId = null;

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch (_) {
      return;
    }

    if (msg.type === "join-room") {
      leaveRoom(ws);
      ws.roomId = String(msg.roomId || "");
      ws.userName = String(msg.userName || "unknown");
      if (!ws.roomId) return;

      if (!rooms.has(ws.roomId)) rooms.set(ws.roomId, new Set());
      rooms.get(ws.roomId).add(ws);

      const users = [...rooms.get(ws.roomId)]
        .filter((c) => c !== ws)
        .map((c) => ({ id: c.userId, name: c.userName }));
      send(ws, { type: "room-users", users });
      broadcast(ws.roomId, ws, { type: "user-joined", user: { id: ws.userId, name: ws.userName } });
      return;
    }

    if (!ws.roomId) return;

    if (msg.type === "leave-room") {
      leaveRoom(ws);
      return;
    }

    if (msg.type === "signal" && msg.to && msg.data) {
      const target = [...(rooms.get(ws.roomId) || [])].find((c) => c.userId === msg.to);
      if (target) {
        send(target, { type: "signal", from: ws.userId, fromName: ws.userName, data: msg.data });
      }
    }
  });

  ws.on("close", () => leaveRoom(ws));
});

function leaveRoom(ws) {
  if (!ws.roomId || !rooms.has(ws.roomId)) return;
  const roomId = ws.roomId;
  const room = rooms.get(roomId);
  room.delete(ws);
  broadcast(roomId, ws, { type: "user-left", userId: ws.userId });
  if (room.size === 0) rooms.delete(roomId);
  ws.roomId = null;
}

function broadcast(roomId, sender, payload) {
  const room = rooms.get(roomId);
  if (!room) return;
  room.forEach((client) => {
    if (client !== sender) send(client, payload);
  });
}

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

server.listen(PORT, () => {
  console.log(`KONINKO running on http://localhost:${PORT}`);
});
