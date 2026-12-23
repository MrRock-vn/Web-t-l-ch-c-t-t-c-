import jwt from "jsonwebtoken";
import { WebSocketServer, WebSocket } from "ws";
import { env } from "../config/env.mjs";
import { User } from "../models/index.mjs";
import { isTokenRevoked } from "../middleware/security.mjs";

const clients = new Map(); // ws -> { userId: number | null, role: string | null, alive: boolean }

function safeSend(ws, data) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

export function attachWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", async (ws, req) => {
    const meta = { userId: null, role: null, alive: true };
    clients.set(ws, meta);

    ws.on("pong", () => {
      meta.alive = true;
    });

    ws.on("close", () => {
      clients.delete(ws);
    });

    ws.on("error", () => {
      clients.delete(ws);
    });

    try {
      const url = new URL(req.url || "/ws", "http://localhost");
      const token = url.searchParams.get("token");
      if (token) {
        const decoded = jwt.verify(token, env.JWT_SECRET);
        if (!decoded.jti || !(await isTokenRevoked(decoded.jti))) {
          const user = await User.findOne({ id: decoded.userId }).lean();
          if (user && user.status !== "locked") {
            meta.userId = user.id;
            meta.role = user.role === "owner" ? "admin" : user.role;
          }
        }
      }
    } catch {
      // Kết nối không có hoặc sai token vẫn nhận được sự kiện công khai (slot:changed)
    }

    safeSend(ws, {
      event: "connected",
      payload: {
        authenticated: Boolean(meta.userId),
        timestamp: new Date().toISOString(),
      },
    });
  });

  // Heartbeat 30s giữ kết nối sống qua reverse proxy (Render/Cloudflare)
  const interval = setInterval(() => {
    for (const [ws, meta] of clients) {
      if (!meta.alive) {
        clients.delete(ws);
        ws.terminate();
        continue;
      }
      meta.alive = false;
      ws.ping();
    }
  }, 30000);
  interval.unref();

  wss.on("close", () => {
    clearInterval(interval);
    clients.clear();
  });

  return wss;
}

export function emitToUser(userId, event, payload) {
  const targetId = Number(userId);
  if (!targetId) return;
  for (const [ws, meta] of clients) {
    if (meta.userId === targetId) {
      safeSend(ws, { event, payload });
    }
  }
}

export function emitToAdmins(event, payload) {
  for (const [ws, meta] of clients) {
    if (meta.role === "admin") {
      safeSend(ws, { event, payload });
    }
  }
}

export function broadcastEvent(event, payload) {
  for (const [ws] of clients) {
    safeSend(ws, { event, payload });
  }
}

export function emitBookingEvent(booking) {
  if (!booking) return;
  const plain = typeof booking.toJSON === "function" ? booking.toJSON() : booking;
  emitToUser(plain.customerId, "booking:updated", { booking: plain });
  emitToAdmins("booking:updated", { booking: plain });
  broadcastEvent("slot:changed", {
    salonId: plain.salonId,
    barberId: plain.barberId,
    date: plain.date,
  });
}

export function getRealtimeStats() {
  return { connectedClients: clients.size };
}
