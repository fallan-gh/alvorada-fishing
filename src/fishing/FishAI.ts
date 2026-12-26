import * as THREE from 'three';
import { FISH_SPECIES, type FishSpecies, type LureSpec } from './FishCatalog';
import { buildFishModel } from './FishMeshFactory';
import { getTerrainHeight } from '../world/TerrainSystem';
import { sampleWaveHeight } from '../world/WaterSystem';
import { clamp, SeededRng } from '../core/SeededRng';
import type { EventBus, TimePreset, WeatherPreset } from '../core/EventBus';
import type { FishLandmark } from '../world/PierAndProps';

export type FishBehaviorState =
  | 'patrol'
  | 'investigate'
  | 'nibble'
  | 'strike'
  | 'fight'
  | 'flee';

export interface ActiveFish {
  id: number;
  species: FishSpecies;
  weightKg: number;
  lengthCm: number;
  rarity: 'comum' | 'trofeu' | 'lendario';
  homeLandmark: FishLandmark;
  state: FishBehaviorState;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  target: THREE.Vector3;
  heading: number;
  pitch: number;
  stamina: number;
  maxStamina: number;
  interest: number;
  stateTimer: number;
  burstTimer: number;
  jumpCooldown: number;
  isJumping: boolean;
  jumpVy: number;
  model: ReturnType<typeof buildFishModel>;
}

export class FishAI {
  public readonly group = new THREE.Group();
  public readonly fishes: ActiveFish[] = [];
  private rng = new SeededRng(777);
  private nextId = 1;
  private landmarks: FishLandmark[];
  private events: EventBus;
  private tmpDir = new THREE.Vector3();

  constructor(landmarks: FishLandmark[], events: EventBus) {
    this.landmarks = landmarks;
    this.events = events;
    this.populateLake();
  }

  private populateLake(): void {
    // Spawn 24 living fish distributed naturally across all 5 habitat landmarks
    for (const species of FISH_SPECIES) {
      const count = species.id === 'giant_catfish' ? 2 : 3;
      for (let i = 0; i < count; i++) {
        this.spawnFish(species);
      }
    }
  }

  public spawnFish(species: FishSpecies): ActiveFish {
    const validLandmarks = this.landmarks.filter((lm) =>
      species.preferredLandmarks.includes(lm.kind),
    );
    const home = this.rng.pick(validLandmarks.length > 0 ? validLandmarks : this.landmarks);

    // Weighted size distribution: realistic common curve with exciting trophy & rare legendary rolls
    const roll = this.rng.next();
    let weightKg: number;
    if (roll > 0.92) {
      weightKg = this.rng.range(species.legendaryWeightKg, species.maxWeightKg);
    } else if (roll > 0.72) {
      weightKg = this.rng.range(species.trophyWeightKg, species.legendaryWeightKg);
    } else {
      weightKg = this.rng.range(species.minWeightKg, species.trophyWeightKg);
    }
    weightKg = Math.round(weightKg * 100) / 100;

    const rarity: ActiveFish['rarity'] =
      weightKg >= species.legendaryWeightKg
        ? 'lendario'
        : weightKg >= species.trophyWeightKg
          ? 'trofeu'
          : 'comum';

    const weightNorm =
      (weightKg - species.minWeightKg) / Math.max(0.1, species.maxWeightKg - species.minWeightKg);
    const lengthCm = Math.round(species.baseLengthCm * (0.76 + weightNorm * 0.56));
    const visualLengthM = clamp((lengthCm / 100) * 1.18, 0.42, 1.55);

    const model = buildFishModel(species, visualLengthM);
    const pos = this.pickPatrolPoint(home, species);
    model.group.position.copy(pos);
    this.group.add(model.group);

    const maxStamina = species.stamina * (0.75 + weightNorm * 0.65);

    const fish: ActiveFish = {
      id: this.nextId++,
      species,
      weightKg,
      lengthCm,
      rarity,
      homeLandmark: home,
      state: 'patrol',
      position: pos,
      velocity: new THREE.Vector3(0, 0, -0.5),
      target: this.pickPatrolPoint(home, species),
      heading: this.rng.range(0, Math.PI * 2),
      pitch: 0,
      stamina: maxStamina,
      maxStamina,
      interest: 0,
      stateTimer: this.rng.range(3, 8),
      burstTimer: 0,
      jumpCooldown: this.rng.range(2.5, 5.5),
      isJumping: false,
      jumpVy: 0,
      model,
    };

    this.fishes.push(fish);
    return fish;
  }

  public respawnFish(oldFish: ActiveFish): void {
    const idx = this.fishes.indexOf(oldFish);
    if (idx !== -1) {
      this.group.remove(oldFish.model.group);
      oldFish.model.dispose();
      this.fishes.splice(idx, 1);
    }
    this.spawnFish(oldFish.species);
  }

