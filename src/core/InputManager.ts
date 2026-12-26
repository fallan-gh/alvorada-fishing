export interface InputState {
  // Primary action: hold to charge cast, or hold to reel when lure is in water
  primaryHeld: boolean;
  primaryJustPressed: boolean;
  primaryJustReleased: boolean;
  // Secondary action: right-click or F/Shift to hookset / pump rod / twitch lure
  secondaryHeld: boolean;
  secondaryJustPressed: boolean;
  // Aim offsets normalized [-1, 1]
  aimX: number;
  aimY: number;
  // Lateral rod pull [-1, 1] (A/D or mouse delta)
  rodSteer: number;
  // Drag delta requested this frame (-1..+1)
  dragDelta: number;
  // One-shot toggles
  toggleCamera: boolean;
  toggleJournal: boolean;
  lureSlot: number | null; // 0..4
  cancelCast: boolean;
}

export class InputManager {
  private canvas: HTMLCanvasElement;
  private keys = new Set<string>();
  private pointerPrimary = false;
  private pointerSecondary = false;
  private touchPrimary = false;
  private touchSecondary = false;
  private touchSteer = 0;

  private prevPrimary = false;
  private prevSecondary = false;

  private aimX = 0;
  private aimY = 0;
  private dragDeltaAccum = 0;
  private queuedCamera = false;
  private queuedJournal = false;
  private queuedLure: number | null = null;
  private queuedCancel = false;

  public enabled = true;
  public modalOpen = false;

  public readonly state: InputState = {
    primaryHeld: false,
    primaryJustPressed: false,
    primaryJustReleased: false,
    secondaryHeld: false,
    secondaryJustPressed: false,
    aimX: 0,
    aimY: 0,
    rodSteer: 0,
    dragDelta: 0,
    toggleCamera: false,
    toggleJournal: false,
    lureSlot: null,
    cancelCast: false,
  };

  private onFirstGestureCallback?: () => void;
  private hasGesture = false;

  constructor(canvas: HTMLCanvasElement, onFirstGesture?: () => void) {
    this.canvas = canvas;
    this.onFirstGestureCallback = onFirstGesture;
    this.bindEvents();
  }

  private notifyGesture(): void {
    if (!this.hasGesture) {
      this.hasGesture = true;
      this.onFirstGestureCallback?.();
    }
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  public dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.notifyGesture();
    if (!this.enabled || this.modalOpen) return;
    if (e.button === 0) {
      this.pointerPrimary = true;
    } else if (e.button === 2) {
      this.pointerSecondary = true;
    }
    this.updateAimFromClient(e.clientX, e.clientY);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.enabled || this.modalOpen) return;
    this.updateAimFromClient(e.clientX, e.clientY);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 0) {
      this.pointerPrimary = false;
    } else if (e.button === 2) {
      this.pointerSecondary = false;
    } else {
      this.pointerPrimary = false;
      this.pointerSecondary = false;
    }
  };

  private updateAimFromClient(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
    this.aimX = Math.max(-1, Math.min(1, nx));
    this.aimY = Math.max(-1, Math.min(1, ny));
  }

  private handleWheel = (e: WheelEvent): void => {
    if (!this.enabled || this.modalOpen) return;
    this.notifyGesture();
    this.dragDeltaAccum += e.deltaY < 0 ? 0.05 : -0.05;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.notifyGesture();
    if (e.code === 'Tab' || e.code === 'KeyJ') {
      e.preventDefault();
      this.queuedJournal = true;
      return;
    }
    if (e.code === 'Escape' && this.modalOpen) {
      this.queuedJournal = true;
      return;
    }
    if (!this.enabled || this.modalOpen) return;

    if (e.code === 'Space') {
      e.preventDefault();
    }
    this.keys.add(e.code);

    if (e.repeat) return;

    if (e.code === 'KeyC') this.queuedCamera = true;
    if (e.code === 'KeyR') this.queuedCancel = true;
    if (e.code === 'KeyQ' || e.code === 'BracketLeft') this.dragDeltaAccum -= 0.08;
    if (e.code === 'KeyE' || e.code === 'BracketRight') this.dragDeltaAccum += 0.08;
    if (e.code === 'Digit1') this.queuedLure = 0;
    if (e.code === 'Digit2') this.queuedLure = 1;
    if (e.code === 'Digit3') this.queuedLure = 2;
    if (e.code === 'Digit4') this.queuedLure = 3;
    if (e.code === 'Digit5') this.queuedLure = 4;
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.pointerPrimary = false;
    this.pointerSecondary = false;
    this.touchPrimary = false;
    this.touchSecondary = false;
    this.touchSteer = 0;
  };

  private handleVisibility = (): void => {
    if (document.hidden) this.handleBlur();
  };

  // Touch / UI virtual controls
  public setTouchPrimary(held: boolean): void {
    this.notifyGesture();
    this.touchPrimary = held;
  }

  public setTouchSecondary(held: boolean): void {
    this.notifyGesture();
    this.touchSecondary = held;
  }

  public setTouchSteer(val: number): void {
    this.touchSteer = Math.max(-1, Math.min(1, val));
  }

  public queueDragDelta(delta: number): void {
    this.notifyGesture();
    this.dragDeltaAccum += delta;
  }

  public queueCameraToggle(): void {
    this.notifyGesture();
    this.queuedCamera = true;
  }

  public queueLureSlot(slot: number): void {
    this.notifyGesture();
    this.queuedLure = slot;
  }

  public queueCancel(): void {
    this.notifyGesture();
    this.queuedCancel = true;
  }

  public poll(): InputState {
    const active = this.enabled && !this.modalOpen;
    const primaryHeld =
      active && (this.pointerPrimary || this.touchPrimary || this.keys.has('Space'));
    const secondaryHeld =
      active &&
      (this.pointerSecondary ||
        this.touchSecondary ||
        this.keys.has('KeyF') ||
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight'));

    this.state.primaryJustPressed = primaryHeld && !this.prevPrimary;
    this.state.primaryJustReleased = !primaryHeld && this.prevPrimary;
    this.state.primaryHeld = primaryHeld;

    this.state.secondaryJustPressed = secondaryHeld && !this.prevSecondary;
    this.state.secondaryHeld = secondaryHeld;

    this.prevPrimary = primaryHeld;
    this.prevSecondary = secondaryHeld;

    let keySteer = 0;
    if (active) {
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) keySteer -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) keySteer += 1;
    }

    this.state.aimX = this.aimX;
    this.state.aimY = this.aimY;
    this.state.rodSteer =
      keySteer !== 0
        ? keySteer
        : this.touchSteer !== 0
          ? this.touchSteer
          : this.aimX * 0.85;

    this.state.dragDelta = this.dragDeltaAccum;
    this.dragDeltaAccum = 0;

    this.state.toggleCamera = this.queuedCamera;
    this.queuedCamera = false;

    this.state.toggleJournal = this.queuedJournal;
    this.queuedJournal = false;

    this.state.lureSlot = this.queuedLure;
    this.queuedLure = null;

    this.state.cancelCast = this.queuedCancel;
    this.queuedCancel = false;

    return this.state;
  }
}
