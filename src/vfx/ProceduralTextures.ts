import * as THREE from 'three';

export interface ProceduralTextureSet {
  woodAlbedo: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  woodRoughness: THREE.CanvasTexture;
  corkAlbedo: THREE.CanvasTexture;
  carbonAlbedo: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
  waterNormalA: THREE.CanvasTexture;
  waterNormalB: THREE.CanvasTexture;
  terrainDetailAlbedo: THREE.CanvasTexture;
  terrainDetailNormal: THREE.CanvasTexture;
  pineBranchAlbedo: THREE.CanvasTexture;
  pineBranchAlpha: THREE.CanvasTexture;
  splashSprite: THREE.CanvasTexture;
  dropletSprite: THREE.CanvasTexture;
  glowSprite: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

// Deterministic tileable periodic value noise (seamless wrap at period P)
function periodicHash(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileableNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = periodicHash(ix, iy, freq, seed);
  const b = periodicHash(ix + 1, iy, freq, seed);
  const c = periodicHash(ix, iy + 1, freq, seed);
  const d = periodicHash(ix + 1, iy + 1, freq, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function createSeamlessWaterNormalMap(size: number, seed: number, anisotropyX: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Multi-octave tileable capillary ripples + elongated wind wavelets
      let h = 0;
      h += tileableNoise(u, v, 6, seed) * 0.45;
      h += tileableNoise(u, v, 12, seed + 11) * 0.28;
      h += tileableNoise(u, v, 24, seed + 23) * 0.16;
      h += tileableNoise(u, v, 48, seed + 37) * 0.08;
      // Directional wind chop harmonics (exact integer multiples so perfectly tileable)
      h += Math.sin((u * 4 + v * 2) * Math.PI * 2 + seed) * 0.09 * anisotropyX;
      h += Math.sin((u * 9 - v * 5) * Math.PI * 2 + seed * 2) * 0.045;
      heights[y * size + x] = h;
    }
  }

  const img = ctx.createImageData(size, size);
  const d = img.data;
  const strength = 5.4;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createTerrainDetailMaps(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 256;
  const [cAlb, ctxAlb] = makeCanvas(size, size);
  const [cNrm, ctxNrm] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);
  const imgAlb = ctxAlb.createImageData(size, size);
  const da = imgAlb.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileableNoise(u, v, 8, 101);
      const n2 = tileableNoise(u, v, 16, 202);
      const n3 = tileableNoise(u, v, 32, 303);
      const n4 = tileableNoise(u, v, 64, 404);
      const h = n1 * 0.45 + n2 * 0.28 + n3 * 0.17 + n4 * 0.1;
      heights[y * size + x] = h;

      // Neutral high-frequency organic detail multiplier around ~200..255 so vertex color carries hue
      const lum = Math.round(168 + h * 86);
      const warm = Math.round((n2 - 0.5) * 16);
      const idx = (y * size + x) * 4;
      da[idx] = Math.min(255, Math.max(120, lum + warm));
      da[idx + 1] = Math.min(255, Math.max(120, lum + Math.round(warm * 0.4)));
      da[idx + 2] = Math.min(255, Math.max(120, lum - warm));
      da[idx + 3] = 255;
    }
  }
  ctxAlb.putImageData(imgAlb, 0, 0);

  const imgN = ctxNrm.createImageData(size, size);
  const dn = imgN.data;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * 6.5;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * 6.5;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      dn[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      dn[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      dn[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      dn[idx + 3] = 255;
    }
  }
  ctxNrm.putImageData(imgN, 0, 0);

  const albedo = new THREE.CanvasTexture(cAlb);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = 8;

  const normal = new THREE.CanvasTexture(cNrm);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = 8;

  return { albedo, normal };
}

/**
 * High-detail alpha-tested conifer branch frond texture (512x512):
 * woody central bough, radiating lateral twigs, and ~2,800 individual layered pine needles
 * with deep interior shadow to bright sunlit tips so trees look like real alpine spruce!
 */