  private pickPatrolPoint(home: FishLandmark, species: FishSpecies): THREE.Vector3 {
    for (let tries = 0; tries < 10; tries++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = Math.sqrt(this.rng.next()) * home.radius;
      const x = clamp(home.position.x + Math.cos(a) * r, -44, 44);
      const z = clamp(home.position.z + Math.sin(a) * r, -58, -4.5);
      const bedY = getTerrainHeight(x, z);
      if (bedY < -0.95) {
        const minY = Math.max(bedY + 0.45, -species.preferredDepthMax);
        const maxY = Math.min(-0.35, -species.preferredDepthMin);
        const y = minY < maxY ? this.rng.range(minY, maxY) : (bedY + -0.35) * 0.5;
        return new THREE.Vector3(x, y, z);
      }
    }
    return new THREE.Vector3(home.position.x, -1.6, home.position.z);
  }

  public computeAttractionScore(
    fish: ActiveFish,
    lure: LureSpec,
    lurePos: THREE.Vector3,
    lureMotion: number,
    timePreset: TimePreset,
    weatherPreset: WeatherPreset,
    lineAttractionBonus: number,
  ): number {
    const dist = fish.position.distanceTo(lurePos);
    const detectRadius = 11.5 + lureMotion * 5.5 + lineAttractionBonus * 4;
    if (dist > detectRadius) return 0;

    let score = (1 - dist / detectRadius) * 1.15;
    if (fish.species.preferredLures.includes(lure.id)) score *= 1.85;
    if (fish.species.activeTimes.includes(timePreset)) score *= 1.38;
    if (fish.species.bonusWeather.includes(weatherPreset)) score *= 1.25;

    // Depth affinity
    const lureDepth = Math.max(0, -lurePos.y);
    const midPref = (fish.species.preferredDepthMin + fish.species.preferredDepthMax) * 0.5;
    const depthDiff = Math.abs(lureDepth - midPref);
    score *= Math.max(0.32, 1 - depthDiff * 0.14);

    // Motion bonus for active lures (popper/crankbait/spinner), stillness bonus for bobber
    if (lure.actionStyle === 'float') {
      score *= 0.85 + (1 - Math.min(1, lureMotion)) * 0.45;
    } else {
      score *= 0.65 + Math.min(1.4, lureMotion * 1.45);
    }

    return score;
  }

