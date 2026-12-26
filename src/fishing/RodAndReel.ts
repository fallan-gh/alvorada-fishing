import * as THREE from 'three';
import type { ProceduralTextureSet } from '../vfx/ProceduralTextures';
import type { LureSpec } from './FishCatalog';

const BLANK_SEGMENTS = 18;
const LINE_SEGMENTS = 28;

export class RodAndReel {
  public readonly rodRoot = new THREE.Group();
  public readonly lureGroup = new THREE.Group();
  public readonly fishingLine: THREE.Line;

  // Dynamic bent blank geometry updated via parabolic Euler-Bernoulli flex
  private readonly blankMesh: THREE.Mesh;
  private readonly guides: THREE.Mesh[] = [];
  private readonly reelHandleGroup = new THREE.Group();
  private readonly reelRotorGroup = new THREE.Group();

  private readonly linePositions: Float32Array;
  private readonly lineGeo: THREE.BufferGeometry;
  private readonly lineMat: THREE.LineBasicMaterial;

  // Current rod tip in world coordinates (updated every frame)
  public readonly rodTipWorld = new THREE.Vector3();

  private currentBend = 0;
  private currentSideBend = 0;
  private currentPitch = 0.28;
  private currentYaw = 0;
  private castKick = 0;
  private activeLureMesh: THREE.Group | null = null;
  private spinnerBlade: THREE.Mesh | null = null;

  private readonly blankLen = 2.45;
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();

