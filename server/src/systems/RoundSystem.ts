/**
 * RoundSystem — CS-style round management.
 *
 * Flow per round:
 *   buy_time (15s) → round_live (115s) → round_over (5s) → next round
 *
 * Win conditions (round):
 *   - All opponents eliminated
 *   - (Bomb: plant/defuse — future)
 *
 * Economy:
 *   - Kill reward: $300
 *   - Round win:  $3250 bonus
 *   - Round loss: $1400–2900 sliding scale (loss streak bonus)
 *   - Starting money: $800 (pistol round)
 *
 * Teams: teamId 1 = T (attackers), teamId 2 = CT (defenders)
 */

import { PlayerSchema, RoomState } from "goon-shared";
import { WEAPONS, grantWeapon } from "goon-shared";

const BUY_TIME_SEC   = 15;
const ROUND_TIME_SEC = 115;
const OVER_TIME_SEC  = 5;
const WIN_ROUNDS     = 8;   // first to 8 (MR15)
const MAX_MONEY      = 16000;

const KILL_REWARD    = 300;
const ROUND_WIN_BONUS = 3250;
// Loss bonus per consecutive loss (0=first loss, 4+=5th+ loss)
const LOSS_BONUS = [1400, 1900, 2400, 2900, 3400];

export class RoundSystem {
  private phaseTimer = 0; // seconds until next phase
  private lossStreakT  = 0;
  private lossStreakCT = 0;

  constructor(private state: RoomState) {
    state.maxRounds      = 15;
    state.roundPhase     = 0;
    state.roundNumber    = 0;
    state.tScoreRounds   = 0;
    state.ctScoreRounds  = 0;
    state.roundWinner    = "";
    state.roundEndReason = "";
    state.playerMoney    = 800;
  }

  /** Start the first round (called when enough players join). */
  startMatch(players: Map<string, { schema: PlayerSchema }>) {
    this.assignTeams(players);
    this.startBuyPhase(players);
  }

  /** Call from GameRoom tick every server frame. Returns true if state changed. */
  tick(
    dt: number,
    players: Map<string, { schema: PlayerSchema }>,
    broadcast: (event: string, data: object) => void,
  ): boolean {
    if (this.state.roundPhase === 0 || this.state.roundPhase === 4) return false;

    this.phaseTimer -= dt;

    if (this.state.roundPhase === 1) {
      // Buy time countdown
      this.state.buyTimeRemaining = Math.max(0, Math.ceil(this.phaseTimer));
      if (this.phaseTimer <= 0) {
        this.startRoundLive(players, broadcast);
      }
    } else if (this.state.roundPhase === 2) {
      // Round live — check win conditions
      this.state.roundTimeRemaining = Math.max(0, Math.ceil(this.phaseTimer));
      const winner = this.checkWinCondition(players);
      if (winner || this.phaseTimer <= 0) {
        const reason = winner === "T" ? "Terrorists eliminated all CTs"
                     : winner === "CT" ? "CTs eliminated all Ts"
                     : "Time expired — CT win";
        this.endRound(winner ?? "CT", reason, players, broadcast);
      }
    } else if (this.state.roundPhase === 3) {
      // Round over — wait, then start next
      if (this.phaseTimer <= 0) {
        if (this.state.tScoreRounds >= WIN_ROUNDS || this.state.ctScoreRounds >= WIN_ROUNDS) {
          this.state.roundPhase = 4; // match over
          this.state.phase = 4;
          broadcast("match_over", {
            winner: this.state.tScoreRounds >= WIN_ROUNDS ? "T" : "CT",
            tScore: this.state.tScoreRounds,
            ctScore: this.state.ctScoreRounds,
          });
        } else {
          this.startBuyPhase(players);
        }
      }
    }

    return true;
  }

  /** Called when a player is killed — award money to killer. */
  onKill(killerId: string, players: Map<string, { schema: PlayerSchema }>) {
    const killer = players.get(killerId);
    if (!killer) return;
    killer.schema.money = Math.min(MAX_MONEY, killer.schema.money + KILL_REWARD);
  }

  /** Player wants to buy a weapon — deduct money, grant weapon. */
  buyWeapon(
    sessionId: string,
    weaponName: string,
    players: Map<string, { schema: PlayerSchema }>,
  ): boolean {
    if (this.state.roundPhase !== 1) return false; // only during buy time
    const entry = players.get(sessionId);
    if (!entry) return false;
    const def = WEAPONS.find(w => w.name === weaponName);
    if (!def) return false;
    const price = weaponPrice(def.name);
    if (entry.schema.money < price) return false;
    entry.schema.money -= price;
    grantWeapon(entry.schema, def.id);
    return true;
  }

