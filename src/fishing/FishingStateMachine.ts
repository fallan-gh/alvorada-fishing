import * as THREE from 'three';
import type { CatchRecord, EventBus, TimePreset, WeatherPreset } from '../core/EventBus';
import type { InputState } from '../core/InputManager';
import { clamp, SeededRng } from '../core/SeededRng';
import { getTerrainHeight } from '../world/TerrainSystem';
import { sampleWaveHeight } from '../world/WaterSystem';
import {
  GEAR_UPGRADES,
  getLureById,
  LURES,
  type LureSpec,
} from './FishCatalog';
import type { ActiveFish, FishAI } from './FishAI';

export type FishingPhase =
  | 'menu'
  | 'idle'
  | 'charging'
  | 'casting'
  | 'retrieving'
  | 'bite'
  | 'fighting'
  | 'caught';

export interface PlayerProgress {
  xp: number;
  level: number;
  coins: number;
  ownedGear: string[];
  catches: CatchRecord[];
  recordsBySpecies: Record<string, { maxWeightKg: number; count: number }>;
}

const STORAGE_KEY = 'alvorada_fishing_save_v1';

function loadProgress(): PlayerProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
      return {
        xp: parsed.xp ?? 0,
        level: parsed.level ?? 1,
        coins: parsed.coins ?? 120,
        ownedGear: Array.isArray(parsed.ownedGear) ? parsed.ownedGear : [],
        catches: Array.isArray(parsed.catches) ? parsed.catches : [],
        recordsBySpecies: parsed.recordsBySpecies ?? {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    xp: 0,
    level: 1,
    coins: 120,
    ownedGear: [],
    catches: [],
    recordsBySpecies: {},
  };
}

export class FishingStateMachine {
  public phase: FishingPhase = 'menu';
  public progress: PlayerProgress = loadProgress();
  public currentLure: LureSpec = LURES[0];

  // Physical state exposed cleanly to HUD, Rod, Audio & Camera
  public castPower = 0;
  public dragSetting = 0.52; // 0.10 .. 0.95
  public tension = 0; // 0 .. 1
  public lineLength = 0;
  public lureDepth = 0;
  public reelSpeed = 0;
  public dragSlipSpeed = 0; // >0 when fish pulls line off the reel (screams!)
  public rodPump = 0;
  public biteAlert01 = 0;
  public lureMotionEnergy = 0;

  public readonly lurePos = new THREE.Vector3(0.46, 0.9, -0.8);
  private readonly lureVel = new THREE.Vector3();
  private readonly pierAnchor = new THREE.Vector3(0.3, 1.5, 1.1);

  public biteCandidate: ActiveFish | null = null;
  public hookedFish: ActiveFish | null = null;
  public lastCatch: CatchRecord | null = null;
  public lastCaughtSpeciesId: string | null = null;
  public lastCaughtLengthM = 0.6;

  // Kinesthetic camera feel outputs
  public cameraShake = 0;
  public fovPunch = 0;
  public impactPulse = 0;

  private snapGraceTimer = 0;
  private slackGraceTimer = 0;
  private twitchCooldown = 0;
  private biteRippleTimer = 0;
  private fishRunAngle = 0;
  private fishRunSwitchTimer = 0;
  private chargeDir = 1;
  private rng = new SeededRng(31415);

  private events: EventBus;
  private fishAI: FishAI;

  constructor(events: EventBus, fishAI: FishAI) {
    this.events = events;
    this.fishAI = fishAI;
  }

  public startGame(): void {
    if (this.phase === 'menu') {
      this.phase = 'idle';
      this.resetToIdle();
    }
  }

