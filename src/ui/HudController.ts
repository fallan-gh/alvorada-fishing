import type { CameraMode, QualityTier, TimePreset, WeatherPreset } from '../core/EventBus';
import { LURES, type LureSpec } from '../fishing/FishCatalog';
import type { FishingPhase, PlayerProgress } from '../fishing/FishingStateMachine';
import type { InputManager } from '../core/InputManager';

export interface HudCallbacks {
  onStartGame: () => void;
  onSelectLure: (slot: number) => void;
  onSelectTime: (t: TimePreset) => void;
  onSelectWeather: (w: WeatherPreset) => void;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onCycleQuality: () => void;
  onOpenJournal: (tab?: 'journal' | 'shop') => void;
  onCancelCast: () => void;
}

export class HudController {
  private readonly root: HTMLElement;
  private readonly titleOverlay: HTMLElement;
  private readonly gameplayHud: HTMLElement;

  // Dynamic elements
  private readonly levelEl: HTMLElement;
  private readonly xpFillEl: HTMLElement;
  private readonly coinsEl: HTMLElement;
  private readonly speciesCountEl: HTMLElement;
  private readonly cameraBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly qualityBtn: HTMLButtonElement;
  private readonly timeBtns: NodeListOf<HTMLButtonElement>;
  private readonly weatherBtns: NodeListOf<HTMLButtonElement>;
  private readonly lureBtns: NodeListOf<HTMLButtonElement>;

  // Telemetry & tension SVG gauge
  private readonly tensionArc: SVGPathElement;
  private readonly dragMarker: SVGLineElement;
  private readonly tensionPctEl: HTMLElement;
  private readonly dragValEl: HTMLElement;
  private readonly distValEl: HTMLElement;
  private readonly depthValEl: HTMLElement;
  private readonly fishFightBanner: HTMLElement;
  private readonly fishNameEl: HTMLElement;
  private readonly fishStaminaFill: HTMLElement;
  private readonly castBarWrap: HTMLElement;
  private readonly castBarFill: HTMLElement;
  private readonly bitePromptEl: HTMLElement;
  private readonly contextHintEl: HTMLElement;
  private readonly toastStack: HTMLElement;
  private readonly reelCancelBtn: HTMLButtonElement;