function createPineBranchTextures(): { albedo: THREE.CanvasTexture; alpha: THREE.CanvasTexture } {
  const size = 512;
  const [cAlb, ctxAlb] = makeCanvas(size, size);
  const [cAlp, ctxAlp] = makeCanvas(size, size);

  ctxAlb.clearRect(0, 0, size, size);
  ctxAlp.fillStyle = '#000000';
  ctxAlp.fillRect(0, 0, size, size);

  let s = 918273;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };

  // Draw woody central stem (bottom center y=500 upward to tip y=36)
  const drawBranchWithNeedles = (
    x0: number,
    y0: number,
    angle: number,
    length: number,
    thickness: number,
    needleLen: number,
    depth: number,
  ) => {
    const x1 = x0 + Math.cos(angle) * length;
    const y1 = y0 + Math.sin(angle) * length;

    // Bark twig
    ctxAlb.strokeStyle = depth === 0 ? '#3a291d' : '#4a3524';
    ctxAlb.lineWidth = thickness;
    ctxAlb.lineCap = 'round';
    ctxAlb.beginPath();
    ctxAlb.moveTo(x0, y0);
    ctxAlb.lineTo(x1, y1);
    ctxAlb.stroke();

    ctxAlp.strokeStyle = '#ffffff';
    ctxAlp.lineWidth = thickness + 1;
    ctxAlp.lineCap = 'round';
    ctxAlp.beginPath();
    ctxAlp.moveTo(x0, y0);
    ctxAlp.lineTo(x1, y1);
    ctxAlp.stroke();

    // Dense overlapping pine needles sprouting along both sides of the twig
    const steps = Math.floor(length * (depth === 0 ? 0.55 : 0.72));
    for (let i = 0; i < steps; i++) {
      const t = i / Math.max(1, steps);
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t;
      const taper = 1 - t * 0.48;

      for (const side of [-1, 1]) {
        const nAngle = angle + side * (0.42 + rand() * 0.55);
        const nLen = needleLen * taper * (0.62 + rand() * 0.58);
        const nx = px + Math.cos(nAngle) * nLen;
        const ny = py + Math.sin(nAngle) * nLen;

        // Rich dark spruce interior transitioning to olive-emerald sunlit tips
        const tipBright = (1 - depth * 0.12) * (0.55 + t * 0.45) + rand() * 0.25;
        const r = Math.round(28 + tipBright * 48);
        const g = Math.round(52 + tipBright * 84);
        const b = Math.round(32 + tipBright * 40);

        ctxAlb.strokeStyle = `rgb(${r},${g},${b})`;
        ctxAlb.lineWidth = 2.6 + rand() * 1.6;
        ctxAlb.beginPath();
        ctxAlb.moveTo(px, py);
        ctxAlb.lineTo(nx, ny);
        ctxAlb.stroke();

        ctxAlp.strokeStyle = '#ffffff';
        ctxAlp.lineWidth = 3.2 + rand() * 1.6;
        ctxAlp.beginPath();
        ctxAlp.moveTo(px, py);
        ctxAlp.lineTo(nx, ny);
        ctxAlp.stroke();
      }
    }

    // Spawn secondary lateral sub-twigs
    if (depth < 2) {
      const subCount = depth === 0 ? 9 : 4;
      for (let k = 1; k <= subCount; k++) {
        const t = 0.12 + (k / (subCount + 1)) * 0.8;
        const sx = x0 + (x1 - x0) * t;
        const sy = y0 + (y1 - y0) * t;
        const subLen = length * (1 - t * 0.58) * (depth === 0 ? 0.52 : 0.48);
        for (const side of [-1, 1]) {
          const subAngle = angle + side * (0.52 + rand() * 0.28);
          drawBranchWithNeedles(
            sx,
            sy,
            subAngle,
            subLen,
            Math.max(1.8, thickness * 0.56),
            needleLen * 0.76,
            depth + 1,
          );
        }
      }
    }
  };

  // Fill background of albedo canvas with matching dark pine green so mipmap bleeding never creates white halos!
  ctxAlb.save();
  ctxAlb.globalCompositeOperation = 'destination-over';
  drawBranchWithNeedles(size * 0.5, size - 16, -Math.PI * 0.5, size * 0.88, 9, 44, 0);
  ctxAlb.fillStyle = '#243c27';
  ctxAlb.fillRect(0, 0, size, size);
  ctxAlb.restore();

  const albedo = new THREE.CanvasTexture(cAlb);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 8;

  const alpha = new THREE.CanvasTexture(cAlp);
  alpha.anisotropy = 8;

  return { albedo, alpha };
}

function createWoodTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const [cAlb, ctxAlb] = makeCanvas(w, h);
  const [cBmp, ctxBmp] = makeCanvas(w, h);
  const [cRgh, ctxRgh] = makeCanvas(w, h);

  ctxAlb.fillStyle = '#533d2c';
  ctxAlb.fillRect(0, 0, w, h);
  ctxBmp.fillStyle = '#808080';
  ctxBmp.fillRect(0, 0, w, h);
  ctxRgh.fillStyle = '#a8a8a8';
  ctxRgh.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    const wave = Math.sin(y * 0.085) * 16 + Math.sin(y * 0.34) * 5;
    const tone = Math.sin((y + wave) * 0.24);
    const fine = Math.sin(y * 2.1) * 7;
    const r = Math.floor(78 + tone * 20 + fine);
    const g = Math.floor(58 + tone * 14 + fine * 0.7);
    const b = Math.floor(42 + tone * 10 + fine * 0.5);
    ctxAlb.fillStyle = `rgb(${r},${g},${b})`;
    ctxAlb.fillRect(0, y, w, 1);

    const bv = Math.floor(128 + tone * 46 + fine * 2);
    ctxBmp.fillStyle = `rgb(${bv},${bv},${bv})`;
    ctxBmp.fillRect(0, y, w, 1);

    const rv = Math.floor(170 - tone * 34);
    ctxRgh.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxRgh.fillRect(0, y, w, 1);
  }

  for (let i = 0; i < 260; i++) {
    const x = (i * 73) % w;
    const y = (i * 137) % h;
    const len = 35 + (i % 110);
    ctxAlb.fillStyle = i % 2 === 0 ? 'rgba(26, 18, 12, 0.20)' : 'rgba(138, 114, 90, 0.12)';
    ctxAlb.fillRect(x, y, len, 1.5);
    ctxBmp.fillStyle = 'rgba(32,32,32,0.28)';
    ctxBmp.fillRect(x, y, len, 1.5);
  }

  for (let k = 0; k < 6; k++) {
    const kx = (k * 107 + 44) % w;
    const ky = (k * 97 + 60) % h;
    const g = ctxAlb.createRadialGradient(kx, ky, 2, kx, ky, 24);
    g.addColorStop(0, 'rgba(32, 20, 12, 0.72)');
    g.addColorStop(0.5, 'rgba(58, 42, 28, 0.28)');
    g.addColorStop(1, 'rgba(58, 42, 28, 0)');
    ctxAlb.fillStyle = g;
    ctxAlb.beginPath();
    ctxAlb.ellipse(kx, ky, 28, 10, 0, 0, Math.PI * 2);
    ctxAlb.fill();
  }

  const albedo = new THREE.CanvasTexture(cAlb);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = 8;

  const bump = new THREE.CanvasTexture(cBmp);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = 4;

  const roughness = new THREE.CanvasTexture(cRgh);
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;

  return { albedo, bump, roughness };
}

function createCorkTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#ba8f60';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2000; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97 + Math.floor(i / 256) * 31) % 256;
    const s = 1 + (i % 4);
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(84, 54, 28, 0.36)'
        : i % 3 === 1
          ? 'rgba(224, 190, 144, 0.28)'
          : 'rgba(130, 92, 52, 0.26)';
    ctx.fillRect(x, y, s * 1.4, s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCarbonTextures(): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const [cAlb, ctxAlb] = makeCanvas(128, 128);
  const [cBmp, ctxBmp] = makeCanvas(128, 128);
  ctxAlb.fillStyle = '#14181e';
  ctxAlb.fillRect(0, 0, 128, 128);
  ctxBmp.fillStyle = '#707070';
  ctxBmp.fillRect(0, 0, 128, 128);

  const cell = 8;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const diag = ((x + y) / cell) % 2 === 0;
      ctxAlb.fillStyle = diag ? '#262d37' : '#101318';
      ctxAlb.fillRect(x, y, cell - 1, cell - 1);
      ctxBmp.fillStyle = diag ? '#d0d0d0' : '#383838';
      ctxBmp.fillRect(x, y, cell - 1, cell - 1);
    }
  }
  const albedo = new THREE.CanvasTexture(cAlb);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(3, 30);

  const bump = new THREE.CanvasTexture(cBmp);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 30);

  return { albedo, bump };
}

function createRockBumpTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 750; i++) {
    const x = (i * 89) % 256;
    const y = (i * 151) % 256;
    const r = 3 + (i % 18);
    const v = i % 2 === 0 ? 195 : 62;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.36)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createSoftSprite(kind: 'splash' | 'droplet' | 'glow'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 60);
  if (kind === 'splash') {
    g.addColorStop(0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.35, 'rgba(232,246,252,0.58)');
    g.addColorStop(0.7, 'rgba(210,235,245,0.18)');
    g.addColorStop(1, 'rgba(210,235,245,0)');
  } else if (kind === 'droplet') {
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(225,245,255,0.85)');
    g.addColorStop(0.75, 'rgba(180,225,240,0.2)');
    g.addColorStop(1, 'rgba(180,225,240,0)');
  } else {
    g.addColorStop(0, 'rgba(255,252,210,1)');
    g.addColorStop(0.3, 'rgba(255,220,120,0.65)');
    g.addColorStop(1, 'rgba(255,180,60,0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTextures(): ProceduralTextureSet {
  const wood = createWoodTextures();
  const corkAlbedo = createCorkTexture();
  const carbon = createCarbonTextures();
  const rockBump = createRockBumpTexture();
  const waterNormalA = createSeamlessWaterNormalMap(256, 17, 1.0);
  const waterNormalB = createSeamlessWaterNormalMap(256, 83, 0.7);
  const terrainDetail = createTerrainDetailMaps();
  const pineBranch = createPineBranchTextures();
  const splashSprite = createSoftSprite('splash');
  const dropletSprite = createSoftSprite('droplet');
  const glowSprite = createSoftSprite('glow');

  const all = [
    wood.albedo,
    wood.bump,
    wood.roughness,
    corkAlbedo,
    carbon.albedo,
    carbon.bump,
    rockBump,
    waterNormalA,
    waterNormalB,
    terrainDetail.albedo,
    terrainDetail.normal,
    pineBranch.albedo,
    pineBranch.alpha,
    splashSprite,
    dropletSprite,
    glowSprite,
  ];

  return {
    woodAlbedo: wood.albedo,
    woodBump: wood.bump,
    woodRoughness: wood.roughness,
    corkAlbedo,
    carbonAlbedo: carbon.albedo,
    carbonBump: carbon.bump,
    rockBump,
    waterNormalA,
    waterNormalB,
    terrainDetailAlbedo: terrainDetail.albedo,
    terrainDetailNormal: terrainDetail.normal,
    pineBranchAlbedo: pineBranch.albedo,
    pineBranchAlpha: pineBranch.alpha,
    splashSprite,
    dropletSprite,
    glowSprite,
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}
