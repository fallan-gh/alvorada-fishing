import * as THREE from 'three';
import { getTerrainHeight } from './TerrainSystem';
import { sampleWaveHeight } from './WaterSystem';
import { SeededRng } from '../core/SeededRng';

interface LilyPadData {
  x: number;
  z: number;
  rot: number;
  scale: number;
  hasFlower: boolean;
}

export class VegetationSystem {
  public readonly group = new THREE.Group();
  private readonly windUniforms = {
    uTime: { value: 0 },
    uWindAmp: { value: 0.25 },
  };
  private readonly lilyMesh: THREE.InstancedMesh;
  private readonly flowerMesh: THREE.InstancedMesh;
  private readonly lilyData: LilyPadData[] = [];
  private readonly dummy = new THREE.Object3D();

  constructor() {
    const rng = new SeededRng(2026);

    // === 1. GPU-SWAYING COASTAL REEDS & SHORE GRASS (1 InstancedMesh, 0 CPU wind cost) ===
    this.buildInstancedReeds(rng);

    // === 2. LAYERED ALPINE PINE FOREST (Instanced trunks + 3-tier sculpted conifer canopies) ===
    this.buildPineForest(rng);

    // === 3. FLOATING LILY PADS & LOTUS BLOSSOMS IN THE SHELTERED COVE ===
    const { lilyMesh, flowerMesh } = this.buildLilyPads(rng);
    this.lilyMesh = lilyMesh;
    this.flowerMesh = flowerMesh;
    this.updateLilyPads(0, 0.85);
  }

  private buildInstancedReeds(rng: SeededRng): void {
    // Tapered 5-segment curved blade ribbon
    const bladeGeo = new THREE.PlaneGeometry(0.075, 1.35, 1, 5);
    bladeGeo.translate(0, 0.675, 0);
    const pos = bladeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = y / 1.35;
      // Taper width to tip
      pos.setX(i, pos.getX(i) * (1 - t * 0.88));
      // Natural organic forward curve
      pos.setZ(i, t * t * 0.16);
    }
    bladeGeo.computeVertexNormals();

