import * as THREE from 'three';
import { getTerrainHeight } from './TerrainSystem';
import { sampleWaveHeight } from './WaterSystem';
import { SeededRng } from '../core/SeededRng';
import type { ProceduralTextureSet } from '../vfx/ProceduralTextures';

interface LilyPadData {
  x: number;
  z: number;
  rot: number;
  scale: number;
  hasFlower: boolean;
}

interface BirdData {
  mesh: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  centerX: number;
  centerZ: number;
  altitude: number;
  radius: number;
  speed: number;
  phase: number;
}

export class VegetationSystem {
  public readonly group = new THREE.Group();
  private readonly windUniforms = {
    uTime: { value: 0 },
    uWindAmp: { value: 0.25 },
    uSunDir: { value: new THREE.Vector3(0.3, 0.2, -0.9).normalize() },
    uSunColor: { value: new THREE.Color(0xffcfa0) },
  };
  private readonly lilyMesh: THREE.InstancedMesh;
  private readonly flowerMesh: THREE.InstancedMesh;
  private readonly lilyData: LilyPadData[] = [];
  private readonly birds: BirdData[] = [];
  private readonly dummy = new THREE.Object3D();

  constructor(textures: ProceduralTextureSet) {
    const rng = new SeededRng(2026);

    // === 1. GPU-SWAYING COASTAL REEDS & CATTAILS ===
    this.buildInstancedReedsAndCattails(rng);

    // === 2. PHOTOREALISTIC ALPHA-TESTED CONIFER FOREST (34-frond layered branch crowns) ===
    this.buildPhotorealPineForest(rng, textures);

    // === 3. SHORELINE BUSHES / FERN CLUSTERS BREAKING UP THE BANK LINE ===
    this.buildShorelineShrubs(rng, textures);

    // === 4. FLOATING LILY PADS & LOTUS BLOSSOMS IN THE SHELTERED COVE ===
    const { lilyMesh, flowerMesh } = this.buildLilyPads(rng);
    this.lilyMesh = lilyMesh;
    this.flowerMesh = flowerMesh;
    this.updateLilyPads(0, 0.85);

    // === 5. GLIDING VALLEY BIRDS FOR LIVING SCALE ===
    this.buildGlidingBirds(rng);
  }