  public getGearBonuses(): {
    castBonus: number;
    reelBonus: number;
    lineStrengthBonus: number;
    attractionBonus: number;
  } {
    let castBonus = 0;
    let reelBonus = 0;
    let lineStrengthBonus = 0;
    let attractionBonus = 0;
    for (const id of this.progress.ownedGear) {
      const g = GEAR_UPGRADES.find((u) => u.id === id);
      if (!g) continue;
      if (g.category === 'rod') castBonus = Math.max(castBonus, g.powerBonus);
      if (g.category === 'reel') reelBonus = Math.max(reelBonus, g.powerBonus);
      if (g.category === 'line') {
        lineStrengthBonus = Math.max(lineStrengthBonus, g.powerBonus);
        attractionBonus = Math.max(attractionBonus, 0.15);
      }
    }
    return { castBonus, reelBonus, lineStrengthBonus, attractionBonus };
  }

  public buyUpgrade(upgradeId: string): boolean {
    const up = GEAR_UPGRADES.find((u) => u.id === upgradeId);
    if (!up) return false;
    if (this.progress.ownedGear.includes(upgradeId)) return false;
    if (this.progress.coins < up.price) return false;
    this.progress.coins -= up.price;
    this.progress.ownedGear.push(upgradeId);
    this.saveProgress();
    this.events.emit('uiToast', { text: `Equipado: ${up.name}`, tone: 'gold' });
    return true;
  }

  public selectLure(slotIndex: number): LureSpec | null {
    if (this.phase === 'fighting' || this.phase === 'casting') {
      this.events.emit('uiToast', { text: 'Recolha a linha antes de trocar de isca.', tone: 'warn' });
      return null;
    }
    const spec = LURES[clamp(slotIndex, 0, LURES.length - 1)];
    if (!spec) return null;
    this.currentLure = spec;
    if (this.phase === 'retrieving' || this.phase === 'bite') {
      this.resetToIdle();
    }
    this.events.emit('uiToast', { text: `Isca equipada: ${spec.name}`, tone: 'info' });
    return spec;
  }

  public resolveCatch(releaseFish: boolean): void {
    if (this.lastCatch && releaseFish) {
      const bonusXp = Math.round(this.lastCatch.xpEarned * 0.25);
      this.progress.xp += bonusXp;
      this.updateLevel();
      this.saveProgress();
      this.events.emit('uiToast', {
        text: `Pesque e Solte! +${bonusXp} XP de conservação`,
        tone: 'gold',
      });
    }
    this.phase = 'idle';
    this.resetToIdle();
  }

  public resetToIdle(): void {
    if (this.hookedFish) {
      this.fishAI.respawnFish(this.hookedFish);
      this.hookedFish = null;
    }
    if (this.biteCandidate && this.biteCandidate.state !== 'patrol') {
      this.biteCandidate.state = 'patrol';
    }
    this.biteCandidate = null;
    this.phase = this.phase === 'menu' ? 'menu' : 'idle';
    this.castPower = 0;
    this.tension = 0;
    this.lineLength = 0;
    this.lureDepth = 0;
    this.reelSpeed = 0;
    this.dragSlipSpeed = 0;
    this.biteAlert01 = 0;
    this.snapGraceTimer = 0;
    this.slackGraceTimer = 0;
  }