    const reedMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.4,
    });

    reedMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.windUniforms);
      shader.vertexShader =
        `uniform float uTime;
         uniform float uWindAmp;
         varying float vBladeT;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vBladeT = clamp(position.y / 1.35, 0.0, 1.0);
           #ifdef USE_INSTANCING
             float phase = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.28;
           #else
             float phase = 0.0;
           #endif
           float bend = vBladeT * vBladeT;
           float gust = sin(uTime * 1.9 + phase) * 0.65 + sin(uTime * 3.4 + phase * 1.7) * 0.35;
           transformed.x += gust * uWindAmp * bend * 0.45;
           transformed.z += cos(uTime * 1.4 + phase * 0.9) * uWindAmp * bend * 0.28;`
        );
      shader.fragmentShader =
        `varying float vBladeT;\n` +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           // Darken root for grounded AO, brighten warm sun-kissed tips
           diffuseColor.rgb *= mix(0.45, 1.18, vBladeT);`
        );
    };
    reedMat.customProgramCacheKey = () => 'alvorada-reed-wind';

    const maxReeds = 2600;
    const reeds = new THREE.InstancedMesh(bladeGeo, reedMat, maxReeds);
    const col = new THREE.Color();
    const dummy = new THREE.Object3D();
    let count = 0;

    // Scatter clusters along shallow banks & left lily cove
    for (let cluster = 0; cluster < 140 && count < maxReeds; cluster++) {
      const angle = rng.range(0, Math.PI * 2);
      const dist = rng.range(32, 68);
      const cx = Math.cos(angle) * dist * 1.12;
      const cz = -34 + Math.sin(angle) * dist * 0.82;
      if (Math.abs(cx) < 4.5 && cz > -3 && cz < 12) continue;

      const baseH = getTerrainHeight(cx, cz);
      if (baseH < -0.75 || baseH > 1.8) continue;

      const bladesInCluster = rng.int(12, 24);
      for (let b = 0; b < bladesInCluster && count < maxReeds; b++) {
        const bx = cx + rng.range(-1.9, 1.9);
        const bz = cz + rng.range(-1.9, 1.9);
        const by = getTerrainHeight(bx, bz);
        if (by < -0.8 || by > 2.2) continue;

        dummy.position.set(bx, by - 0.08, bz);
        dummy.rotation.set(rng.range(-0.18, 0.18), rng.range(0, Math.PI * 2), rng.range(-0.18, 0.18));
        const sc = rng.range(0.65, 1.55);
        dummy.scale.set(sc * 0.9, sc, sc);
        dummy.updateMatrix();
        reeds.setMatrixAt(count, dummy.matrix);

        // Varied olive, sage, and golden-tipped reed hues
        col.setHSL(rng.range(0.18, 0.29), rng.range(0.32, 0.52), rng.range(0.24, 0.42));
        reeds.setColorAt(count, col);
        count++;
      }
    }

    reeds.count = count;
    reeds.instanceMatrix.needsUpdate = true;
    if (reeds.instanceColor) reeds.instanceColor.needsUpdate = true;
    this.group.add(reeds);
  }

  private buildSpruceBoughGeometry(radius: number, height: number, yOffset: number, seed: number): THREE.BufferGeometry {
    // Organic jagged conifer whorl (18 radial segments x 4 height rings with drooping notched bough tips)
    const geo = new THREE.ConeGeometry(radius, height, 18, 4, true);
    geo.translate(0, yOffset, 0);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const minY = yOffset - height * 0.5;

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const tH = Math.max(0, Math.min(1, (y - minY) / height)); // 0 = bottom rim, 1 = apex
      const angle = Math.atan2(z, x);
      const r = Math.hypot(x, z);

      if (r > 0.02) {
        // Jagged organic branch clusters alternating outward & inward + downward gravity droop
        const boughWave =
          Math.sin(angle * 7 + seed * 2.3) * 0.22 +
          Math.cos(angle * 13 - seed * 1.7) * 0.14 +
          Math.sin(tH * Math.PI * 3 + angle * 5) * 0.1;
        const flare = 1.0 + boughWave * (1.0 - tH * 0.55);
        x *= flare;
        z *= flare;
        // Droop outer bough tips slightly like real alpine spruce
        y -= (1.0 - tH) * (0.38 + Math.max(0, boughWave) * 0.55);
      }

      pos.setXYZ(i, x, y, z);

      // Bake inner/lower cavity AO into vertex color so foliage has deep photographic volume!
      const tipLight = 0.42 + tH * 0.58 + (r / Math.max(0.1, radius)) * 0.18;
      const ao = Math.min(1.12, Math.max(0.32, tipLight));
      colors[i * 3] = ao * 0.92;
      colors[i * 3 + 1] = ao;
      colors[i * 3 + 2] = ao * 0.9;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  private buildPineForest(rng: SeededRng): void {
    // 1 trunk InstancedMesh + 5 sculpted organic spruce whorls (6 draw calls for ~480 realistic pines!)
    const trunkGeo = new THREE.CylinderGeometry(0.12, 0.36, 5.4, 8);
    trunkGeo.translate(0, 2.7, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x33241a,
      roughness: 0.95,
      metalness: 0.0,
    });

    const tierSpecs = [
      { r: 2.85, h: 3.4, y: 3.5, s: 1.1 },
      { r: 2.45, h: 3.3, y: 5.3, s: 2.7 },
      { r: 2.0, h: 3.1, y: 7.0, s: 4.3 },
      { r: 1.48, h: 2.8, y: 8.6, s: 5.9 },
      { r: 0.95, h: 2.5, y: 10.1, s: 7.4 },
    ];

    const pineMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.91,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.28,
    });

    // Subtle canopy sway in high winds + micro-needle breakup in fragment shader
    pineMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.windUniforms);
      shader.vertexShader =
        `uniform float uTime; uniform float uWindAmp; varying vec3 vPinePos;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vPinePos = position;
           #ifdef USE_INSTANCING
             float tPhase = instanceMatrix[3].x * 0.11 + instanceMatrix[3].z * 0.13;
           #else
             float tPhase = 0.0;
           #endif
           float ht = max(0.0, (position.y - 2.0) / 10.0);
           transformed.x += sin(uTime * 0.95 + tPhase) * uWindAmp * ht * 0.24;`
        );
      shader.fragmentShader =
        `varying vec3 vPinePos;
         float pineHash(vec3 p) {
           p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
           p *= 17.0;
           return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
         }\n` +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float organic = pineHash(floor(vPinePos * 3.8)) * 0.6 + pineHash(floor(vPinePos * 9.5)) * 0.4;
           diffuseColor.rgb *= (0.76 + organic * 0.34);`
        );
    };
    pineMat.customProgramCacheKey = () => 'alvorada-pine-spruce';

    const maxTrees = 480;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, maxTrees);
    const tiers = tierSpecs.map(
      (spec) =>
        new THREE.InstancedMesh(
          this.buildSpruceBoughGeometry(spec.r, spec.h, spec.y, spec.s),
          pineMat,
          maxTrees,
        ),
    );

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let placed = 0;

    for (let i = 0; i < 1800 && placed < maxTrees; i++) {
      const angle = rng.range(0, Math.PI * 2);
      const dist = rng.range(54, 158);
      const tx = Math.cos(angle) * dist * 1.15;
      const tz = -34 + Math.sin(angle) * dist * 0.88;

      if (Math.abs(tx) < 11 && tz > -2 && tz < 18) continue;

      const ty = getTerrainHeight(tx, tz);
      if (ty < 0.85 || ty > 25) continue;

      const scale = rng.range(0.75, 1.8) * (dist > 105 ? 1.25 : 1.0);
      dummy.position.set(tx, ty - 0.35, tz);
      dummy.rotation.set(rng.range(-0.04, 0.04), rng.range(0, Math.PI * 2), rng.range(-0.04, 0.04));
      dummy.scale.set(scale, scale * rng.range(0.92, 1.32), scale);
      dummy.updateMatrix();

      trunks.setMatrixAt(placed, dummy.matrix);
      // Rich deep alpine spruce/cedar greens (photographic, never washed-out pastel!)
      const hue = rng.range(0.30, 0.40);
      const sat = rng.range(0.30, 0.48);
      const lum = rng.range(0.08, 0.165);
      col.setHSL(hue, sat, lum);

      for (let t = 0; t < tiers.length; t++) {
        tiers[t].setMatrixAt(placed, dummy.matrix);
        const tierCol = col.clone().offsetHSL(0, 0.02 * (t / 4), t * 0.012);
        tiers[t].setColorAt(placed, tierCol);
      }
      placed++;
    }

    trunks.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    this.group.add(trunks);
    for (const tier of tiers) {
      tier.count = placed;
      tier.instanceMatrix.needsUpdate = true;
      if (tier.instanceColor) tier.instanceColor.needsUpdate = true;
      this.group.add(tier);
    }
  }

  private buildLilyPads(rng: SeededRng): {
    lilyMesh: THREE.InstancedMesh;
    flowerMesh: THREE.InstancedMesh;
  } {
    // Authentic notched circular lily pad
    const shape = new THREE.Shape();
    const radius = 0.44;
    shape.moveTo(0, 0);
    shape.absarc(0, 0, radius, 0.22, Math.PI * 2 - 0.22, false);
    shape.lineTo(0, 0);
    const padGeo = new THREE.ShapeGeometry(shape, 18);
    padGeo.rotateX(-Math.PI / 2);

    const padMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.02,
      side: THREE.DoubleSide,
      envMapIntensity: 0.7,
    });

    const flowerGeo = new THREE.ConeGeometry(0.12, 0.14, 7);
    flowerGeo.rotateX(Math.PI);
    flowerGeo.translate(0, 0.09, 0);
    const flowerMat = new THREE.MeshStandardMaterial({
      color: 0xfff0f2,
      emissive: 0x261218,
      emissiveIntensity: 0.3,
      roughness: 0.55,
    });

    // Cluster lily pads in the sheltered left cove (Bass & Tucunaré hotspot!)
    const padCount = 58;
    for (let i = 0; i < padCount; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.next()) * 11.5;
      const x = -19 + Math.cos(a) * r;
      const z = -17 + Math.sin(a) * r * 0.85;
      if (getTerrainHeight(x, z) > -0.35) continue;
      this.lilyData.push({
        x,
        z,
        rot: rng.range(0, Math.PI * 2),
        scale: rng.range(0.62, 1.38),
        hasFlower: rng.next() < 0.26,
      });
    }

    const lilyMesh = new THREE.InstancedMesh(padGeo, padMat, Math.max(1, this.lilyData.length));
    const flowerCount = this.lilyData.filter((d) => d.hasFlower).length;
    const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, Math.max(1, flowerCount));
    const col = new THREE.Color();

    for (let i = 0; i < this.lilyData.length; i++) {
      col.setHSL(rng.range(0.26, 0.34), rng.range(0.42, 0.58), rng.range(0.22, 0.34));
      lilyMesh.setColorAt(i, col);
    }
    if (lilyMesh.instanceColor) lilyMesh.instanceColor.needsUpdate = true;

    this.group.add(lilyMesh);
    this.group.add(flowerMesh);
    return { lilyMesh, flowerMesh };
  }

  private updateLilyPads(elapsed: number, waveScale: number): void {
    let fIdx = 0;
    for (let i = 0; i < this.lilyData.length; i++) {
      const d = this.lilyData[i];
      const wy = sampleWaveHeight(d.x, d.z, elapsed, waveScale);
      this.dummy.position.set(d.x, wy + 0.025, d.z);
      this.dummy.rotation.set(
        Math.sin(elapsed * 1.4 + d.x) * 0.05 * waveScale,
        d.rot + Math.sin(elapsed * 0.3 + i) * 0.04,
        Math.cos(elapsed * 1.2 + d.z) * 0.05 * waveScale,
      );
      this.dummy.scale.setScalar(d.scale);
      this.dummy.updateMatrix();
      this.lilyMesh.setMatrixAt(i, this.dummy.matrix);

      if (d.hasFlower) {
        this.dummy.scale.setScalar(d.scale * 0.9);
        this.dummy.updateMatrix();
        this.flowerMesh.setMatrixAt(fIdx++, this.dummy.matrix);
      }
    }
    this.lilyMesh.instanceMatrix.needsUpdate = true;
    this.flowerMesh.instanceMatrix.needsUpdate = true;
  }

  public update(elapsed: number, windStrength: number, waveScale: number): void {
    this.windUniforms.uTime.value = elapsed;
    this.windUniforms.uWindAmp.value = windStrength * 0.52;
    this.updateLilyPads(elapsed, waveScale);
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}
