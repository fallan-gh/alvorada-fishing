import * as THREE from 'three';

export interface ProceduralTextureSet {
  woodAlbedo: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  woodRoughness: THREE.CanvasTexture;
  corkAlbedo: THREE.CanvasTexture;
  carbonAlbedo: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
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

  // Base weathered cedar/teak pier wood
  ctxAlb.fillStyle = '#5a4432';
  ctxAlb.fillRect(0, 0, w, h);
  ctxBmp.fillStyle = '#808080';
  ctxBmp.fillRect(0, 0, w, h);
  ctxRgh.fillStyle = '#b0b0b0';
  ctxRgh.fillRect(0, 0, w, h);

  // Grain fibers
  for (let y = 0; y < h; y++) {
    const wave = Math.sin(y * 0.09) * 14 + Math.sin(y * 0.37) * 5;
    const tone = Math.sin((y + wave) * 0.25);
    const r = Math.floor(82 + tone * 18 + (Math.sin(y * 1.7) * 6));
    const g = Math.floor(62 + tone * 13);
    const b = Math.floor(46 + tone * 9);
    ctxAlb.fillStyle = `rgb(${r},${g},${b})`;
    ctxAlb.fillRect(0, y, w, 1);

    const bv = Math.floor(128 + tone * 38);
    ctxBmp.fillStyle = `rgb(${bv},${bv},${bv})`;
    ctxBmp.fillRect(0, y, w, 1);

    const rv = Math.floor(175 - tone * 26);
    ctxRgh.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxRgh.fillRect(0, y, w, 1);
  }

  // Subtle plank knots & weathered streaks
  for (let i = 0; i < 180; i++) {
    const x = (i * 73) % w;
    const y = (i * 137) % h;
    const len = 40 + (i % 90);
    ctxAlb.fillStyle = i % 2 === 0 ? 'rgba(32, 22, 14, 0.16)' : 'rgba(130, 108, 86, 0.10)';
    ctxAlb.fillRect(x, y, len, 1.5);
    ctxBmp.fillStyle = 'rgba(40,40,40,0.22)';
    ctxBmp.fillRect(x, y, len, 1.5);
  }

  // Damp moss near plank joints
  for (let k = 0; k < 5; k++) {
    const kx = (k * 107 + 44) % w;
    const ky = (k * 97 + 60) % h;
    const g = ctxAlb.createRadialGradient(kx, ky, 2, kx, ky, 22);
    g.addColorStop(0, 'rgba(38, 25, 16, 0.65)');
    g.addColorStop(0.5, 'rgba(65, 48, 34, 0.25)');
    g.addColorStop(1, 'rgba(65, 48, 34, 0)');
    ctxAlb.fillStyle = g;
    ctxAlb.beginPath();
    ctxAlb.ellipse(kx, ky, 26, 10, 0, 0, Math.PI * 2);
    ctxAlb.fill();
  }

  const albedo = new THREE.CanvasTexture(cAlb);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = 4;

  const bump = new THREE.CanvasTexture(cBmp);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = 4;

  const roughness = new THREE.CanvasTexture(cRgh);
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;

  return { albedo, bump, roughness };
}

function createCorkTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#b98f61';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97 + Math.floor(i / 256) * 31) % 256;
    const s = 1 + (i % 4);
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(92, 60, 32, 0.32)'
        : i % 3 === 1
          ? 'rgba(218, 184, 138, 0.26)'
          : 'rgba(135, 96, 56, 0.25)';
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
  ctxAlb.fillStyle = '#181c22';
  ctxAlb.fillRect(0, 0, 128, 128);
  ctxBmp.fillStyle = '#707070';
  ctxBmp.fillRect(0, 0, 128, 128);

  const cell = 8;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const diag = ((x + y) / cell) % 2 === 0;
      ctxAlb.fillStyle = diag ? '#252b34' : '#12151a';
      ctxAlb.fillRect(x, y, cell - 1, cell - 1);
      ctxBmp.fillStyle = diag ? '#c8c8c8' : '#404040';
      ctxBmp.fillRect(x, y, cell - 1, cell - 1);
    }
  }
  const albedo = new THREE.CanvasTexture(cAlb);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(3, 28);

  const bump = new THREE.CanvasTexture(cBmp);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 28);

  return { albedo, bump };
}

function createRockBumpTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    const x = (i * 89) % 256;
    const y = (i * 151) % 256;
    const r = 4 + (i % 18);
    const v = i % 2 === 0 ? 185 : 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.32)`);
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
    splashSprite,
    dropletSprite,
    glowSprite,
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}