  private readonly touchPrimaryBtn: HTMLButtonElement;
  private readonly touchSecondaryBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, input: InputManager, callbacks: HudCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'hud-mount';
    parent.appendChild(this.root);
    this.root.innerHTML = `
      <!-- CINEMATIC TITLE OVERLAY -->
      <section class="title-overlay" data-role="title-overlay">
        <div class="title-content">
          <p class="title-eyebrow">LAGO SERRANO · SIMULADOR 3D</p>
          <h1 class="title-logo">ALVORADA</h1>
          <p class="title-tagline">
            Águas cristalinas em GLSL físico, 8 espécies nativas com IA real, clima dinâmico e batalhas de freio.
          </p>
          <button type="button" class="btn-start" data-action="start">
            <span>Iniciar Pescaria</span>
          </button>
          <div class="title-controls-row">
            <span><b>Clique / Espaço</b> Arremessar &amp; Recolher</span>
            <span><b>Botão Direito / F</b> Fisgar &amp; Trabalhar Isca</span>
            <span><b>Scroll / Q·E</b> Freio (Drag)</span>
            <span><b>C</b> Câmera Subaquática</span>
          </div>
        </div>
      </section>

      <!-- GAMEPLAY HUD (pointer-events: none wrapper, auto only on controls) -->
      <div class="hud-layer" data-role="gameplay-hud" hidden>
        <!-- TOP LEFT: Angler Progression & Journal -->
        <div class="hud-top-left">
          <div class="angler-cluster">
            <div class="level-crest">
              <span class="level-label">NV</span>
              <strong data-role="level">1</strong>
            </div>
            <div class="angler-info">
              <div class="angler-top-line">
                <span class="angler-coins" data-role="coins">120 🪙</span>
                <span class="angler-dex" data-role="species-count">0/8 espécies</span>
              </div>
              <div class="xp-track"><div class="xp-fill" data-role="xp-fill"></div></div>
            </div>
            <button type="button" class="hud-pill-btn" data-action="journal" title="Diário e Loja (Tab)">
              Diário &amp; Loja
            </button>
          </div>
        </div>

        <!-- TOP RIGHT: Dynamic Environment & View Controls -->
        <div class="hud-top-right">
          <div class="env-strip" role="group" aria-label="Horário">
            <button type="button" class="env-btn active" data-time="dawn" title="Alvorada">Alvorada</button>
            <button type="button" class="env-btn" data-time="noon" title="Meio-Dia">Dia</button>
            <button type="button" class="env-btn" data-time="sunset" title="Pôr do Sol">Ocaso</button>
            <button type="button" class="env-btn" data-time="night" title="Noite">Noite</button>
          </div>
          <div class="env-strip" role="group" aria-label="Clima">
            <button type="button" class="env-btn active" data-weather="clear" title="Céu Limpo">Limpo</button>
            <button type="button" class="env-btn" data-weather="mist" title="Neblina Matinal">Névoa</button>
            <button type="button" class="env-btn" data-weather="rain" title="Chuva">Chuva</button>
            <button type="button" class="env-btn" data-weather="storm" title="Tempestade">Tempestade</button>
          </div>
          <div class="utility-strip">
            <button type="button" class="util-btn" data-action="camera" title="Alternar Câmera Subaquática (C)">
              Subaquática (C)
            </button>
            <button type="button" class="util-btn" data-action="quality" title="Qualidade Gráfica">
              Ultra
            </button>
            <button type="button" class="util-btn" data-action="mute" title="Áudio">
              Som: ON
            </button>
          </div>
        </div>

        <!-- CENTER TOP: Fight Stamina / Bite Alert / Cast Bar / Toasts -->
        <div class="hud-center-top">
          <div class="fight-banner" data-role="fight-banner" hidden>
            <div class="fight-banner-head">
              <span class="fight-dot"></span>
              <strong data-role="fish-name">Peixe na Linha</strong>
              <span class="fight-tip">A/D contra-puxada · Scroll regula freio</span>
            </div>
            <div class="stamina-track">
              <div class="stamina-fill" data-role="fish-stamina"></div>
            </div>
          </div>

          <div class="bite-alert" data-role="bite-alert" hidden>
            <span class="bite-pulse"></span>
            <strong>MORDIDA! FISGUE AGORA</strong>
            <small>Clique Esquerdo, Direito ou Espaço</small>
          </div>

          <div class="toast-stack" data-role="toasts"></div>
        </div>

        <!-- CENTER LOWER: Cast Charge Gauge & Subtle Context Hint -->
        <div class="hud-center-lower">
          <div class="cast-gauge" data-role="cast-gauge" hidden>
            <div class="cast-gauge-label">FORÇA DO ARREMESSO</div>
            <div class="cast-track">
              <div class="cast-fill" data-role="cast-fill"></div>
            </div>
          </div>
          <div class="context-hint" data-role="context-hint">
            Segure <b>Clique Esquerdo</b> ou <b>Espaço</b> para arremessar
          </div>
        </div>

        <!-- BOTTOM CENTER: Lure Tackle Bar (1-5) -->
        <div class="hud-bottom-center">
          <div class="lure-dock" role="group" aria-label="Iscas">
            ${LURES.map(
              (l, idx) => `
              <button type="button" class="lure-slot ${idx === 0 ? 'active' : ''}" data-lure="${idx}" title="${l.name} — ${l.subtitle}">
                <span class="lure-key">${idx + 1}</span>
                <span class="lure-swatch" style="--c1:#${l.colorHex.toString(16).padStart(6, '0')};--c2:#${l.accentHex.toString(16).padStart(6, '0')}"></span>
                <span class="lure-name">${l.shortName}</span>
                <span class="lure-depth">${l.depthTarget < 0.2 ? 'Sup.' : `${l.depthTarget.toFixed(1)}m`}</span>
              </button>
            `,
            ).join('')}
          </div>
        </div>

        <!-- BOTTOM RIGHT: Diegetic Radial Tension & Reel Telemetry -->
        <div class="hud-bottom-right">
          <button type="button" class="reel-cancel-btn" data-action="cancel-cast" hidden>
            Recolher Rápido (R)
          </button>
          <div class="tension-cluster">
            <svg class="tension-svg" viewBox="0 0 130 92" aria-hidden="true">
              <path class="arc-bg" d="M 18 76 A 48 48 0 1 1 112 76" />
              <path class="arc-fill" data-role="tension-arc" d="M 18 76 A 48 48 0 1 1 112 76" />
              <line class="drag-tick" data-role="drag-tick" x1="65" y1="14" x2="65" y2="26" />
            </svg>
            <div class="tension-readout">
              <span class="tension-pct" data-role="tension-pct">0%</span>
              <span class="tension-sub">TENSÃO</span>
            </div>
            <div class="telemetry-row">
              <div class="tele-item">
                <span>Linha</span>
                <strong data-role="dist">0.0 m</strong>
              </div>
              <div class="tele-item">
                <span>Prof.</span>
                <strong data-role="depth">0.0 m</strong>
              </div>
              <div class="tele-item drag-ctrl">
                <span>Freio</span>
                <div class="drag-stepper">
                  <button type="button" data-drag="-0.08" aria-label="Diminuir freio">−</button>
                  <strong data-role="drag-val">52%</strong>
                  <button type="button" data-drag="0.08" aria-label="Aumentar freio">+</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- MOBILE TOUCH CONTROLS (shown on coarse pointer / narrow screens) -->
        <div class="touch-controls">
          <button type="button" class="touch-btn touch-secondary" data-touch="secondary">
            Fisgar / Toque
          </button>
          <button type="button" class="touch-btn touch-primary" data-touch="primary">
            Arremessar / Recolher
          </button>
        </div>
      </div>
    `;