  public update(params: {
    dt: number;
    elapsed: number;
    waveScale: number;
    lureInWater: boolean;
    lurePos: THREE.Vector3;
    lureSpec: LureSpec;
    lureMotion: number;
    timePreset: TimePreset;
    weatherPreset: WeatherPreset;
    lineAttractionBonus: number;
    hookedFish: ActiveFish | null;
    biteCandidate: ActiveFish | null;
    onSelectBiteCandidate: (fish: ActiveFish) => void;
    onNibble: (fish: ActiveFish) => void;
    onStrike: (fish: ActiveFish) => void;
  }): void {
    const {
      dt,
      elapsed,
      waveScale,
      lureInWater,
      lurePos,
      lureSpec,
      lureMotion,
      timePreset,
      weatherPreset,
      lineAttractionBonus,
      hookedFish,
      biteCandidate,
    } = params;

    // Find best candidate to investigate the lure if none currently locked on
    if (lureInWater && !hookedFish && !biteCandidate) {
      let bestFish: ActiveFish | null = null;
      let bestScore = 0.42;
      for (const f of this.fishes) {
        if (f.state !== 'patrol') continue;
        const sc = this.computeAttractionScore(
          f,
          lureSpec,
          lurePos,
          lureMotion,
          timePreset,
          weatherPreset,
          lineAttractionBonus,
        );
        if (sc > bestScore) {
          bestScore = sc;
          bestFish = f;
        }
      }
      if (bestFish && this.rng.next() < dt * (0.45 + bestScore * 0.65)) {
        bestFish.state = 'investigate';
        bestFish.stateTimer = this.rng.range(2.6, 5.2);
        bestFish.interest = bestScore;
        params.onSelectBiteCandidate(bestFish);
      }
    }

    for (const f of this.fishes) {
      if (f === hookedFish) {
        // Fighting fish kinematics are updated by FishingStateMachine; just animate swim & orient
        const spd = f.velocity.length();
        const freq = f.isJumping ? 20 : 6.5 + spd * 3.2;
        const amp = f.isJumping ? 0.22 : 0.08 + Math.min(0.14, spd * 0.03);
        f.model.setSwimParams(dt, freq, amp);
        this.orientFishMesh(f, dt);
        continue;
      }

      if (!lureInWater && (f.state === 'investigate' || f.state === 'nibble' || f.state === 'strike')) {
        f.state = 'patrol';
        f.target = this.pickPatrolPoint(f.homeLandmark, f.species);
      }

      if (f.state === 'patrol') {
        f.stateTimer -= dt;
        const distToTarget = f.position.distanceTo(f.target);
        if (distToTarget < 1.2 || f.stateTimer <= 0) {
          f.target = this.pickPatrolPoint(f.homeLandmark, f.species);
          f.stateTimer = this.rng.range(4, 10);
          // Occasional surface rise ripple from active shallow fish!
          if (f.position.y > -1.35 && this.rng.next() < 0.22) {
            this.events.emit('ripple', { x: f.position.x, z: f.position.z, strength: 0.45 });
          }
        }
        this.steerToward(f, f.target, f.species.speed * 0.34, dt);
      } else if (f.state === 'investigate') {
        f.stateTimer -= dt;
        const dist = f.position.distanceTo(lurePos);
        this.steerToward(f, lurePos, f.species.speed * 0.56, dt);
        if (dist < 0.85) {
          f.state = 'nibble';
          f.stateTimer = this.rng.range(0.75, 1.85);
          params.onNibble(f);
        } else if (f.stateTimer <= 0 || dist > 18) {
          f.state = 'patrol';
          f.target = this.pickPatrolPoint(f.homeLandmark, f.species);
        }
      } else if (f.state === 'nibble') {
        f.stateTimer -= dt;
        // Circle tightly & bump the lure
        const orbitX = lurePos.x + Math.cos(elapsed * 5.2 + f.id) * 0.35;
        const orbitZ = lurePos.z + Math.sin(elapsed * 5.2 + f.id) * 0.35;
        this.tmpDir.set(orbitX, Math.min(-0.22, lurePos.y - 0.08), orbitZ);
        this.steerToward(f, this.tmpDir, f.species.speed * 0.48, dt);

        if (f.stateTimer <= 0) {
          f.state = 'strike';
          f.stateTimer = 2.05; // Generous realistic reaction window for hookset!
          params.onStrike(f);
        }
      } else if (f.state === 'strike') {
        f.stateTimer -= dt;
        // Dart sharply downward/away with the bait in mouth
        this.tmpDir.set(lurePos.x, Math.min(-0.35, lurePos.y - 0.55), lurePos.z - 0.9);
        this.steerToward(f, this.tmpDir, f.species.speed * 0.92, dt);
        if (f.stateTimer <= 0) {
          // Missed the hookset window -> fish spits lure and flees
          f.state = 'flee';
          f.stateTimer = 3.5;
          f.target = this.pickPatrolPoint(f.homeLandmark, f.species);
        }
      } else if (f.state === 'flee') {
        f.stateTimer -= dt;
        this.steerToward(f, f.target, f.species.speed * 1.15, dt);
        if (f.stateTimer <= 0) {
          f.state = 'patrol';
        }
      }

      // Clamp fish strictly below water surface & above lakebed when not jumping
      const bedY = getTerrainHeight(f.position.x, f.position.z);
      const surfY = sampleWaveHeight(f.position.x, f.position.z, elapsed, waveScale);
      f.position.y = clamp(f.position.y, bedY + 0.35, surfY - 0.24);

      const spd = f.velocity.length();
      f.model.setSwimParams(dt, 4.2 + spd * 3.4, 0.065 + Math.min(0.11, spd * 0.025));
      this.orientFishMesh(f, dt);
    }
  }

  private steerToward(fish: ActiveFish, target: THREE.Vector3, speed: number, dt: number): void {
    this.tmpDir.subVectors(target, fish.position);
    const len = this.tmpDir.length();
    if (len > 0.01) {
      this.tmpDir.divideScalar(len).multiplyScalar(speed);
      fish.velocity.lerp(this.tmpDir, Math.min(1, dt * 3.2));
    }
    fish.position.addScaledVector(fish.velocity, dt);
  }

  private orientFishMesh(fish: ActiveFish, dt: number): void {
    fish.model.group.position.copy(fish.position);
    const vx = fish.velocity.x;
    const vy = fish.velocity.y;
    const vz = fish.velocity.z;
    const horiz = Math.hypot(vx, vz);
    if (horiz > 0.05) {
      const targetHeading = Math.atan2(vx, vz);
      let diff = targetHeading - fish.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      fish.heading += diff * Math.min(1, dt * 8);

      const targetPitch = clamp(-Math.atan2(vy, horiz), -0.78, 0.78);
      fish.pitch += (targetPitch - fish.pitch) * Math.min(1, dt * 7);
    }
    fish.model.group.rotation.set(fish.pitch, fish.heading, 0);
  }

  public dispose(): void {
    for (const f of this.fishes) {
      f.model.dispose();
    }
    this.fishes.length = 0;
  }
}