  // ── Private ──────────────────────────────────────────────────────────────

  private assignTeams(players: Map<string, { schema: PlayerSchema }>) {
    let i = 0;
    for (const [, { schema }] of players) {
      schema.teamId = (i % 2 === 0) ? 1 : 2; // alternate T/CT
      i++;
    }
  }

  private startBuyPhase(players: Map<string, { schema: PlayerSchema }>) {
    this.state.roundNumber++;
    this.state.roundPhase     = 1;
    this.state.roundWinner    = "";
    this.state.roundEndReason = "";
    this.phaseTimer = BUY_TIME_SEC;
    this.state.buyTimeRemaining   = BUY_TIME_SEC;
    this.state.roundTimeRemaining = ROUND_TIME_SEC;

    // Revive all players at team spawns and reset health
    for (const [, { schema }] of players) {
      schema.alive  = true;
      schema.health = 100;
      schema.armor  = 0;
      schema.flags  = 0;
    }
  }

  private startRoundLive(
    players: Map<string, { schema: PlayerSchema }>,
    broadcast: (event: string, data: object) => void,
  ) {
    this.state.roundPhase = 2;
    this.phaseTimer = ROUND_TIME_SEC;
    broadcast("round_start", { round: this.state.roundNumber });
  }

  private checkWinCondition(players: Map<string, { schema: PlayerSchema }>): "T" | "CT" | null {
    let aliveT = 0, aliveCT = 0;
    for (const [, { schema }] of players) {
      if (!schema.alive) continue;
      if (schema.teamId === 1) aliveT++;
      if (schema.teamId === 2) aliveCT++;
    }
    if (aliveT === 0 && aliveCT > 0) return "CT";
    if (aliveCT === 0 && aliveT > 0) return "T";
    return null;
  }

  private endRound(
    winner: "T" | "CT",
    reason: string,
    players: Map<string, { schema: PlayerSchema }>,
    broadcast: (event: string, data: object) => void,
  ) {
    this.state.roundPhase     = 3;
    this.state.roundWinner    = winner;
    this.state.roundEndReason = reason;
    this.phaseTimer = OVER_TIME_SEC;

    if (winner === "T") {
      this.state.tScoreRounds++;
      this.lossStreakT  = 0;
      this.lossStreakCT = Math.min(4, this.lossStreakCT + 1);
    } else {
      this.state.ctScoreRounds++;
      this.lossStreakCT = 0;
      this.lossStreakT  = Math.min(4, this.lossStreakT + 1);
    }

    // Award money
    for (const [, { schema }] of players) {
      const isWinner = (winner === "T" && schema.teamId === 1)
                    || (winner === "CT" && schema.teamId === 2);
      const streak = schema.teamId === 1 ? this.lossStreakT : this.lossStreakCT;
      const earned = isWinner ? ROUND_WIN_BONUS : LOSS_BONUS[streak];
      schema.money = Math.min(MAX_MONEY, schema.money + earned);
    }

    broadcast("round_over", {
      winner, reason,
      tScore: this.state.tScoreRounds,
      ctScore: this.state.ctScoreRounds,
    });
  }
}

/** Price list for the buy menu. */
export function weaponPrice(name: string): number {
  const prices: Record<string, number> = {
    knife: 0, glock17: 200, colt1911: 300, deserteagle: 700, sw29: 650,
    sig226: 300, cz75: 300, walther: 300,
    mp5: 1500, ump45: 1200, p90: 2350, skorpion: 1000, spectresmg: 1700,
    ak47: 2700, m4a1: 3100, famas: 2050, aug: 3300, g36c: 2800,
    galil: 2000, scarh: 3500, havocar: 2600, kineticdisruptor: 3200,
    awp: 4750, m24: 4500, barrettm82: 5000, quantumsniper: 5500,
    rem870: 1800, spas12: 1500, sawnoff: 1200,
    m1garand: 2200, winchester: 1800,
    grenade: 300, rocketlauncher: 1500, tripbomb: 400,
    plasmagun: 3500, railgun: 5000, lasergun: 2800, antimatterrifle: 6000,
  };
  return prices[name] ?? 1000;
}
