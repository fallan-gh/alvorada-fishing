import * as THREE from 'three';
import type { FishSpecies } from './FishCatalog';

export interface ProceduralFishAssets {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshPhysicalMaterial;
  swimUniform: { value: number };
  speedUniform: { value: number };
  texture: THREE.CanvasTexture;
}

const speciesTextureCache = new Map<string, THREE.CanvasTexture>();
let sharedScaleBump: THREE.CanvasTexture | null = null;
let sharedFinRayAlpha: THREE.CanvasTexture | null = null;

function getSharedScaleBump(): THREE.CanvasTexture {
  if (sharedScaleBump) return sharedScaleBump;
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#606060';
  ctx.fillRect(0, 0, w, h);

  const sx = 10;
  const sy = 8;
  for (let row = 0; row < h / sy + 1; row++) {
    const off = (row % 2) * (sx * 0.5);
    for (let col = 0; col < w / sx + 1; col++) {
      const cx = col * sx + off;
      const cy = row * sy;
      const g = ctx.createRadialGradient(cx - 1.5, cy, 0.5, cx, cy, 6.2);
      g.addColorStop(0, '#dcdcdc');
      g.addColorStop(0.72, '#969696');
      g.addColorStop(1, '#303030');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 6.2, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.fill();
    }
  }
  sharedScaleBump = new THREE.CanvasTexture(c);
  sharedScaleBump.wrapS = sharedScaleBump.wrapT = THREE.RepeatWrapping;
  return sharedScaleBump;
}

function getSharedFinRayAlpha(): THREE.CanvasTexture {
  if (sharedFinRayAlpha) return sharedFinRayAlpha;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  // Delicate translucent membrane with denser bony fin rays fanning outward
  ctx.fillStyle = '#a8a8a8';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    ctx.strokeStyle = i % 2 === 0 ? '#ffffff' : '#d2d2d2';
    ctx.lineWidth = i % 3 === 0 ? 4.2 : 2.4;
    ctx.beginPath();
    ctx.moveTo(0, size * 0.5);
    ctx.lineTo(size, t * size);
    ctx.stroke();
  }
  sharedFinRayAlpha = new THREE.CanvasTexture(c);
  sharedFinRayAlpha.wrapS = sharedFinRayAlpha.wrapT = THREE.RepeatWrapping;
  return sharedFinRayAlpha;
}

