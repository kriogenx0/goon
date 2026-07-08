import { LocalPlayer } from "../entities/LocalPlayer";
import { InputSnapshot } from "goon-shared";

// Reconciliation is disabled — the server teleport on snap was firing every
// 50ms (20Hz updates, threshold 0.15m) causing constant hard position snaps.
// Client physics runs free; the server still kills/damages/respawns authoritatively.
export class Reconciler {
  constructor(private player: LocalPlayer) {}
  recordInput(_snap: InputSnapshot) {}
  onServerState(_sx: number, _sy: number, _sz: number, _serverTick: number) {}
}