  private buildInstancedReedsAndCattails(rng: SeededRng): void {
    const bladeGeo = new THREE.PlaneGeometry(0.08, 1.42, 1, 5);
    bladeGeo.translate(0, 0.71, 0);
    const pos = bladeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = y / 1.42;
      pos.setX(i, pos.getX(i) * (1 - t * 0.88));
      pos.setZ(i, t * t * 0.18);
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
           vBladeT = clamp(position.y / 1.42, 0.0, 1.0);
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
           diffuseColor.rgb *= mix(0.42, 1.22, vBladeT);`
        );
    };
    reedMat.customProgramCacheKey = () => 'alvorada-reed-wind-v2';

    const maxReeds = 3000;
    const reeds = new THREE.InstancedMesh(bladeGeo, reedMat, maxReeds);

    // Velvet brown cattail heads (taboas) rising from shallow clusters
    const cattailGeo = new THREE.CylinderGeometry(0.032, 0.034, 0.28, 7);
    cattailGeo.translate(0, 1.38, 0);
    const cattailMat = new THREE.MeshStandardMaterial({
      color: 0x4b2e1b,
      roughness: 0.96,
      metalness: 0.0,
    });
    const maxCattails = 260;
    const cattails = new THREE.InstancedMesh(cattailGeo, cattailMat, maxCattails);

    const col = new THREE.Color();
    const dummy = new THREE.Object3D();
    let count = 0;
    let catCount = 0;

    for (let cluster = 0; cluster < 170 && count < maxReeds; cluster++) {
      const angle = rng.range(0, Math.PI * 2);
      const dist = rng.range(30, 68);
      const cx = Math.cos(angle) * dist * 1.12;
      const cz = -34 + Math.sin(angle) * dist * 0.82;
      if (Math.abs(cx) < 4.5 && cz > -3 && cz < 12) continue;

      const baseH = getTerrainHeight(cx, cz);
      if (baseH < -0.78 || baseH > 1.75) continue;

      const bladesInCluster = rng.int(14, 26);
      for (let b = 0; b < bladesInCluster && count < maxReeds; b++) {
        const bx = cx + rng.range(-2.1, 2.1);
        const bz = cz + rng.range(-2.1, 2.1);
        const by = getTerrainHeight(bx, bz);
        if (by < -0.82 || by > 2.2) continue;

        dummy.position.set(bx, by - 0.08, bz);
        dummy.rotation.set(rng.range(-0.18, 0.18), rng.range(0, Math.PI * 2), rng.range(-0.18, 0.18));
        const sc = rng.range(0.68, 1.65);
        dummy.scale.set(sc * 0.9, sc, sc);
        dummy.updateMatrix();
        reeds.setMatrixAt(count, dummy.matrix);

        col.setHSL(rng.range(0.16, 0.28), rng.range(0.28, 0.48), rng.range(0.20, 0.36));
        reeds.setColorAt(count, col);
        count++;

        if (b < 2 && by < 0.35 && catCount < maxCattails) {
          cattails.setMatrixAt(catCount++, dummy.matrix);
        }
      }
    }

    reeds.count = count;
    reeds.instanceMatrix.needsUpdate = true;
    if (reeds.instanceColor) reeds.instanceColor.needsUpdate = true;
    this.group.add(reeds);

    cattails.count = catCount;
    cattails.instanceMatrix.needsUpdate = true;
    this.group.add(cattails);
  }

  /**
   * Builds a photorealistic multi-frond conifer crown out of 36 crossed/radiating arched
   * branch cards merged into a single BufferGeometry with baked core-to-tip vertex AO.
   * Rendered with high-res alpha-tested pine-needle texture so sky & light filter through!
   */
  private buildPhotorealPineCrownGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    let vOffset = 0;
    const rng = new SeededRng(4242);

    const addBranchCard = (
      baseY: number,
      azimuth: number,
      length: number,
      width: number,
      droopAngle: number,
      roll: number,
      aoBase: number,
      aoTip: number,
    ) => {
      // Curved 2-segment quad (6 verts, 4 tris) so every pine bough arches gracefully under gravity
      const cosA = Math.cos(azimuth);
      const sinA = Math.sin(azimuth);
      // Forward axis along branch outward direction, Side axis perpendicular
      const fx = cosA;
      const fz = sinA;
      const sx = -sinA;
      const sz = cosA;

      const cosR = Math.cos(roll);
      const sinR = Math.sin(roll);

      const rows = [
        { t: 0.0, w: width * 0.42, arch: 0.0, ao: aoBase },
        { t: 0.52, w: width * 0.52, arch: -0.14 * length, ao: (aoBase + aoTip) * 0.5 },
        { t: 1.0, w: width * 0.36, arch: -0.04 * length, ao: aoTip },
      ];

      for (const row of rows) {
        const dist = row.t * length;
        const cy = baseY + Math.sin(droopAngle) * dist + row.arch;
        const cx = fx * Math.cos(droopAngle) * dist;
        const cz = fz * Math.cos(droopAngle) * dist;

        for (const side of [-1, 1]) {
          const hw = side * row.w;
          const px = cx + sx * hw * cosR;
          const py = cy + hw * sinR;
          const pz = cz + sz * hw * cosR;
          positions.push(px, py, pz);

          // Outward-and-upward spherical normal so lighting wraps across the whole tree organically!
          const nx = fx * 0.55 + sx * side * 0.25;
          const ny = 0.72 + row.t * 0.15;
          const nz = fz * 0.55 + sz * side * 0.25;
          const nLen = Math.hypot(nx, ny, nz);
          normals.push(nx / nLen, ny / nLen, nz / nLen);

          uvs.push(side < 0 ? 0 : 1, 1 - row.t);
          colors.push(row.ao, row.ao, row.ao * 0.96);
        }
      }

      indices.push(
        vOffset + 0, vOffset + 1, vOffset + 2,
        vOffset + 1, vOffset + 3, vOffset + 2,
        vOffset + 2, vOffset + 3, vOffset + 4,
        vOffset + 3, vOffset + 5, vOffset + 4,
      );
      vOffset += 6;
    };

    // 8 natural vertical tiers of radiating conifer boughs from y=2.4m up to 11.8m spire (lush fuller volume)
    const tiers = [
      { y: 2.5, count: 7, len: 3.35, w: 2.95, droop: -0.36, ao: 0.52 },
      { y: 3.8, count: 7, len: 3.05, w: 2.75, droop: -0.28, ao: 0.62 },
      { y: 5.1, count: 6, len: 2.72, w: 2.50, droop: -0.20, ao: 0.72 },
      { y: 6.4, count: 6, len: 2.35, w: 2.22, droop: -0.10, ao: 0.82 },
      { y: 7.7, count: 5, len: 1.95, w: 1.90, droop: 0.02, ao: 0.92 },
      { y: 8.9, count: 5, len: 1.52, w: 1.55, droop: 0.18, ao: 1.0 },
      { y: 10.1, count: 4, len: 1.12, w: 1.18, droop: 0.42, ao: 1.08 },
      { y: 11.1, count: 3, len: 0.82, w: 0.88, droop: 0.88, ao: 1.14 },
    ];

    for (let ti = 0; ti < tiers.length; ti++) {
      const tier = tiers[ti];
      const angleOffset = ti * 0.68;
      for (let b = 0; b < tier.count; b++) {
        const az = angleOffset + (b / tier.count) * Math.PI * 2 + rng.range(-0.22, 0.22);
        const len = tier.len * rng.range(0.86, 1.15);
        const w = tier.w * rng.range(0.88, 1.14);
        const droop = tier.droop + rng.range(-0.08, 0.08);
        // Slightly tilted frond + subtle cross-volume so tree looks full from every angle
        addBranchCard(
          tier.y + rng.range(-0.25, 0.25),
          az,
          len,
          w,
          droop,
          rng.range(-0.35, 0.35),
          tier.ao * 0.55,
          tier.ao,
        );
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    return geo;
  }

  private buildPhotorealPineForest(rng: SeededRng, textures: ProceduralTextureSet): void {
    // Tapered rough-bark trunk extending cleanly through the entire crown
    const trunkGeo = new THREE.CylinderGeometry(0.06, 0.34, 10.8, 7);
    trunkGeo.translate(0, 5.4, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: textures.woodAlbedo,
      bumpMap: textures.woodBump,
      bumpScale: 0.08,
      color: 0x5c4635,
      roughness: 0.94,
      metalness: 0.0,
    });

    const crownGeo = this.buildPhotorealPineCrownGeometry();
    const crownMat = new THREE.MeshStandardMaterial({
      map: textures.pineBranchAlbedo,
      alphaMap: textures.pineBranchAlpha,
      alphaTest: 0.38,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.32,
    });

    // Wind sway + warm golden translucent backlighting when looking toward the low sun!
    crownMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.windUniforms);
      shader.vertexShader =
        `uniform float uTime;
         uniform float uWindAmp;
         varying vec3 vCrownWorld;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             float tPhase = instanceMatrix[3].x * 0.11 + instanceMatrix[3].z * 0.13;
           #else
             float tPhase = 0.0;
           #endif
           float ht = max(0.0, (position.y - 2.0) / 10.0);
           transformed.x += sin(uTime * 1.15 + tPhase + position.y * 0.4) * uWindAmp * ht * 0.28;
           transformed.z += cos(uTime * 0.85 + tPhase) * uWindAmp * ht * 0.18;`
        ).replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 cw = vec4(transformed, 1.0);
           #ifdef USE_INSTANCING
             cw = instanceMatrix * cw;
           #endif
           vCrownWorld = (modelMatrix * cw).xyz;`
        );
      shader.fragmentShader =
        `uniform vec3 uSunDir;
         uniform vec3 uSunColor;
         varying vec3 vCrownWorld;\n` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           // Subtle translucent pine-needle backlighting toward sun
           vec3 viewToTree = normalize(vCrownWorld - cameraPosition + vec3(1e-5));
           float backLit = pow(max(0.0001, dot(viewToTree, normalize(uSunDir + vec3(1e-5)))), 4.0);
           totalEmissiveRadiance += uSunColor * diffuseColor.rgb * backLit * 0.34;`
        );
    };
    crownMat.customProgramCacheKey = () => 'alvorada-photoreal-pine-crown';

    const maxTrees = 380;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, maxTrees);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, maxTrees);

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let placed = 0;

    for (let i = 0; i < 1600 && placed < maxTrees; i++) {
      const angle = rng.range(0, Math.PI * 2);
      const dist = rng.range(52, 152);
      const tx = Math.cos(angle) * dist * 1.15;
      const tz = -34 + Math.sin(angle) * dist * 0.88;

      if (Math.abs(tx) < 11 && tz > -2 && tz < 18) continue;

      const ty = getTerrainHeight(tx, tz);
      if (ty < 0.75 || ty > 24) continue;

      const scale = rng.range(0.78, 1.78) * (dist > 102 ? 1.2 : 1.0);
      dummy.position.set(tx, ty - 0.35, tz);
      dummy.rotation.set(rng.range(-0.04, 0.04), rng.range(0, Math.PI * 2), rng.range(-0.04, 0.04));
      dummy.scale.set(scale, scale * rng.range(0.92, 1.32), scale);
      dummy.updateMatrix();

      trunks.setMatrixAt(placed, dummy.matrix);
      crowns.setMatrixAt(placed, dummy.matrix);

      // Subtle natural forest color variation (deep blue-spruce, forest cedar, warm moss pine)
      col.setHSL(rng.range(0.27, 0.39), rng.range(0.16, 0.34), rng.range(0.62, 0.96));
      crowns.setColorAt(placed, col);
      placed++;
    }

    trunks.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.count = placed;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;

    this.group.add(trunks);
    this.group.add(crowns);
  }

  private buildShorelineShrubs(rng: SeededRng, textures: ProceduralTextureSet): void {
    // Low bushy shore ferns/shrubs made from 5 crossed foliage cards so shoreline feels lush & organic
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vo = 0;

    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const fx = Math.cos(a);
      const fz = Math.sin(a);
      const sx = -fz;
      const sz = fx;
      const w = 0.85;
      const h = 1.15;
      const lean = 0.55;

      const verts = [
        [sx * -w * 0.5, 0, sz * -w * 0.5, 0, 1],
        [sx * w * 0.5, 0, sz * w * 0.5, 1, 1],
        [fx * lean + sx * -w * 0.65, h, fz * lean + sz * -w * 0.65, 0, 0],
        [fx * lean + sx * w * 0.65, h, fz * lean + sz * w * 0.65, 1, 0],
      ];
      for (const v of verts) {
        positions.push(v[0], v[1], v[2]);
        normals.push(fx * 0.4, 0.85, fz * 0.4);
        uvs.push(v[3], v[4]);
      }
      indices.push(vo, vo + 1, vo + 2, vo + 1, vo + 3, vo + 2);
      vo += 4;
    }

    const shrubGeo = new THREE.BufferGeometry();
    shrubGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    shrubGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    shrubGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    shrubGeo.setIndex(indices);

    const shrubMat = new THREE.MeshStandardMaterial({
      map: textures.pineBranchAlbedo,
      alphaMap: textures.pineBranchAlpha,
      alphaTest: 0.36,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });

    const maxShrubs = 220;
    const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, maxShrubs);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let placed = 0;

    for (let i = 0; i < 900 && placed < maxShrubs; i++) {
      const a = rng.range(0, Math.PI * 2);
      const dist = rng.range(46, 78);
      const x = Math.cos(a) * dist * 1.15;
      const z = -34 + Math.sin(a) * dist * 0.85;
      if (Math.abs(x) < 6 && z > -2 && z < 14) continue;
      const y = getTerrainHeight(x, z);
      if (y < 0.25 || y > 4.2) continue;

      const s = rng.range(0.75, 1.75);
      dummy.position.set(x, y - 0.12, z);
      dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
      dummy.scale.set(s * 1.2, s * 0.85, s * 1.2);
      dummy.updateMatrix();
      shrubs.setMatrixAt(placed, dummy.matrix);

      col.setHSL(rng.range(0.28, 0.37), rng.range(0.24, 0.38), rng.range(0.32, 0.52));
      shrubs.setColorAt(placed, col);
      placed++;
    }

    shrubs.count = placed;
    shrubs.instanceMatrix.needsUpdate = true;
    if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
    this.group.add(shrubs);
  }

  private buildGlidingBirds(rng: SeededRng): void {
    const wingGeo = new THREE.PlaneGeometry(0.85, 0.22);
    wingGeo.translate(0.42, 0, 0);
    const birdMat = new THREE.MeshBasicMaterial({
      color: 0x1a2026,
      side: THREE.DoubleSide,
    });

    for (let i = 0; i < 6; i++) {
      const bird = new THREE.Group();
      const leftWing = new THREE.Mesh(wingGeo, birdMat);
      const rightWing = new THREE.Mesh(wingGeo, birdMat);
      rightWing.scale.x = -1;
      bird.add(leftWing, rightWing);
      this.group.add(bird);

      this.birds.push({
        mesh: bird,
        leftWing,
        rightWing,
        centerX: rng.range(-28, 32),
        centerZ: rng.range(-95, -55),
        altitude: rng.range(16, 29),
        radius: rng.range(14, 28),
        speed: rng.range(0.14, 0.24) * (i % 2 === 0 ? 1 : -1),
        phase: rng.range(0, Math.PI * 2),
      });
    }
  }

  private buildLilyPads(rng: SeededRng): {
    lilyMesh: THREE.InstancedMesh;
    flowerMesh: THREE.InstancedMesh;
  } {
    const shape = new THREE.Shape();
    const radius = 0.44;
    shape.moveTo(0, 0);
    shape.absarc(0, 0, radius, 0.22, Math.PI * 2 - 0.22, false);
    shape.lineTo(0, 0);
    const padGeo = new THREE.ShapeGeometry(shape, 18);
    padGeo.rotateX(-Math.PI / 2);

    const padMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.02,
      side: THREE.DoubleSide,
      envMapIntensity: 0.85,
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

    const padCount = 62;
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
      col.setHSL(rng.range(0.26, 0.34), rng.range(0.42, 0.58), rng.range(0.20, 0.32));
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

  public update(
    elapsed: number,
    windStrength: number,
    waveScale: number,
    sunDir?: THREE.Vector3,
    sunColor?: THREE.Color,
  ): void {
    this.windUniforms.uTime.value = elapsed;
    this.windUniforms.uWindAmp.value = windStrength * 0.55;
    if (sunDir) this.windUniforms.uSunDir.value.copy(sunDir);
    if (sunColor) this.windUniforms.uSunColor.value.copy(sunColor);

    this.updateLilyPads(elapsed, waveScale);

    // Update gliding valley birds
    for (const b of this.birds) {
      const a = b.phase + elapsed * b.speed;
      const x = b.centerX + Math.cos(a) * b.radius;
      const z = b.centerZ + Math.sin(a) * b.radius * 0.65;
      const y = b.altitude + Math.sin(elapsed * 0.6 + b.phase) * 1.8;
      b.mesh.position.set(x, y, z);
      b.mesh.rotation.y = -a + (b.speed > 0 ? 0 : Math.PI);
      const flap = Math.sin(elapsed * 4.2 + b.phase * 3) * 0.38;
      b.leftWing.rotation.z = flap;
      b.rightWing.rotation.z = -flap;
    }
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
