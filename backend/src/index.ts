import { WebSocket, WebSocketServer } from "ws";

const wss = new WebSocketServer({ port: 8080 });
const clients = new Map();

function safeSend(ws: WebSocket, data: any) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

wss.on("connection", (ws) => {
  let myId = "";

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString("utf8"));
    } catch {
      return;
    }
    console.log("Received:", msg);

    if (
      (msg.type === "register" || msg.type === "join") &&
      typeof msg.from === "string"
    ) {
      myId = msg.from;
      clients.set(myId, ws);
      safeSend(ws, { type: "registered", userId: myId });
      console.log(`User ${myId} registered`);
      return;
    }

    // Relay messages to target user
    if (msg.to && typeof msg.to === "string") {
      const target = clients.get(msg.to);
      if (target && target.readyState === target.OPEN) {
        // Attach sender id
        msg.from = myId;
        target.send(JSON.stringify(msg));
        console.log(`Relayed ${msg.type} from ${myId} to ${msg.to}`);
      } else {
        safeSend(ws, {
          type: "error",
          message: `User ${msg.to} not connected`,
        });
        console.log(`Failed to relay to ${msg.to} - not connected`);
      }
      return;
    }
  });

  ws.on("close", () => {
    if (myId) {
      clients.delete(myId);
      console.log(`User ${myId} disconnected`);
    }
  });

  ws.on("error", (error) => {
    console.error("WebSocket error:", error);
  });
});

console.log("🚀 WebSocket relay server running on ws://localhost:8080");
console.log("Ready to relay encrypted P2P messages!");