    this.titleOverlay = this.root.querySelector('[data-role="title-overlay"]') as HTMLElement;
    this.gameplayHud = this.root.querySelector('[data-role="gameplay-hud"]') as HTMLElement;
    this.levelEl = this.root.querySelector('[data-role="level"]') as HTMLElement;
    this.xpFillEl = this.root.querySelector('[data-role="xp-fill"]') as HTMLElement;
    this.coinsEl = this.root.querySelector('[data-role="coins"]') as HTMLElement;
    this.speciesCountEl = this.root.querySelector('[data-role="species-count"]') as HTMLElement;

    this.cameraBtn = this.root.querySelector('[data-action="camera"]') as HTMLButtonElement;
    this.muteBtn = this.root.querySelector('[data-action="mute"]') as HTMLButtonElement;
    this.qualityBtn = this.root.querySelector('[data-action="quality"]') as HTMLButtonElement;
    this.timeBtns = this.root.querySelectorAll<HTMLButtonElement>('[data-time]');
    this.weatherBtns = this.root.querySelectorAll<HTMLButtonElement>('[data-weather]');
    this.lureBtns = this.root.querySelectorAll<HTMLButtonElement>('[data-lure]');

    this.tensionArc = this.root.querySelector('[data-role="tension-arc"]') as unknown as SVGPathElement;
    this.dragMarker = this.root.querySelector('[data-role="drag-tick"]') as unknown as SVGLineElement;
    this.tensionPctEl = this.root.querySelector('[data-role="tension-pct"]') as HTMLElement;
    this.dragValEl = this.root.querySelector('[data-role="drag-val"]') as HTMLElement;
    this.distValEl = this.root.querySelector('[data-role="dist"]') as HTMLElement;
    this.depthValEl = this.root.querySelector('[data-role="depth"]') as HTMLElement;
    this.fishFightBanner = this.root.querySelector('[data-role="fight-banner"]') as HTMLElement;
    this.fishNameEl = this.root.querySelector('[data-role="fish-name"]') as HTMLElement;
    this.fishStaminaFill = this.root.querySelector('[data-role="fish-stamina"]') as HTMLElement;
    this.castBarWrap = this.root.querySelector('[data-role="cast-gauge"]') as HTMLElement;
    this.castBarFill = this.root.querySelector('[data-role="cast-fill"]') as HTMLElement;
    this.bitePromptEl = this.root.querySelector('[data-role="bite-alert"]') as HTMLElement;
    this.contextHintEl = this.root.querySelector('[data-role="context-hint"]') as HTMLElement;
    this.toastStack = this.root.querySelector('[data-role="toasts"]') as HTMLElement;
    this.reelCancelBtn = this.root.querySelector('[data-action="cancel-cast"]') as HTMLButtonElement;

