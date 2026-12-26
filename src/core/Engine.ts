import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { QualityTier } from './EventBus';

export interface RenderDiagnostics {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  fps: number;
  quality: QualityTier;
  dpr: number;
  postEnabled: boolean;
}

export class Engine {
  public readonly canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public quality: QualityTier;

  private envTexture: THREE.Texture;
  private resizeListeners = new Set<(w: number, h: number, dpr: number) => void>();
  private fpsSamples: number[] = [];
  public fps = 60;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768;
    this.quality = isMobile ? 'high' : 'ultra';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x9fb5c2, 0.0052);

    this.camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.08,
      700,
    );
    this.camera.position.set(0, 2.35, 1.8);

    // Neutral PBR IBL environment so metals, wet wood, and iridescent fish scales reflect richly
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.72;
    pmrem.dispose();

    this.applyQuality(this.quality);
    window.addEventListener('resize', this.handleResize);
  }

  public getDprCap(): number {
    if (this.quality === 'ultra') return Math.min(window.devicePixelRatio || 1, 2);
    if (this.quality === 'high') return Math.min(window.devicePixelRatio || 1, 1.5);
    return Math.min(window.devicePixelRatio || 1, 1.15);
  }

  public applyQuality(tier: QualityTier): void {
    this.quality = tier;
    const dpr = this.getDprCap();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = tier !== 'medium';
    this.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.updateProjectionMatrix();
    for (const cb of this.resizeListeners) {
      cb(window.innerWidth, window.innerHeight, dpr);
    }
  }

  public onResize(cb: (w: number, h: number, dpr: number) => void): () => void {
    this.resizeListeners.add(cb);
    return () => this.resizeListeners.delete(cb);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const dpr = this.getDprCap();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const cb of this.resizeListeners) {
      cb(w, h, dpr);
    }
  };

  public recordFrame(dt: number): void {
    if (dt > 0.0001) {
      this.fpsSamples.push(1 / dt);
      if (this.fpsSamples.length > 30) this.fpsSamples.shift();
      let sum = 0;
      for (let i = 0; i < this.fpsSamples.length; i++) sum += this.fpsSamples[i];
      this.fps = Math.round(sum / this.fpsSamples.length);
    }
  }

  public getDiagnostics(postEnabled: boolean): RenderDiagnostics {
    const info = this.renderer.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      fps: this.fps,
      quality: this.quality,
      dpr: this.renderer.getPixelRatio(),
      postEnabled,
    };
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.envTexture.dispose();
    this.renderer.dispose();
  }
}
