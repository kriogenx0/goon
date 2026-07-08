import http from "http";
import express from "express";
import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { GameRoom } from "./rooms/GameRoom";

async function main() {
  const app = express();
  app.use(express.json());

  const httpServer = http.createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({ server: httpServer }),
  });

  gameServer.define("game",       GameRoom);
  gameServer.define("br_squads",  GameRoom, { mode: "br_squads" });
  gameServer.define("tdm",        GameRoom, { mode: "tdm" });
  gameServer.define("dm",         GameRoom, { mode: "dm" });
  gameServer.define("round",      GameRoom, { mode: "round" });   // CS-style rounds
  gameServer.define("range",      GameRoom, { mode: "range" });   // Shooting range

  const PORT = Number(process.env.PORT) || 2567;
  httpServer.listen(PORT, () => {
    console.log(`[goon-server] Colyseus listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