    this.touchPrimaryBtn = this.root.querySelector('[data-touch="primary"]') as HTMLButtonElement;
    this.touchSecondaryBtn = this.root.querySelector('[data-touch="secondary"]') as HTMLButtonElement;

    // Bind button events
    this.root.querySelector('[data-action="start"]')?.addEventListener('click', () => {
      callbacks.onStartGame();
    });
    this.root.querySelector('[data-action="journal"]')?.addEventListener('click', () => {
      callbacks.onOpenJournal('journal');
    });
    this.cameraBtn.addEventListener('click', () => callbacks.onToggleCamera());
    this.muteBtn.addEventListener('click', () => callbacks.onToggleMute());
    this.qualityBtn.addEventListener('click', () => callbacks.onCycleQuality());
    this.reelCancelBtn.addEventListener('click', () => callbacks.onCancelCast());

    this.timeBtns.forEach((btn) => {
      btn.addEventListener('click', () => callbacks.onSelectTime(btn.dataset.time as TimePreset));
    });
    this.weatherBtns.forEach((btn) => {
      btn.addEventListener('click', () =>
        callbacks.onSelectWeather(btn.dataset.weather as WeatherPreset),
      );
    });
    this.lureBtns.forEach((btn) => {
      btn.addEventListener('click', () => callbacks.onSelectLure(Number(btn.dataset.lure)));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-drag]').forEach((btn) => {
      btn.addEventListener('click', () => input.queueDragDelta(Number(btn.dataset.drag)));
    });

    // Safe touch controls handling pointerup/pointercancel/lostpointercapture
    const bindHold = (el: HTMLButtonElement, setter: (v: boolean) => void) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        setter(true);
      });
      const release = () => setter(false);
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
    };
    bindHold(this.touchPrimaryBtn, (v) => input.setTouchPrimary(v));
    bindHold(this.touchSecondaryBtn, (v) => input.setTouchSecondary(v));
  }

  public showGameplay(): void {
    this.titleOverlay.hidden = true;
    this.gameplayHud.hidden = false;
  }

  public setActiveTime(t: TimePreset): void {
    this.timeBtns.forEach((b) => b.classList.toggle('active', b.dataset.time === t));
  }

  public setActiveWeather(w: WeatherPreset): void {
    this.weatherBtns.forEach((b) => b.classList.toggle('active', b.dataset.weather === w));
  }

  public setActiveLure(lure: LureSpec): void {
    const idx = LURES.findIndex((l) => l.id === lure.id);
    this.lureBtns.forEach((b) => b.classList.toggle('active', Number(b.dataset.lure) === idx));
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraBtn.classList.toggle('active', mode === 'underwater');
    this.cameraBtn.textContent = mode === 'underwater' ? 'Píer (C)' : 'Subaquática (C)';
  }

  public setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? 'Som: OFF' : 'Som: ON';
    this.muteBtn.classList.toggle('muted', muted);
  }

  public setQuality(tier: QualityTier): void {
    const labels: Record<QualityTier, string> = {
      ultra: 'Ultra',
      high: 'Alto',
      medium: 'Médio',
    };
    this.qualityBtn.textContent = labels[tier];
  }

  public pushToast(text: string, tone: 'info' | 'gold' | 'warn' | 'danger' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast-item toast-${tone}`;
    el.textContent = text;
    this.toastStack.appendChild(el);
    while (this.toastStack.children.length > 3) {
      this.toastStack.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      el.classList.add('toast-out');
      window.setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  public update(params: {
    phase: FishingPhase;
    progress: PlayerProgress;
    castPower: number;
    tension: number;
    dragSetting: number;
    lineLength: number;
    lureDepth: number;
    hookedFishName: string | null;
    hookedFishStamina01: number;
    lureName: string;
  }): void {
    const {
      phase,
      progress,
      castPower,
      tension,
      dragSetting,
      lineLength,
      lureDepth,
      hookedFishName,
      hookedFishStamina01,
    } = params;

    // Angler progression
    this.levelEl.textContent = String(progress.level);
    this.coinsEl.textContent = `${progress.coins} 🪙`;
    const speciesFound = Object.keys(progress.recordsBySpecies).length;
    this.speciesCountEl.textContent = `${speciesFound}/8 espécies`;

    const curLvlXp = (progress.level - 1) * (progress.level - 1) * 140;
    const nextLvlXp = progress.level * progress.level * 140;
    const xpPct = Math.max(0, Math.min(100, ((progress.xp - curLvlXp) / Math.max(1, nextLvlXp - curLvlXp)) * 100));
    this.xpFillEl.style.width = `${xpPct.toFixed(1)}%`;

    // Radial SVG tension arc (total path length ~ 202)
    const clampedT = Math.max(0, Math.min(1, tension));
    const arcLen = 202;
    this.tensionArc.style.strokeDasharray = `${arcLen}`;
    this.tensionArc.style.strokeDashoffset = `${(arcLen * (1 - clampedT)).toFixed(1)}`;
    this.tensionArc.classList.toggle('danger', clampedT > 0.78);
    this.tensionArc.classList.toggle('warn', clampedT > 0.52 && clampedT <= 0.78);

    // Drag marker angle along the same 240-degree arc (-120deg to +120deg)
    const dragAngle = (-120 + dragSetting * 240) * (Math.PI / 180);
    const cx = 65;
    const cy = 58;
    const rIn = 40;
    const rOut = 54;
    this.dragMarker.setAttribute('x1', (cx + Math.sin(dragAngle) * rIn).toFixed(1));
    this.dragMarker.setAttribute('y1', (cy - Math.cos(dragAngle) * rIn).toFixed(1));
    this.dragMarker.setAttribute('x2', (cx + Math.sin(dragAngle) * rOut).toFixed(1));
    this.dragMarker.setAttribute('y2', (cy - Math.cos(dragAngle) * rOut).toFixed(1));

    this.tensionPctEl.textContent = `${Math.round(clampedT * 100)}%`;
    this.dragValEl.textContent = `${Math.round(dragSetting * 100)}%`;
    this.distValEl.textContent = `${lineLength.toFixed(1)} m`;
    this.depthValEl.textContent = `${lureDepth.toFixed(1)} m`;

    // Contextual overlays
    this.castBarWrap.hidden = phase !== 'charging';
    if (phase === 'charging') {
      this.castBarFill.style.width = `${Math.round(castPower * 100)}%`;
    }

    this.bitePromptEl.hidden = phase !== 'bite';
    this.reelCancelBtn.hidden = phase !== 'retrieving';

    this.fishFightBanner.hidden = phase !== 'fighting';
    if (phase === 'fighting' && hookedFishName) {
      this.fishNameEl.textContent = hookedFishName;
      this.fishStaminaFill.style.width = `${Math.round(hookedFishStamina01 * 100)}%`;
    }

    // Subtle non-intrusive context hint
    if (phase === 'idle') {
      this.contextHintEl.hidden = false;
      this.contextHintEl.innerHTML =
        'Mova o cursor para mirar · Segure <b>Clique Esquerdo</b> ou <b>Espaço</b> para arremessar';
    } else if (phase === 'retrieving') {
      this.contextHintEl.hidden = false;
      this.contextHintEl.innerHTML =
        'Segure <b>Clique Esquerdo</b> para recolher · <b>Botão Direito</b> dá toque na isca · <b>C</b> vê debaixo d’água';
    } else {
      this.contextHintEl.hidden = true;
    }
  }
}
