/**
 * Which modelhub model each weapon uses, and how long it is in real life.
 * All guns use the realistic Quaternius Ultimate Guns Pack.
 *
 * Models are fitted to `length` (metres, muzzle to butt) at load time, so the
 * source files' units don't matter. Weapons not listed here keep their own
 * models under /assets/models/weapons/ (or the primitive fallback).
 */

import { Vector3 } from "@babylonjs/core";

export interface WeaponModel {
  /** Path inside modelhub, see client/modelhub.txt. */
  path: string;
  /** Overall length in metres. */
  length: number;
}

const Q = "weapons/quaternius/";

export const WEAPON_MODELS: Record<string, WeaponModel> = {
  // Pistols
  glock17:     { path: Q + "Pistol_1.glb",          length: 0.19 },
  colt1911:    { path: Q + "Pistol_2.glb",          length: 0.22 },
  "2011":      { path: Q + "Pistol_3.glb",          length: 0.22 },
  deserteagle: { path: Q + "Pistol_4.glb",          length: 0.27 },
  sig226:      { path: Q + "Pistol_2.glb",          length: 0.20 },
  cz75:        { path: Q + "Pistol_1.glb",          length: 0.21 },
  walther:     { path: Q + "Pistol_3.glb",          length: 0.18 },
  sw29:        { path: Q + "Revolver_1.glb",        length: 0.30 },
  // SMGs
  mp5:         { path: Q + "SubmachineGun_1.glb",   length: 0.55 },
  ump45:       { path: Q + "SubmachineGun_2.glb",   length: 0.60 },
  p90:         { path: Q + "SubmachineGun_2.glb",   length: 0.50 },
  skorpion:    { path: Q + "SubmachineGun_1.glb",   length: 0.45 },
  spectresmg:  { path: Q + "SubmachineGun_2.glb",   length: 0.55 },
  // Rifles
  ak47:        { path: Q + "AssaultRifle_2.glb",    length: 0.88 },
  m4a1:        { path: Q + "AssaultRifle_1.glb",    length: 0.84 },
  aug:         { path: Q + "Bullpup_1.glb",         length: 0.79 },
  famas:       { path: Q + "Bullpup_1.glb",         length: 0.76 },
  g36c:        { path: Q + "AssaultRifle_3.glb",    length: 0.72 },
  galil:       { path: Q + "AssaultRifle_2.glb",    length: 0.85 },
  scarh:       { path: Q + "AssaultRifle_3.glb",    length: 0.90 },
  havocar:     { path: Q + "AssaultRifle_1.glb",    length: 0.88 },
  kineticdisruptor: { path: Q + "AssaultRifle_3.glb", length: 0.85 },
  // Snipers
  awp:         { path: Q + "SniperRifle_1.glb",     length: 1.18 },
  m24:         { path: Q + "SniperRifle_4.glb",     length: 1.09 },
  barrettm82:  { path: Q + "SniperRifle_2.glb",     length: 1.40 },
  quantumsniper: { path: Q + "SniperRifle_3.glb",   length: 1.25 },
  // Shotguns
  rem870:      { path: Q + "Shotgun_1.glb",         length: 1.05 },
  spas12:      { path: Q + "Shotgun_2.glb",         length: 1.00 },
  sawnoff:     { path: Q + "Shotgun_SawedOff.glb",  length: 0.55 },
  // "Sci-fi" weapons keep their stats but look like real guns: Goon leans realistic.
  plasmagun:   { path: Q + "SubmachineGun_1.glb",   length: 0.55 },
  railgun:     { path: Q + "SniperRifle_3.glb",     length: 1.20 },
};

/**
 * Rotation that points a modelhub gun's muzzle along +Z (Goon's forward).
 * Quaternius guns point their muzzle along glTF -X.
 */
export function weaponModelRotation(_path: string): Vector3 {
  return new Vector3(0, Math.PI / 2, 0);
}
