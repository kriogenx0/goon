import http from "http";
import fs from "fs";
import path from "path";
import express from "express";
import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { GameRoom } from "./rooms/GameRoom";

async function main() {
  const app = express();
  app.use(express.json());

  // Serve the built client from the same origin so the game works behind a
  // single HTTPS domain (wss:// to the same host). Skipped in dev if absent.
  const clientDist = process.env.CLIENT_DIST || path.resolve(__dirname, "../../client/dist");
  if (fs.existsSync(path.join(clientDist, "index.html"))) {
    app.get("/health", (_req, res) => { res.send("ok"); });
    app.use(express.static(clientDist, {
      setHeaders: (res, file) => {
        if (file.includes(`${path.sep}assets${path.sep}`) && /-[A-Za-z0-9_-]{8}\.(js|css)$/.test(file)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    }));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/matchmake")) return next();
      res.sendFile(path.join(clientDist, "index.html"));
    });
    console.log(`[goon-server] Serving client from ${clientDist}`);
  }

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