  private saveProgress(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
    } catch {
      // ignore
    }
  }

  private updateLevel(): void {
    this.progress.level = Math.max(1, Math.floor(Math.sqrt(this.progress.xp / 140)) + 1);
  }

  public update(params: {
    dt: number;
    elapsed: number;
    input: InputState;
    rodTipWorld: THREE.Vector3;
    waveScale: number;
    timePreset: TimePreset;
    weatherPreset: WeatherPreset;
    onCastWhip: () => void;
    onLureChanged?: (lure: LureSpec) => void;
  }): void {
    const { dt, elapsed, input, rodTipWorld, waveScale, timePreset, weatherPreset } = params;
    const gear = this.getGearBonuses();

    // Decay kinesthetic feel impulses
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.6);
    this.fovPunch = Math.max(0, this.fovPunch - dt * 2.2);
    this.impactPulse = Math.max(0, this.impactPulse - dt * 3.0);
    this.twitchCooldown = Math.max(0, this.twitchCooldown - dt);
    this.lureMotionEnergy = Math.max(0, this.lureMotionEnergy - dt * 0.9);
    this.reelSpeed = 0;
    this.dragSlipSpeed = 0;
    this.rodPump += ((input.secondaryHeld ? 1 : 0) - this.rodPump) * Math.min(1, dt * 10);

    // Adjust reel drag with scroll wheel or Q/E
    if (Math.abs(input.dragDelta) > 0.001) {
      this.dragSetting = clamp(this.dragSetting + input.dragDelta, 0.1, 0.95);
    }

    // Lure switching shortcuts
    if (input.lureSlot !== null) {
      const changed = this.selectLure(input.lureSlot);
      if (changed) params.onLureChanged?.(changed);
    }

    // Cancel / fast reel-in shortcut (R)
    if (input.cancelCast && (this.phase === 'retrieving' || this.phase === 'bite')) {
      this.resetToIdle();
      this.events.emit('uiToast', { text: 'Linha recolhida.', tone: 'info' });
    }

    // Always keep lake fish alive & swimming
    const lureInWater = this.phase === 'retrieving' || this.phase === 'bite';
    this.fishAI.update({
      dt,
      elapsed,
      waveScale,
      lureInWater,
      lurePos: this.lurePos,
      lureSpec: this.currentLure,
      lureMotion: this.lureMotionEnergy,
      timePreset,
      weatherPreset,
      lineAttractionBonus: gear.attractionBonus,
      hookedFish: this.hookedFish,
      biteCandidate: this.biteCandidate,
      onSelectBiteCandidate: (fish) => {
        this.biteCandidate = fish;
      },
      onNibble: (fish) => {
        this.events.emit('ripple', { x: this.lurePos.x, z: this.lurePos.z, strength: 0.72 });
        this.events.emit('bite', {
          speciesId: fish.species.id,
          intensity: 0.45,
          position: this.lurePos.clone(),
        });
      },
      onStrike: (fish) => {
        if (this.phase === 'retrieving') {
          this.phase = 'bite';
          this.biteCandidate = fish;
          this.biteAlert01 = 1.0;
          this.events.emit('splash', {
            position: this.lurePos.clone(),
            strength: 0.95,
            size: 'fish',
          });
          this.events.emit('bite', {
            speciesId: fish.species.id,
            intensity: 1.0,
            position: this.lurePos.clone(),
          });
        }
      },
    });

    // === PHASE LOGIC ===
    if (this.phase === 'menu' || this.phase === 'caught') {
      this.lurePos.copy(rodTipWorld).add(new THREE.Vector3(0, -0.55, 0));
      return;
    }

    if (this.phase === 'idle') {
      // Lure hangs gently beneath rod tip
      this.lurePos.set(
        rodTipWorld.x + Math.sin(elapsed * 2.1) * 0.03,
        rodTipWorld.y - 0.52,
        rodTipWorld.z + Math.cos(elapsed * 1.8) * 0.02,
      );
      this.tension = 0;
      this.lineLength = 0.52;
      this.lureDepth = 0;

      if (input.primaryJustPressed) {
        this.phase = 'charging';
        this.castPower = 0.08;
        this.chargeDir = 1;
        this.events.emit('castStart', { power: this.castPower });
      }
      return;
    }

    if (this.phase === 'charging') {
      this.lurePos.set(rodTipWorld.x, rodTipWorld.y - 0.48, rodTipWorld.z + 0.08);
      this.castPower += this.chargeDir * dt * 1.15;
      if (this.castPower >= 1.0) {
        this.castPower = 1.0;
        this.chargeDir = -1;
      } else if (this.castPower <= 0.14) {
        this.castPower = 0.14;
        this.chargeDir = 1;
      }

      if (input.primaryJustReleased || !input.primaryHeld) {
        // Launch ballistic cast in aimed azimuth direction
        const aimAngle = clamp(input.aimX * 0.72, -0.78, 0.78);
        const speed = (12.5 + this.castPower * 18.5) * (1 + gear.castBonus);
        const elev = 0.46 + this.castPower * 0.12;
        this.lurePos.copy(rodTipWorld);
        this.lureVel.set(
          Math.sin(aimAngle) * Math.cos(elev) * speed,
          Math.sin(elev) * speed,
          -Math.cos(aimAngle) * Math.cos(elev) * speed,
        );
        this.phase = 'casting';
        params.onCastWhip();
        this.events.emit('castRelease', {
          power: this.castPower,
          origin: this.lurePos.clone(),
          velocity: this.lureVel.clone(),
        });
      }
      return;
    }

    if (this.phase === 'casting') {
      // Ballistic flight with realistic gravity + air drag
      this.lureVel.y -= 14.5 * dt;
      this.lureVel.multiplyScalar(1 - dt * 0.22);
      this.lurePos.addScaledVector(this.lureVel, dt);
      this.lineLength = this.lurePos.distanceTo(rodTipWorld);

      const waterY = sampleWaveHeight(this.lurePos.x, this.lurePos.z, elapsed, waveScale);
      const terrainY = getTerrainHeight(this.lurePos.x, this.lurePos.z);

      // Keep cast inside playable basin
      if (this.lurePos.y <= Math.max(waterY, terrainY)) {
        if (terrainY >= waterY - 0.15) {
          // Landed on dry shore -> bounce back slightly into shallow water
          this.lurePos.z = Math.max(-52, Math.min(-5, this.lurePos.z * 0.75));
          this.lurePos.x *= 0.75;
        }
        this.lurePos.y = sampleWaveHeight(this.lurePos.x, this.lurePos.z, elapsed, waveScale);
        this.lureVel.set(0, 0, 0);
        this.phase = 'retrieving';
        this.lureMotionEnergy = 0.65;
        this.events.emit('splash', {
          position: this.lurePos.clone(),
          strength: 0.55 + this.castPower * 0.55,
          size: 'lure',
        });
      }
      return;
    }

    if (this.phase === 'retrieving' || this.phase === 'bite') {
      const surfY = sampleWaveHeight(this.lurePos.x, this.lurePos.z, elapsed, waveScale);
      const bedY = getTerrainHeight(this.lurePos.x, this.lurePos.z);

      // Check hookset input during bite!
      if (this.phase === 'bite') {
        this.biteAlert01 = Math.max(0.25, this.biteAlert01 - dt * 0.35);
        this.biteRippleTimer -= dt;
        if (this.biteRippleTimer <= 0) {
          this.biteRippleTimer = 0.28;
          this.events.emit('ripple', { x: this.lurePos.x, z: this.lurePos.z, strength: 0.85 });
        }

        // Bobber gets pulled vigorously underwater!
        this.lurePos.y = surfY - 0.28 - Math.abs(Math.sin(elapsed * 16)) * 0.22;
        this.tension = 0.35 + Math.sin(elapsed * 22) * 0.12;

        const hookPressed = input.secondaryJustPressed || input.primaryJustPressed;
        if (hookPressed && this.biteCandidate) {
          this.startFight(this.biteCandidate);
          return;
        }

        // If fish timed out and fled, return to retrieving
        if (!this.biteCandidate || this.biteCandidate.state !== 'strike') {
          this.phase = 'retrieving';
          this.biteCandidate = null;
          this.biteAlert01 = 0;
          this.events.emit('uiToast', { text: 'O peixe soltou a isca — fisgue mais rápido!', tone: 'warn' });
        }
        return;
      }

      // Retrieving lure physics
      const toPier = new THREE.Vector3().subVectors(this.pierAnchor, this.lurePos);
      const horizDist = Math.hypot(toPier.x, toPier.z);

      if (input.primaryHeld) {
        const pullSpeed = (2.15 + gear.reelBonus * 1.4) * (this.currentLure.actionStyle === 'float' ? 0.82 : 1.0);
        this.reelSpeed = 1.0;
        this.lureMotionEnergy = Math.min(1.4, this.lureMotionEnergy + dt * 1.8);
        if (horizDist > 0.1) {
          this.lurePos.x += (toPier.x / horizDist) * pullSpeed * dt;
          this.lurePos.z += (toPier.z / horizDist) * pullSpeed * dt;
        }
        this.tension = 0.14;
        if (this.currentLure.actionStyle === 'topwater' && Math.sin(elapsed * 9) > 0.88) {
          this.events.emit('ripple', { x: this.lurePos.x, z: this.lurePos.z, strength: 0.55 });
        }
      } else {
        this.tension = 0.04;
      }

      // Secondary click twitches/pops the lure to attract nearby fish!
      if (input.secondaryJustPressed && this.twitchCooldown <= 0) {
        this.twitchCooldown = 0.65;
        this.lureMotionEnergy = 1.35;
        if (horizDist > 0.2) {
          this.lurePos.x += (toPier.x / horizDist) * 0.55;
          this.lurePos.z += (toPier.z / horizDist) * 0.55;
        }
        if (this.currentLure.actionStyle === 'topwater' || this.currentLure.actionStyle === 'float') {
          this.events.emit('splash', {
            position: new THREE.Vector3(this.lurePos.x, surfY, this.lurePos.z),
            strength: 0.45,
            size: 'lure',
          });
        } else {
          this.events.emit('ripple', { x: this.lurePos.x, z: this.lurePos.z, strength: 0.5 });
        }
      }

      // Vertical buoyancy / diving behavior per lure type
      let targetY = surfY - this.currentLure.depthTarget;
      if (this.currentLure.actionStyle === 'float') {
        targetY = surfY - 0.02 + Math.sin(elapsed * 3.1) * 0.015;
        if (this.biteCandidate && this.biteCandidate.state === 'nibble') {
          targetY -= 0.09 + Math.abs(Math.sin(elapsed * 11)) * 0.09;
        }
      } else if (this.currentLure.actionStyle === 'topwater') {
        targetY = surfY + 0.01;
      } else if (this.currentLure.actionStyle === 'diver') {
        targetY = input.primaryHeld ? surfY - this.currentLure.depthTarget : surfY - 0.6;
      } else if (this.currentLure.actionStyle === 'jig') {
        targetY = Math.max(bedY + 0.28, surfY - this.currentLure.depthTarget);
        if (input.secondaryHeld) targetY += 0.7;
      }

      targetY = clamp(targetY, bedY + 0.22, surfY + 0.04);
      const sinkLerp = input.primaryHeld ? 2.4 : this.currentLure.sinkRate * 1.4;
      this.lurePos.y += (targetY - this.lurePos.y) * Math.min(1, dt * sinkLerp);

      this.lineLength = this.lurePos.distanceTo(rodTipWorld);
      this.lureDepth = Math.max(0, surfY - this.lurePos.y);

      // Finished retrieving all the way back to pier
      if (horizDist < 2.2) {
        this.resetToIdle();
      }
      return;
    }

    if (this.phase === 'fighting' && this.hookedFish) {
      this.updateFight(dt, elapsed, input, rodTipWorld, waveScale, timePreset, weatherPreset, gear);
    }
  }

  private startFight(fish: ActiveFish): void {
    this.phase = 'fighting';
    this.hookedFish = fish;
    this.biteCandidate = null;
    this.biteAlert01 = 0;
    fish.state = 'fight';
    fish.stamina = fish.maxStamina;
    fish.burstTimer = 1.4;
    fish.jumpCooldown = this.rng.range(1.8, 4.2);
    this.fishRunAngle = this.rng.range(-0.9, 0.9);
    this.fishRunSwitchTimer = this.rng.range(2.2, 4.2);
    this.snapGraceTimer = 0;
    this.slackGraceTimer = 0;

    // Tactile AAA hookset punch!
    this.cameraShake = 0.55;
    this.fovPunch = 0.65;
    this.impactPulse = 0.75;
    this.tension = 0.52;

    this.events.emit('hookset', { quality: 'perfect', position: fish.position.clone() });
    this.events.emit('splash', {
      position: new THREE.Vector3(fish.position.x, 0, fish.position.z),
      strength: 1.2,
      size: fish.weightKg > 6 ? 'bigFish' : 'fish',
    });
    this.events.emit('uiToast', {
      text: `FISGADA! ${fish.species.name} na linha — controle o freio!`,
      tone: 'gold',
    });
  }

  private updateFight(
    dt: number,
    elapsed: number,
    input: InputState,
    rodTipWorld: THREE.Vector3,
    waveScale: number,
    timePreset: TimePreset,
    weatherPreset: WeatherPreset,
    gear: ReturnType<FishingStateMachine['getGearBonuses']>,
  ): void {
    const fish = this.hookedFish!;
    const surfY = sampleWaveHeight(fish.position.x, fish.position.z, elapsed, waveScale);
    const bedY = getTerrainHeight(fish.position.x, fish.position.z);

    // Direction from pier toward fish on XZ plane
    const dx = fish.position.x - this.pierAnchor.x;
    const dz = fish.position.z - this.pierAnchor.z;
    const distXZ = Math.max(0.2, Math.hypot(dx, dz));
    const awayX = dx / distXZ;
    const awayZ = dz / distXZ;
    // Perpendicular tangent for lateral dashes
    const tanX = -awayZ;
    const tanZ = awayX;

    // Periodic direction changes & adrenaline bursts
    this.fishRunSwitchTimer -= dt;
    if (this.fishRunSwitchTimer <= 0) {
      this.fishRunSwitchTimer = this.rng.range(1.8, 3.8);
      this.fishRunAngle = this.rng.range(-1.15, 1.15);
      if (fish.stamina > fish.maxStamina * 0.22 && this.rng.next() < 0.62) {
        fish.burstTimer = this.rng.range(1.1, 2.2);
      }
    }
    fish.burstTimer = Math.max(0, fish.burstTimer - dt);

    const staminaRatio = clamp(fish.stamina / fish.maxStamina, 0.14, 1.0);
    const isBursting = fish.burstTimer > 0;
    const weightScale = 0.68 + Math.pow(fish.weightKg / 8, 0.45) * 0.65;

    // Fish raw fighting pull force
    const fishPull =
      fish.species.fightPower *
      weightScale *
      (0.35 + staminaRatio * 0.72) *
      (isBursting ? 1.55 : 0.85) *
      (fish.isJumping ? 0.55 : 1.0);

    // Trigger dramatic breaching leap out of the water!
    fish.jumpCooldown -= dt;
    if (
      !fish.isJumping &&
      fish.jumpCooldown <= 0 &&
      distXZ > 6 &&
      distXZ < 42 &&
      fish.stamina > fish.maxStamina * 0.2
    ) {
      fish.jumpCooldown = this.rng.range(4.2, 8.0);
      if (this.rng.next() < fish.species.jumpChance) {
        fish.isJumping = true;
        fish.jumpVy = 5.2 + Math.min(2.8, fish.species.speed * 0.55);
        fish.position.y = surfY + 0.1;
        this.cameraShake = 0.48;
        this.fovPunch = 0.52;
        this.events.emit('fishJump', { position: fish.position.clone(), weightKg: fish.weightKg });
        this.events.emit('splash', {
          position: new THREE.Vector3(fish.position.x, surfY, fish.position.z),
          strength: 1.45,
          size: fish.weightKg > 6 ? 'bigFish' : 'fish',
        });
      }
    }

    // Player inputs: reeling + pumping rod + countering fish lateral angle
    const reeling = input.primaryHeld;
    const pumping = input.secondaryHeld;
    // Countering fish side-run drains fish stamina faster!
    const counterBonus = Math.sign(input.rodSteer) === -Math.sign(this.fishRunAngle) ? 0.25 : 0;

    const lineMaxStrength = 1.65 * (1 + gear.lineStrengthBonus);
    const dragForceLimit = this.dragSetting * (1.85 + gear.reelBonus * 0.9);
    const reelForce = reeling ? (0.85 + gear.reelBonus * 0.55) * (0.45 + this.dragSetting * 0.75) : 0;
    const pumpForce = pumping ? 0.45 * (1 + gear.castBonus * 0.4) : 0;

    // Effective load on line: bounded softly by drag slip when drag is properly calibrated, spikes dangerously when drag is locked high + reeling during a burst!
    const effectiveLoad = Math.min(fishPull, dragForceLimit * 1.18) + (reeling ? 0.42 * this.dragSetting : 0) + pumpForce * 0.45;
    const targetTension = clamp(effectiveLoad / lineMaxStrength, 0.04, 1.08);
    this.tension += (targetTension - this.tension) * Math.min(1, dt * 6.5);

    // Drag slip: if fish pulls harder than drag setting, reel pays out line and sings!
    const netPull = fishPull - (reelForce + pumpForce * 0.85);
    let radialVel = 0;

    if (netPull > 0 && fishPull > dragForceLimit * 0.82) {
      // Fish takes line off the drag!
      radialVel = clamp(netPull * 1.55, 0.5, fish.species.speed * 1.15);
      this.dragSlipSpeed = clamp(radialVel / 3.5, 0.2, 1.6);
      this.reelSpeed = -this.dragSlipSpeed * 0.8;
    } else if (reeling || pumping) {
      // Player gains line!
      const gain = clamp((reelForce + pumpForce - fishPull * 0.62) * 2.4, 0.4, 4.4 + gear.reelBonus * 1.5);
      radialVel = -gain;
      this.reelSpeed = reeling ? clamp(gain * 0.45, 0.35, 1.5) : 0;
    } else {
      // Neither reeling nor bursting -> gentle drift
      radialVel = isBursting ? 1.1 : 0.15;
    }

    // Drain fish stamina whenever line has healthy tension
    if (this.tension > 0.22) {
      const fatigueRate = (0.75 + this.tension * 1.45 + counterBonus + (pumping ? 0.45 : 0));
      fish.stamina = Math.max(0, fish.stamina - fatigueRate * dt);
    }

    // Lateral dart velocity
    const lateralSpeed = Math.sin(this.fishRunAngle) * fish.species.speed * (isBursting ? 0.85 : 0.42) * staminaRatio;
    fish.velocity.x = awayX * radialVel + tanX * lateralSpeed;
    fish.velocity.z = awayZ * radialVel + tanZ * lateralSpeed;

    // Vertical physics: jump arc vs underwater fight depth
    if (fish.isJumping) {
      fish.jumpVy -= 13.5 * dt;
      fish.velocity.y = fish.jumpVy;
      fish.position.addScaledVector(fish.velocity, dt);
      if (fish.position.y <= surfY && fish.jumpVy < 0) {
        fish.isJumping = false;
        fish.position.y = surfY - 0.15;
        this.events.emit('splash', {
          position: new THREE.Vector3(fish.position.x, surfY, fish.position.z),
          strength: 1.6,
          size: fish.weightKg > 5 ? 'bigFish' : 'fish',
        });
      }
    } else {
      const targetFightDepth = clamp(
        surfY - Math.min(3.5, distXZ * 0.12 + (isBursting ? 1.2 : 0.4)),
        bedY + 0.4,
        surfY - 0.22,
      );
      fish.velocity.y = (targetFightDepth - fish.position.y) * 2.2;
      fish.position.addScaledVector(fish.velocity, dt);
      fish.position.y = clamp(fish.position.y, bedY + 0.32, surfY - 0.2);
    }

    // Keep fish within playable lake bounds
    fish.position.x = clamp(fish.position.x, -46, 46);
    fish.position.z = clamp(fish.position.z, -58, -1.2);

    // Keep lure attached right at the fish's mouth
    this.lurePos.copy(fish.position);
    this.lineLength = fish.position.distanceTo(rodTipWorld);
    this.lureDepth = Math.max(0, surfY - fish.position.y);

    // Subtle tension rumble on camera
    if (this.tension > 0.72) {
      this.cameraShake = Math.max(this.cameraShake, (this.tension - 0.72) * 0.55);
    }

    // Periodic surface churn ripple when fish fights near surface
    if (!fish.isJumping && fish.position.y > surfY - 0.65 && Math.sin(elapsed * 10) > 0.86) {
      this.events.emit('ripple', { x: fish.position.x, z: fish.position.z, strength: 0.75 });
    }

    // === FAILURE CHECKS ===
    if (this.tension >= 0.97) {
      this.snapGraceTimer += dt;
      if (this.snapGraceTimer > 1.35) {
        this.events.emit('lineSnap', {
          reason: 'A linha rompeu por tensão excessiva! Reduza o freio (Scroll / Q) durante as arrancadas.',
          position: fish.position.clone(),
        });
        this.events.emit('uiToast', {
          text: 'Linha rompida! Alivie o freio nas corridas do peixe.',
          tone: 'danger',
        });
        this.resetToIdle();
        return;
      }
    } else {
      this.snapGraceTimer = Math.max(0, this.snapGraceTimer - dt * 1.8);
    }

    if (this.tension < 0.08 && !reeling && !pumping) {
      this.slackGraceTimer += dt;
      if (this.slackGraceTimer > 4.5) {
        this.events.emit('fishEscape', {
          reason: 'O peixe escapou com a linha frouxa! Mantenha tensão recolhendo.',
          position: fish.position.clone(),
        });
        this.events.emit('uiToast', {
          text: 'O peixe escapou — não deixe a linha afrouxar!',
          tone: 'warn',
        });
        this.resetToIdle();
        return;
      }
    } else {
      this.slackGraceTimer = Math.max(0, this.slackGraceTimer - dt * 2.5);
    }

    if (distXZ > 64) {
      this.events.emit('fishEscape', {
        reason: 'O peixe levou toda a linha do carretel!',
        position: fish.position.clone(),
      });
      this.resetToIdle();
      return;
    }

    // === LANDING / VICTORY CHECK ===
    if (distXZ <= 2.9 && !fish.isJumping) {
      this.completeCatch(fish, timePreset, weatherPreset);
    }
  }

  private completeCatch(
    fish: ActiveFish,
    timePreset: TimePreset,
    weatherPreset: WeatherPreset,
  ): void {
    const rarityMul = fish.rarity === 'lendario' ? 2.4 : fish.rarity === 'trofeu' ? 1.55 : 1.0;
    const weightRatio = fish.weightKg / Math.max(0.5, fish.species.minWeightKg);
    const xpEarned = Math.round(fish.species.xpBase * rarityMul * (0.7 + weightRatio * 0.28));
    const coinsEarned = Math.round(fish.species.coinBase * rarityMul * (0.75 + weightRatio * 0.25));

    const prevRec = this.progress.recordsBySpecies[fish.species.id];
    const isNewRecord = !prevRec || fish.weightKg > prevRec.maxWeightKg;

    const record: CatchRecord = {
      id: `${Date.now()}_${fish.id}`,
      speciesId: fish.species.id,
      speciesName: fish.species.name,
      scientificName: fish.species.scientificName,
      weightKg: fish.weightKg,
      lengthCm: fish.lengthCm,
      rarity: fish.rarity,
      xpEarned,
      coinsEarned,
      isNewRecord,
      lureId: this.currentLure.id,
      timePreset,
      weatherPreset,
      timestamp: Date.now(),
    };

    this.progress.xp += xpEarned;
    this.progress.coins += coinsEarned;
    this.updateLevel();
    this.progress.catches.unshift(record);
    if (this.progress.catches.length > 60) this.progress.catches.length = 60;
    this.progress.recordsBySpecies[fish.species.id] = {
      maxWeightKg: Math.max(prevRec?.maxWeightKg ?? 0, fish.weightKg),
      count: (prevRec?.count ?? 0) + 1,
    };
    this.saveProgress();

    this.lastCatch = record;
    this.lastCaughtSpeciesId = fish.species.id;
    this.lastCaughtLengthM = clamp((fish.lengthCm / 100) * 1.15, 0.45, 1.35);

    this.fishAI.respawnFish(fish);
    this.hookedFish = null;
    this.phase = 'caught';
    this.tension = 0;
    this.reelSpeed = 0;
    this.dragSlipSpeed = 0;

    this.events.emit('fishCaught', { record });
  }

  public getCurrentLure(): LureSpec {
    return getLureById(this.currentLure.id);
  }
}
