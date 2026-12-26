import * as THREE from 'three';
import type { CatchRecord } from '../core/EventBus';
import { getSpeciesById } from '../fishing/FishCatalog';
import { buildFishModel } from '../fishing/FishMeshFactory';

export class TrophyModal {
  private readonly backdrop: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly titleEl: HTMLElement;
  private readonly sciEl: HTMLElement;
  private readonly rarityEl: HTMLElement;
  private readonly recordBadgeEl: HTMLElement;
  private readonly statsEl: HTMLElement;
  private readonly descEl: HTMLElement;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private currentFish: ReturnType<typeof buildFishModel> | null = null;
  private rafId = 0;
  private yaw = 0.35;
  private dragging = false;
  private lastX = 0;

  private onResolve: (release: boolean) => void;

  constructor(parent: HTMLElement, onResolve: (release: boolean) => void) {
    this.onResolve = onResolve;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop trophy-backdrop';
    this.backdrop.hidden = true;
    this.backdrop.innerHTML = `
      <div class="trophy-card" role="dialog" aria-modal="true" aria-labelledby="trophy-title">
        <div class="trophy-header">
          <div class="trophy-badges">
            <span class="rarity-badge" data-role="rarity">TROFÉU</span>
            <span class="record-badge" data-role="record" hidden>NOVO RECORDE PESSOAL</span>
          </div>
          <h2 id="trophy-title" data-role="title">Truta Arco-Íris</h2>
          <p class="trophy-sci" data-role="sci">Oncorhynchus mykiss</p>
        </div>

        <div class="trophy-stage">
          <canvas data-role="canvas"></canvas>
          <span class="trophy-drag-hint">Arraste para girar o peixe em 3D</span>
        </div>

        <div class="trophy-stats" data-role="stats"></div>
        <p class="trophy-desc" data-role="desc"></p>

        <div class="trophy-actions">
          <button type="button" class="btn-secondary" data-action="release">
            Soltar no Lago <small>+25% XP</small>
          </button>
          <button type="button" class="btn-primary" data-action="keep">
            Guardar no Viveiro
          </button>
        </div>
      </div>
    `;

    parent.appendChild(this.backdrop);

    this.canvas = this.backdrop.querySelector('[data-role="canvas"]') as HTMLCanvasElement;
    this.titleEl = this.backdrop.querySelector('[data-role="title"]') as HTMLElement;
    this.sciEl = this.backdrop.querySelector('[data-role="sci"]') as HTMLElement;
    this.rarityEl = this.backdrop.querySelector('[data-role="rarity"]') as HTMLElement;
    this.recordBadgeEl = this.backdrop.querySelector('[data-role="record"]') as HTMLElement;
    this.statsEl = this.backdrop.querySelector('[data-role="stats"]') as HTMLElement;
    this.descEl = this.backdrop.querySelector('[data-role="desc"]') as HTMLElement;

    this.backdrop.querySelector('[data-action="release"]')?.addEventListener('click', () => {
      this.hide();
      this.onResolve(true);
    });
    this.backdrop.querySelector('[data-action="keep"]')?.addEventListener('click', () => {
      this.hide();
      this.onResolve(false);
    });

    // Interactive 3D orbit drag on trophy canvas
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      this.yaw += dx * 0.012;
    });
    this.canvas.addEventListener('pointerup', () => {
      this.dragging = false;
    });
    this.canvas.addEventListener('pointercancel', () => {
      this.dragging = false;
    });
  }

  private ensureRenderer(): void {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 20);
    this.camera.position.set(0, 0.12, 2.2);

    // Golden-hour 3-point trophy showcase lighting
    const key = new THREE.DirectionalLight(0xffe0b2, 2.8);
    key.position.set(2.5, 2.2, 2.8);
    const rim = new THREE.DirectionalLight(0x7ac9e8, 1.4);
    rim.position.set(-2.8, 1.4, -2.2);
    const hemi = new THREE.HemisphereLight(0xbcd8eb, 0x263238, 1.0);
    this.scene.add(key, rim, hemi);
  }

  public show(record: CatchRecord): void {
    const species = getSpeciesById(record.speciesId);

    this.titleEl.textContent = record.speciesName;
    this.sciEl.textContent = record.scientificName;
    this.descEl.textContent = species.description;

    const rarityLabel =
      record.rarity === 'lendario'
        ? 'LENDÁRIO'
        : record.rarity === 'trofeu'
          ? 'TROFÉU'
          : 'CAPTURA';
    this.rarityEl.textContent = rarityLabel;
    this.rarityEl.className = `rarity-badge rarity-${record.rarity}`;
    this.recordBadgeEl.hidden = !record.isNewRecord;

    this.statsEl.innerHTML = `
      <div class="stat-pill"><span>Peso</span><strong>${record.weightKg.toFixed(2)} kg</strong></div>
      <div class="stat-pill"><span>Comprimento</span><strong>${record.lengthCm} cm</strong></div>
      <div class="stat-pill"><span>Experiência</span><strong>+${record.xpEarned} XP</strong></div>
      <div class="stat-pill"><span>Recompensa</span><strong>+${record.coinsEarned} 🪙</strong></div>
    `;

    this.backdrop.hidden = false;
    this.ensureRenderer();

    if (this.currentFish && this.scene) {
      this.scene.remove(this.currentFish.group);
      this.currentFish.dispose();
    }

    // Build normalized hero display scale for crisp framing in showcase
    this.currentFish = buildFishModel(species, 1.28);
    this.currentFish.group.rotation.y = Math.PI * 0.5;
    this.scene?.add(this.currentFish.group);

    this.yaw = Math.PI * 0.42;
    this.startLoop();
  }

  private startLoop(): void {
    cancelAnimationFrame(this.rafId);
    let prev = performance.now();
    const tick = (now: number) => {
      if (this.backdrop.hidden) return;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;

      if (this.renderer && this.scene && this.camera && this.currentFish) {
        const rect = this.canvas.getBoundingClientRect();
        const w = Math.max(240, Math.floor(rect.width));
        const h = Math.max(150, Math.floor(rect.height));
        if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) {
          this.renderer.setSize(w, h, false);
          this.camera.aspect = w / h;
          this.camera.updateProjectionMatrix();
        }
        if (!this.dragging) this.yaw += dt * 0.45;
        this.currentFish.group.rotation.y = this.yaw;
        this.currentFish.group.rotation.x = Math.sin(now * 0.0014) * 0.08;
        this.currentFish.setSwimParams(dt, 4.5, 0.06);
        this.renderer.render(this.scene, this.camera);
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public hide(): void {
    this.backdrop.hidden = true;
    cancelAnimationFrame(this.rafId);
  }

  public isOpen(): boolean {
    return !this.backdrop.hidden;
  }

  public dispose(): void {
    this.hide();
    if (this.currentFish) this.currentFish.dispose();
    this.renderer?.dispose();
  }
}