  constructor(textures: ProceduralTextureSet, initialLure: LureSpec) {
    // Anchor rod in first-person right-hand position on the pier
    this.rodRoot.position.set(0.46, 1.48, 1.35);

    // === 1. CORK HANDLE & ANODIZED REEL SEAT ===
    const corkMat = new THREE.MeshStandardMaterial({
      map: textures.corkAlbedo,
      roughness: 0.86,
      metalness: 0.0,
    });
    const anodizedMat = new THREE.MeshStandardMaterial({
      color: 0x1e252e,
      metalness: 0.88,
      roughness: 0.28,
      envMapIntensity: 1.3,
    });
    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xc89a4b,
      metalness: 0.92,
      roughness: 0.24,
      envMapIntensity: 1.35,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xdce4ec,
      metalness: 0.96,
      roughness: 0.16,
      envMapIntensity: 1.45,
    });

    // Butt grip extending slightly behind hand along +Z
    const buttGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.36, 14), corkMat);
    buttGrip.rotation.x = Math.PI / 2;
    buttGrip.position.set(0, 0, 0.14);
    this.rodRoot.add(buttGrip);

    // Foregrip
    const foreGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.14, 14), corkMat);
    foreGrip.rotation.x = Math.PI / 2;
    foreGrip.position.set(0, 0, -0.22);
    this.rodRoot.add(foreGrip);

    // Reel seat & golden accent rings
    const reelSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.15, 14), anodizedMat);
    reelSeat.rotation.x = Math.PI / 2;
    reelSeat.position.set(0, 0, -0.09);
    this.rodRoot.add(reelSeat);

    for (const rz of [-0.02, -0.16, -0.29]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.014, 14), goldTrimMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 0, rz);
      this.rodRoot.add(ring);
    }

    // === 2. ANIMATED SPINNING REEL ===
    const reelGroup = new THREE.Group();
    reelGroup.position.set(0, -0.055, -0.09);

    const reelStem = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.075, 0.022), anodizedMat);
    reelStem.position.y = 0.025;
    reelGroup.add(reelStem);

    const reelBody = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 12), anodizedMat);
    reelBody.scale.set(0.85, 1.0, 1.2);
    reelBody.position.set(0, -0.022, 0.01);
    reelGroup.add(reelBody);

    // Rotating bail/rotor + metallic spool
    this.reelRotorGroup.position.set(0, -0.022, -0.048);
    const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.052, 16), goldTrimMat);
    spool.rotation.x = Math.PI / 2;
    this.reelRotorGroup.add(spool);

    const lineSpool = new THREE.Mesh(
      new THREE.CylinderGeometry(0.029, 0.029, 0.036, 16),
      new THREE.MeshStandardMaterial({ color: 0xb6c8d4, roughness: 0.45, metalness: 0.1 }),
    );
    lineSpool.rotation.x = Math.PI / 2;
    this.reelRotorGroup.add(lineSpool);

    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.004, 6, 18, Math.PI * 1.15), chromeMat);
    bail.position.z = -0.012;
    this.reelRotorGroup.add(bail);
    reelGroup.add(this.reelRotorGroup);

    // Rotating crank handle on left side of reel
    this.reelHandleGroup.position.set(-0.044, -0.022, 0.01);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.068, 0.01), chromeMat);
    arm.position.y = -0.028;
    this.reelHandleGroup.add(arm);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.01, 0.038, 10), corkMat);
    knob.rotation.z = Math.PI / 2;
    knob.position.set(-0.022, -0.06, 0);
    this.reelHandleGroup.add(knob);
    reelGroup.add(this.reelHandleGroup);

    this.rodRoot.add(reelGroup);

    // === 3. FLEXIBLE CARBON-FIBER ROD BLANK ===
    const blankGeo = new THREE.CylinderGeometry(0.0032, 0.012, this.blankLen, 10, BLANK_SEGMENTS, false);
    // Align cylinder base at z = -0.28, extending toward -Z (forward over the lake)
    blankGeo.rotateX(-Math.PI / 2);
    blankGeo.translate(0, 0, -0.28 - this.blankLen * 0.5);
    // Store rest positions so we can deform smoothly every frame with zero allocation
    blankGeo.userData.restPos = new Float32Array(blankGeo.attributes.position.array);

    const blankMat = new THREE.MeshPhysicalMaterial({
      map: textures.carbonAlbedo,
      bumpMap: textures.carbonBump,
      bumpScale: 0.008,
      roughness: 0.24,
      metalness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.15,
    });
    this.blankMesh = new THREE.Mesh(blankGeo, blankMat);
    this.blankMesh.castShadow = false;
    this.rodRoot.add(this.blankMesh);

    // 7 ceramic/chrome line guides along the underside of the blank
    const guideGeo = new THREE.TorusGeometry(0.012, 0.0022, 6, 12);
    const guideFracs = [0.18, 0.34, 0.49, 0.63, 0.76, 0.88, 0.99];
    for (let i = 0; i < guideFracs.length; i++) {
      const g = new THREE.Mesh(guideGeo, chromeMat);
      const scale = 1.15 - i * 0.11;
      g.scale.setScalar(scale);
      g.userData.frac = guideFracs[i];
      this.guides.push(g);
      this.rodRoot.add(g);
    }

    // === 4. DYNAMIC CATENARY FISHING LINE ===
    this.linePositions = new Float32Array((LINE_SEGMENTS + 1) * 3);
    this.lineGeo = new THREE.BufferGeometry();
    const lineAttr = new THREE.BufferAttribute(this.linePositions, 3);
    lineAttr.setUsage(THREE.DynamicDrawUsage);
    this.lineGeo.setAttribute('position', lineAttr);
    this.lineMat = new THREE.LineBasicMaterial({
      color: 0xd8ecf5,
      transparent: true,
      opacity: 0.72,
    });
    this.fishingLine = new THREE.Line(this.lineGeo, this.lineMat);
    this.fishingLine.frustumCulled = false;
    this.fishingLine.renderOrder = 4;

    // Build initial lure mesh
    this.setLureVisual(initialLure);
  }

  public setLureVisual(lure: LureSpec): void {
    if (this.activeLureMesh) {
      this.lureGroup.remove(this.activeLureMesh);
      this.activeLureMesh.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    this.spinnerBlade = null;

    const g = new THREE.Group();
    const mainMat = new THREE.MeshPhysicalMaterial({
      color: lure.colorHex,
      roughness: 0.22,
      metalness: lure.actionStyle === 'spinner' ? 0.9 : 0.15,
      clearcoat: 0.95,
      clearcoatRoughness: 0.08,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: lure.accentHex,
      roughness: 0.3,
      metalness: 0.1,
    });
    const hookMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4ae,
      metalness: 0.92,
      roughness: 0.22,
    });

    if (lure.actionStyle === 'float') {
      // Classic red & cream fishing bobber floating vertically + hook beneath
      const topHalf = new THREE.Mesh(
        new THREE.SphereGeometry(0.068, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        mainMat,
      );
      const botHalf = new THREE.Mesh(
        new THREE.SphereGeometry(0.068, 14, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
        accentMat,
      );
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.14, 8), mainMat);
      antenna.position.y = 0.09;
      g.add(topHalf, botHalf, antenna);
    } else if (lure.actionStyle === 'topwater') {
      // Popper plug with cupped splash mouth & rear feather skirt
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.11, 8, 12), mainMat);
      body.rotation.x = Math.PI / 2;
      const mouth = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.03, 12), accentMat);
      mouth.rotation.x = Math.PI / 2;
      mouth.position.z = 0.072;
      const feather = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 8), accentMat);
      feather.rotation.x = -Math.PI / 2;
      feather.position.z = -0.10;
      g.add(body, mouth, feather);
    } else if (lure.actionStyle === 'diver') {
      // Crankbait with diving lip & 3D eyes
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), mainMat);
      body.scale.set(0.62, 0.88, 2.0);
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(0.038, 0.006, 0.055),
        new THREE.MeshPhysicalMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.65, roughness: 0.1 }),
      );
      lip.position.set(0, -0.022, 0.09);
      lip.rotation.x = 0.48;
      const belly = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), accentMat);
      belly.scale.set(0.65, 0.5, 1.9);
      belly.position.y = -0.018;
      g.add(body, lip, belly);
    } else if (lure.actionStyle === 'spinner') {
      // Flashing silver inline spinner blade + dressed treble hook
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 6), hookMat);
      shaft.rotation.x = Math.PI / 2;
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), accentMat);
      bead.position.z = -0.02;
      const blade = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), mainMat);
      blade.scale.set(0.45, 0.14, 1.35);
      blade.position.set(0.02, 0.025, 0.02);
      this.spinnerBlade = blade;
      g.add(shaft, bead, blade);
    } else {
      // Deep weighted jig head + fluttering silicone skirt
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), mainMat);
      const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.13, 10), accentMat);
      skirt.rotation.x = -Math.PI / 2;
      skirt.position.z = -0.075;
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.004, 6, 12, Math.PI * 1.2), hookMat);
      hook.position.set(0, -0.015, -0.06);
      g.add(head, skirt, hook);
    }

    this.activeLureMesh = g;
    this.lureGroup.add(g);
  }

  public triggerCastWhip(): void {
    this.castKick = 1.0;
  }

  public update(params: {
    dt: number;
    elapsed: number;
    tension01: number;
    castCharge01: number;
    rodSteer: number;
    pumpAmount: number;
    reelSpeed: number;
    lureWorldPos: THREE.Vector3;
    lineVisible: boolean;
    rodVisible: boolean;
  }): void {
    const {
      dt,
      elapsed,
      tension01,
      castCharge01,
      rodSteer,
      pumpAmount,
      reelSpeed,
      lureWorldPos,
      lineVisible,
      rodVisible,
    } = params;

    this.rodRoot.visible = rodVisible;

    // Smoothly decay cast whip spring
    this.castKick = Math.max(0, this.castKick - dt * 3.8);

    // Compute rod pose (pitch & yaw)
    const breathe = Math.sin(elapsed * 1.65) * 0.012;
    const targetPitch =
      0.24 +
      castCharge01 * 0.72 -
      this.castKick * 0.58 +
      pumpAmount * 0.34 -
      tension01 * 0.14 +
      breathe;
    const targetYaw = -rodSteer * 0.42;

    const lerpRate = Math.min(1, dt * 11);
    this.currentPitch += (targetPitch - this.currentPitch) * lerpRate;
    this.currentYaw += (targetYaw - this.currentYaw) * lerpRate;

    this.rodRoot.rotation.set(this.currentPitch, this.currentYaw, -rodSteer * 0.12);

    // Dynamic parabolic blank flex (Euler-Bernoulli tip deflection)
    const vibration = tension01 > 0.4 ? Math.sin(elapsed * 42) * 0.03 * tension01 : 0;
    const targetBend =
      tension01 * 0.78 +
      castCharge01 * 0.18 -
      this.castKick * 0.25 +
      vibration;
    const targetSideBend = rodSteer * tension01 * 0.28;

    this.currentBend += (targetBend - this.currentBend) * Math.min(1, dt * 15);
    this.currentSideBend += (targetSideBend - this.currentSideBend) * Math.min(1, dt * 12);

    // Deform rod blank vertices in place (zero allocations!)
    const posAttr = this.blankMesh.geometry.attributes.position as THREE.BufferAttribute;
    const restPos = this.blankMesh.geometry.userData.restPos as Float32Array;
    const startZ = -0.28;

    for (let i = 0; i < posAttr.count; i++) {
      const rx = restPos[i * 3];
      const ry = restPos[i * 3 + 1];
      const rz = restPos[i * 3 + 2];
      const t = Math.max(0, Math.min(1, (startZ - rz) / this.blankLen));
      const flex = t * t * (0.4 + 0.6 * t); // cubic-ish cantilever bend
      const dropY = -flex * this.currentBend * 1.05;
      const sideX = -flex * this.currentSideBend * 0.85;
      // Preserve approximate arc length when bending heavily
      const foreshortenZ = flex * this.currentBend * this.currentBend * 0.32;
      posAttr.setXYZ(i, rx + sideX, ry + dropY, rz + foreshortenZ);
    }
    posAttr.needsUpdate = true;

    // Position line guides along deformed blank curve
    for (const guide of this.guides) {
      const t = guide.userData.frac as number;
      const flex = t * t * (0.4 + 0.6 * t);
      const gz = startZ - t * this.blankLen + flex * this.currentBend * this.currentBend * 0.32;
      const gy = -flex * this.currentBend * 1.05 - 0.018;
      const gx = -flex * this.currentSideBend * 0.85;
      guide.position.set(gx, gy, gz);
    }

    // Spin reel crank & bail smoothly when reeling or when fish takes drag
    if (Math.abs(reelSpeed) > 0.01) {
      this.reelHandleGroup.rotation.x += reelSpeed * dt * 11;
      this.reelRotorGroup.rotation.z -= reelSpeed * dt * 18;
    }

    // Spin inline spinner blade underwater
    if (this.spinnerBlade) {
      this.spinnerBlade.rotation.z += dt * (8 + Math.abs(reelSpeed) * 28);
    }

    // Compute exact world position of rod tip
    const tipFlex = 1.0;
    const tipLocalX = -tipFlex * this.currentSideBend * 0.85;
    const tipLocalY = -tipFlex * this.currentBend * 1.05;
    const tipLocalZ = startZ - this.blankLen + this.currentBend * this.currentBend * 0.32;
    this.rodRoot.updateMatrixWorld(true);
    this.rodTipWorld.set(tipLocalX, tipLocalY, tipLocalZ).applyMatrix4(this.rodRoot.matrixWorld);

    // Update catenary fishing line from rod tip -> lureWorldPos
    this.fishingLine.visible = lineVisible;
    if (lineVisible) {
      const dist = this.rodTipWorld.distanceTo(lureWorldPos);
      // Slack curve sags gracefully when tension is low, snaps laser-taut under high tension
      const sag = Math.max(0, (1 - tension01 * 1.35)) * Math.min(1.6, dist * 0.07);
      const highStressVib = tension01 > 0.72 ? (tension01 - 0.72) * 0.045 : 0;

      for (let i = 0; i <= LINE_SEGMENTS; i++) {
        const t = i / LINE_SEGMENTS;
        this.tmpVec.lerpVectors(this.rodTipWorld, lureWorldPos, t);
        const parabola = 4 * t * (1 - t);
        this.tmpVec.y -= sag * parabola;
        if (highStressVib > 0) {
          this.tmpVec.x += Math.sin(elapsed * 75 + t * 18) * highStressVib * parabola;
        }
        // Keep line above water slightly except near submerged lure
        if (t < 0.75 && this.tmpVec.y < 0.02 && lureWorldPos.y >= -0.2) {
          this.tmpVec.y = 0.02;
        }
        this.linePositions[i * 3] = this.tmpVec.x;
        this.linePositions[i * 3 + 1] = this.tmpVec.y;
        this.linePositions[i * 3 + 2] = this.tmpVec.z;
      }
      this.lineGeo.attributes.position.needsUpdate = true;

      // Subtle visual tension cue on the line itself (silvery-white -> warm amber -> danger coral)
      if (tension01 > 0.8) {
        this.lineMat.color.setHex(0xff7854);
        this.lineMat.opacity = 0.92;
      } else if (tension01 > 0.5) {
        this.lineMat.color.setHex(0xf5d698);
        this.lineMat.opacity = 0.82;
      } else {
        this.lineMat.color.setHex(0xd8ecf5);
        this.lineMat.opacity = 0.68;
      }
    }

    // Keep tmpNormal referenced cleanly
    this.tmpNormal.set(0, 1, 0);
  }

  public dispose(): void {
    this.blankMesh.geometry.dispose();
    (this.blankMesh.material as THREE.Material).dispose();
    this.lineGeo.dispose();
    this.lineMat.dispose();
  }
}
