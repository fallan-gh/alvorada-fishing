import * as THREE from 'three';

export type TimePreset = 'dawn' | 'noon' | 'sunset' | 'night';
export type WeatherPreset = 'clear' | 'mist' | 'rain' | 'storm';
export type CameraMode = 'pier' | 'underwater';
export type QualityTier = 'ultra' | 'high' | 'medium';

export interface CatchRecord {
  id: string;
  speciesId: string;
  speciesName: string;
  scientificName: string;
  weightKg: number;
  lengthCm: number;
  rarity: 'comum' | 'trofeu' | 'lendario';
  xpEarned: number;
  coinsEarned: number;
  isNewRecord: boolean;
  lureId: string;
  timePreset: TimePreset;
  weatherPreset: WeatherPreset;
  timestamp: number;
}

export interface GameEvents {
  castStart: { power: number };
  castRelease: { power: number; origin: THREE.Vector3; velocity: THREE.Vector3 };
  splash: { position: THREE.Vector3; strength: number; size: 'lure' | 'fish' | 'bigFish' };
  ripple: { x: number; z: number; strength: number; radius?: number };
  bite: { speciesId: string; intensity: number; position: THREE.Vector3 };
  hookset: { quality: 'perfect' | 'good' | 'miss'; position: THREE.Vector3 };
  fishJump: { position: THREE.Vector3; weightKg: number };
  fishCaught: { record: CatchRecord };
  lineSnap: { reason: string; position: THREE.Vector3 };
  fishEscape: { reason: string; position: THREE.Vector3 };
  thunder: { distance01: number; gain: number };
  lightning: { intensity: number };
  uiToast: { text: string; tone: 'info' | 'gold' | 'warn' | 'danger' };
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<Listener<unknown>>>();

  on<K extends keyof GameEvents>(event: K, listener: Listener<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<unknown>);
    return () => {
      set?.delete(listener as Listener<unknown>);
    };
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      fn(payload);
    }
  }
}