function createFishScaleTexture(species: FishSpecies): THREE.CanvasTexture {
  const cached = speciesTextureCache.get(species.id);
  if (cached) return cached;

  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Vertical anatomical gradient (dorsal -> flank -> belly)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, species.colors.dorsal);
  grad.addColorStop(0.32, species.colors.dorsal);
  grad.addColorStop(0.55, species.colors.flank);
  grad.addColorStop(0.84, species.colors.belly);
  grad.addColorStop(1.0, species.colors.belly);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle overlapping scale shimmer grid
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  const stepX = 14;
  const stepY = 11;
  for (let row = 0; row < h / stepY; row++) {
    const offset = (row % 2) * (stepX * 0.5);
    for (let col = 0; col < w / stepX + 1; col++) {
      ctx.beginPath();
      ctx.arc(col * stepX + offset, row * stepY, 7, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
    }
  }

  // Species-authentic markings
  const p = species.colors.pattern;
  if (p === 'spots') {
    // Iridescent pink lateral stripe for rainbow trout / salmon
    const band = ctx.createLinearGradient(0, h * 0.38, 0, h * 0.64);
    band.addColorStop(0, 'rgba(0,0,0,0)');
    band.addColorStop(0.5, `${species.colors.stripe}cc`);
    band.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = band;
    ctx.fillRect(40, h * 0.36, w - 80, h * 0.28);

    // Organic dorsal speckles
    ctx.fillStyle = 'rgba(18, 22, 20, 0.65)';
    for (let i = 0; i < 160; i++) {
      const sx = 35 + ((i * 89) % (w - 65));
      const sy = 14 + ((i * 53) % Math.floor(h * 0.54));
      const r = 1.6 + (i % 3);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (p === 'bars') {
    // Bold vertical tiger bars + tail ocellus eye-spot (Tucunaré-Açu!)
    ctx.fillStyle = `${species.colors.stripe}b8`;
    for (const bx of [130, 215, 298, 375]) {
      ctx.beginPath();
      ctx.ellipse(bx, h * 0.36, 18, h * 0.32, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
    // Iconic peacock bass golden-ringed tail ocellus
    ctx.fillStyle = '#f5d24a';
    ctx.beginPath();
    ctx.arc(w - 58, h * 0.46, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#121412';
    ctx.beginPath();
    ctx.arc(w - 58, h * 0.46, 10, 0, Math.PI * 2);
    ctx.fill();
  } else if (p === 'lateral') {
    // Dark jagged lateral line (Black Bass)
    ctx.fillStyle = `${species.colors.stripe}c4`;
    for (let x = 60; x < w - 45; x += 22) {
      const rh = 12 + Math.sin(x * 0.14) * 7;
      ctx.beginPath();
      ctx.ellipse(x, h * 0.48, 13, rh, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (p === 'gold') {
    // Metallic golden streaks along scale rows (Dourado!)
    ctx.strokeStyle = `${species.colors.stripe}99`;
    ctx.lineWidth = 2.5;
    for (let y = 32; y < h * 0.72; y += 16) {
      ctx.beginPath();
      ctx.moveTo(45, y);
      ctx.lineTo(w - 30, y + Math.sin(y) * 4);
      ctx.stroke();
    }
  } else if (p === 'scales') {
    // Large lustrous mirror carp scales along upper flank
    ctx.fillStyle = 'rgba(248, 224, 150, 0.42)';
    for (let i = 0; i < 42; i++) {
      const sx = 80 + ((i * 59) % (w - 130));
      const sy = 50 + ((i * 43) % (h * 0.48));
      ctx.beginPath();
      ctx.arc(sx, sy, 9 + (i % 5), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (p === 'catfish') {
    // Sharp white-to-charcoal Pirarara flank split + vibrant orange-red caudal flare
    ctx.fillStyle = '#ece6d8';
    ctx.fillRect(0, h * 0.56, w, h * 0.44);
    const tailGrad = ctx.createLinearGradient(w * 0.72, 0, w, 0);
    tailGrad.addColorStop(0, 'rgba(217, 77, 38, 0)');
    tailGrad.addColorStop(1, 'rgba(217, 77, 38, 0.95)');
    ctx.fillStyle = tailGrad;
    ctx.fillRect(w * 0.7, 0, w * 0.3, h);
  }

  // Gill plate curve (operculum) near head (left side, x ~ 105)
  ctx.strokeStyle = 'rgba(12, 16, 18, 0.52)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(82, h * 0.52, 46, -Math.PI * 0.34, Math.PI * 0.36);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  speciesTextureCache.set(species.id, tex);
  return tex;
}

/**
 * Creates a sculpted 3D fish group with:
 * - Anatomically tapered fusiform body along +Z (nose at +L/2, tail at -L/2)
 * - Dorsal, caudal (forked), pectoral, pelvic, and anal fins
 * - Glossy wet clearcoat PBR scales + GPU sinusoidal swimming vertex deformation
 * - Expressive 3D glossy eyes
 */
export function buildFishModel(
  species: FishSpecies,
  lengthMeters: number,
): {
  group: THREE.Group;
  setSwimParams: (time: number, freq: number, amp: number) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const s = species.bodyShape;
  const L = lengthMeters;
  const H = L * s.heightRatio;
  const W = L * s.widthRatio;

  const swimUniforms = {
    uSwimTime: { value: 0 },
    uSwimAmp: { value: 0.08 },
    uHalfLen: { value: L * 0.5 },
  };

  const injectSwimShader = (mat: THREE.MeshPhysicalMaterial, key: string): void => {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, swimUniforms);
      shader.vertexShader =
        `uniform float uSwimTime;
         uniform float uSwimAmp;
         uniform float uHalfLen;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           // Nose at +uHalfLen stays stable; spine undulates smoothly toward tail at -uHalfLen
           float tBody = clamp((uHalfLen - position.z) / max(0.05, uHalfLen * 2.0), 0.0, 1.35);
           float flex = tBody * tBody;
           transformed.x += sin(uSwimTime - tBody * 5.2) * uSwimAmp * flex * uHalfLen;`
        );
    };
    mat.customProgramCacheKey = () => key;
  };

  // === 1. SCULPTED FUSIFORM BODY ===
  const segLen = 22;
  const segRad = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segLen; iz++) {
    const t = iz / segLen; // 0 = nose (+L/2), 1 = tail base (-L/2)
    const z = (0.5 - t) * L;

    // Realistic anatomical fish profile curve
    let hProfile: number;
    let wProfile: number;
    if (t < 0.28) {
      const k = t / 0.28;
      hProfile = Math.pow(Math.sin(k * Math.PI * 0.5), 0.72);
      wProfile = Math.pow(Math.sin(k * Math.PI * 0.5), 0.65);
    } else {
      const k = (t - 0.28) / 0.72;
      hProfile = Math.max(0.11, Math.cos(k * Math.PI * 0.48) * (1 - k * 0.22));
      wProfile = Math.max(0.07, Math.cos(k * Math.PI * 0.49) * (1 - k * 0.36));
    }

    // Slight dorsal arch
    const spineY = Math.sin(t * Math.PI) * H * 0.08;

    for (let ir = 0; ir <= segRad; ir++) {
      const v = ir / segRad; // 0 = top dorsal, 0.5 = bottom belly, 1 = top dorsal
      const angle = v * Math.PI * 2;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      const x = sinA * W * 0.5 * wProfile;
      const y = cosA * H * 0.5 * hProfile + spineY;
      positions.push(x, y, z);
      // Map top (angle=0) to v=0, belly (angle=PI) to v=1 cleanly on both flanks
      const uvY = Math.abs(v <= 0.5 ? v * 2 : (1 - v) * 2);
      uvs.push(t, uvY);
    }
  }

  for (let iz = 0; iz < segLen; iz++) {
    for (let ir = 0; ir < segRad; ir++) {
      const a = iz * (segRad + 1) + ir;
      const b = a + 1;
      const c = (iz + 1) * (segRad + 1) + ir;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  bodyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  bodyGeo.setIndex(indices);
  bodyGeo.computeVertexNormals();

  const scaleTex = createFishScaleTexture(species);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: scaleTex,
    bumpMap: getSharedScaleBump(),
    bumpScale: 0.014,
    roughness: 0.22,
    metalness: species.id === 'dourado' ? 0.52 : 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    iridescence: 0.55,
    iridescenceIOR: 1.42,
    envMapIntensity: 1.35,
  });
  injectSwimShader(bodyMat, 'alvorada-fish-body');

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  group.add(bodyMesh);

  // === 2. TRANSLUCENT RAYED FINS (Caudal, Dorsal, Pectoral, Anal) ===
  const finMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(species.colors.fin),
    alphaMap: getSharedFinRayAlpha(),
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.9,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
  });
  injectSwimShader(finMat, 'alvorada-fish-fin');

  // Forked Caudal Tail Fin attached at z = -L * 0.48
  const tailLen = L * 0.24;
  const tailH = H * 0.72;
  const fork = tailLen * s.tailFork;
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, H * 0.08);
  tailShape.quadraticCurveTo(-tailLen * 0.55, tailH * 0.65, -tailLen, tailH);
  tailShape.lineTo(-tailLen + fork, 0);
  tailShape.lineTo(-tailLen, -tailH);
  tailShape.quadraticCurveTo(-tailLen * 0.55, -tailH * 0.65, 0, -H * 0.08);
  tailShape.closePath();

  const tailGeo = new THREE.ShapeGeometry(tailShape, 6);
  // Rotate so X->Z (extending backward along -Z), Y stays Y
  tailGeo.rotateY(Math.PI / 2);
  tailGeo.translate(0, 0, -L * 0.47);
  group.add(new THREE.Mesh(tailGeo, finMat));

  // Dorsal Fin along upper spine
  const dorsalShape = new THREE.Shape();
  const dLen = L * 0.30 * s.dorsalSize;
  const dH = H * 0.44 * s.dorsalSize;
  dorsalShape.moveTo(dLen * 0.5, 0);
  dorsalShape.quadraticCurveTo(dLen * 0.1, dH * 1.15, -dLen * 0.55, dH * 0.68);
  dorsalShape.lineTo(-dLen * 0.45, 0);
  dorsalShape.closePath();
  const dorsalGeo = new THREE.ShapeGeometry(dorsalShape, 6);
  dorsalGeo.rotateY(Math.PI / 2);
  dorsalGeo.translate(0, H * 0.44, L * 0.02);
  group.add(new THREE.Mesh(dorsalGeo, finMat));

  // Anal Fin underneath rear
  const analShape = new THREE.Shape();
  analShape.moveTo(L * 0.08, 0);
  analShape.lineTo(-L * 0.08, -H * 0.28);
  analShape.lineTo(-L * 0.12, 0);
  analShape.closePath();
  const analGeo = new THREE.ShapeGeometry(analShape, 4);
  analGeo.rotateY(Math.PI / 2);
  analGeo.translate(0, -H * 0.30, -L * 0.20);
  group.add(new THREE.Mesh(analGeo, finMat));

  // Paired Pectoral Fins
  const pecShape = new THREE.Shape();
  pecShape.moveTo(0, 0);
  pecShape.quadraticCurveTo(-L * 0.09, -H * 0.18, -L * 0.17, -H * 0.08);
  pecShape.quadraticCurveTo(-L * 0.10, H * 0.08, 0, 0);
  const pecGeoL = new THREE.ShapeGeometry(pecShape, 5);
  pecGeoL.rotateY(Math.PI / 2 - 0.58);
  pecGeoL.rotateZ(-0.35);
  pecGeoL.translate(W * 0.44, -H * 0.14, L * 0.16);
  group.add(new THREE.Mesh(pecGeoL, finMat));

  const pecGeoR = new THREE.ShapeGeometry(pecShape, 5);
  pecGeoR.rotateY(Math.PI / 2 + 0.58);
  pecGeoR.rotateZ(0.35);
  pecGeoR.translate(-W * 0.44, -H * 0.14, L * 0.16);
  group.add(new THREE.Mesh(pecGeoR, finMat));

  // === 3. GLOSSY 3D EYES ===
  const eyeR = Math.max(0.011, H * 0.115);
  const eyeGeo = new THREE.SphereGeometry(eyeR, 10, 8);
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: species.id === 'dourado' ? 0xf2c84b : 0xd8d2b8,
    roughness: 0.08,
    clearcoat: 1.0,
  });
  const pupilGeo = new THREE.SphereGeometry(eyeR * 0.58, 8, 6);
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.1 });

  for (const side of [-1, 1]) {
    const ex = side * W * 0.34;
    const ey = H * 0.11;
    const ez = L * 0.34;
    const eye = new THREE.Mesh(eyeGeo, irisMat);
    eye.position.set(ex, ey, ez);
    group.add(eye);
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(ex + side * eyeR * 0.55, ey, ez + eyeR * 0.25);
    group.add(pupil);
  }

  let swimPhase = 0;

  return {
    group,
    setSwimParams: (dt: number, freq: number, amp: number) => {
      swimPhase += dt * freq;
      swimUniforms.uSwimTime.value = swimPhase;
      swimUniforms.uSwimAmp.value = amp;
    },
    dispose: () => {
      bodyGeo.dispose();
      bodyMat.dispose();
      finMat.dispose();
      tailGeo.dispose();
      dorsalGeo.dispose();
      analGeo.dispose();
      pecGeoL.dispose();
      pecGeoR.dispose();
      eyeGeo.dispose();
      pupilGeo.dispose();
      irisMat.dispose();
      pupilMat.dispose();
    },
  };
}
