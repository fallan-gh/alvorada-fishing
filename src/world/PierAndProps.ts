import * as THREE from 'three';
import { getTerrainHeight } from './TerrainSystem';
import { sampleWaveHeight } from './WaterSystem';
import { SeededRng } from '../core/SeededRng';
import type { ProceduralTextureSet } from '../vfx/ProceduralTextures';

export interface FishLandmark {
  name: string;
  position: THREE.Vector3;
  radius: number;
  kind: 'lily_cove' | 'rock_shelf' | 'sunken_log' | 'deep_channel' | 'pier_shadow';
}

export class PierAndProps {
  public readonly group = new THREE.Group();
  public readonly lanternLight: THREE.PointLight;
  private readonly lanternCoreMat: THREE.MeshStandardMaterial;
  private readonly cabinWindowMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly rowboatGroup = new THREE.Group();
  public readonly landmarks: FishLandmark[] = [];

  constructor(textures: ProceduralTextureSet) {
    const rng = new SeededRng(909);

    // Shared PBR wet/weathered cedar wood material
    this.woodMat = new THREE.MeshStandardMaterial({
      map: textures.woodAlbedo,
      bumpMap: textures.woodBump,
      bumpScale: 0.06,
      roughnessMap: textures.woodRoughness,
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.65,
    });

    const darkPilingMat = new THREE.MeshStandardMaterial({
      map: textures.woodAlbedo,
      bumpMap: textures.woodBump,
      bumpScale: 0.09,
      color: 0x6b6052,
      roughness: 0.85,
      metalness: 0.02,
      envMapIntensity: 0.5,
    });

    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x2a2f36,
      metalness: 0.88,
      roughness: 0.42,
      envMapIntensity: 1.1,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb78b43,
      metalness: 0.9,
      roughness: 0.32,
      envMapIntensity: 1.2,
    });

    // === 1. DETAILED WOODEN PIER (extending from z = 10 out to z = -0.3) ===
    const pierDeckY = 0.72;
    const pierWidth = 3.2;

    // Support stringers underneath planks
    const stringerGeo = new THREE.BoxGeometry(0.16, 0.22, 10.6);
    for (const sx of [-1.25, 0, 1.25]) {
      const s = new THREE.Mesh(stringerGeo, darkPilingMat);
      s.position.set(sx, pierDeckY - 0.14, 4.9);
      s.castShadow = true;
      s.receiveShadow = true;
      this.group.add(s);
    }

    // Individual weathered planks with natural slight variation
    const plankGeo = new THREE.BoxGeometry(pierWidth, 0.08, 0.29);
    for (let z = 10.0; z >= -0.2; z -= 0.33) {
      const plank = new THREE.Mesh(plankGeo, this.woodMat);
      plank.position.set(
        rng.range(-0.02, 0.02),
        pierDeckY + rng.range(-0.008, 0.008),
        z,
      );
      plank.rotation.z = rng.range(-0.006, 0.006);
      plank.castShadow = true;
      plank.receiveShadow = true;
      this.group.add(plank);
    }

    // Side edge trim rails
    const curbGeo = new THREE.BoxGeometry(0.12, 0.09, 10.6);
    for (const cx of [-1.56, 1.56]) {
      const curb = new THREE.Mesh(curbGeo, darkPilingMat);
      curb.position.set(cx, pierDeckY + 0.06, 4.9);
      curb.castShadow = true;
      curb.receiveShadow = true;
      this.group.add(curb);
    }

    // Thick wooden pilings descending into the lakebed + mooring posts rising above deck
    const postGeo = new THREE.CylinderGeometry(0.13, 0.15, 5.2, 12);
    const capGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.06, 12);
    const ropeRingGeo = new THREE.TorusGeometry(0.155, 0.026, 8, 16);
    const ropeMat = new THREE.MeshStandardMaterial({
      color: 0xa9926b,
      roughness: 0.94,
      metalness: 0.0,
    });

    const pilingZs = [-0.15, 2.8, 5.8, 8.8];
    for (const pz of pilingZs) {
      for (const px of [-1.52, 1.52]) {
        const isFrontCorner = pz < 0.2;
        const postTop = isFrontCorner ? pierDeckY + 0.92 : pierDeckY + 0.72;
        const post = new THREE.Mesh(postGeo, darkPilingMat);
        post.position.set(px, postTop - 2.6, pz);
        post.castShadow = true;
        post.receiveShadow = true;
        this.group.add(post);

        const cap = new THREE.Mesh(capGeo, ironMat);
        cap.position.set(px, postTop + 0.02, pz);
        this.group.add(cap);

        // Wrapped hemp rope around front corner posts
        if (isFrontCorner) {
          for (let r = 0; r < 3; r++) {
            const coil = new THREE.Mesh(ropeRingGeo, ropeMat);
            coil.rotation.x = Math.PI / 2;
            coil.position.set(px, pierDeckY + 0.36 + r * 0.055, pz);
            this.group.add(coil);
          }
        }
      }
    }

    // === 2. BRASS PIER LANTERN (Front-left corner post — warm HDR glow at dawn/sunset/night) ===
    const lanternGroup = new THREE.Group();
    lanternGroup.position.set(-1.52, pierDeckY + 0.96, -0.15);

    const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 12), brassMat);
    lanternBase.position.y = 0.04;
    lanternGroup.add(lanternBase);

    const lanternGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.22, 12),
      new THREE.MeshPhysicalMaterial({
        color: 0xfff0d0,
        roughness: 0.12,
        metalness: 0.0,
        transparent: true,
        opacity: 0.38,
        clearcoat: 1.0,
      }),
    );
    lanternGlass.position.y = 0.19;
    lanternGroup.add(lanternGlass);

    this.lanternCoreMat = new THREE.MeshStandardMaterial({
      color: 0x301808,
      emissive: 0xffa040,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    });
    const lanternFlame = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), this.lanternCoreMat);
    lanternFlame.position.y = 0.17;
    lanternGroup.add(lanternFlame);

    const lanternRoof = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.11, 12), brassMat);
    lanternRoof.position.y = 0.35;
    lanternGroup.add(lanternRoof);

    // 4 protective brass bars around the lantern glass
    const barGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.24, 6);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const bar = new THREE.Mesh(barGeo, brassMat);
      bar.position.set(Math.cos(a) * 0.095, 0.19, Math.sin(a) * 0.095);
      lanternGroup.add(bar);
    }

    this.lanternLight = new THREE.PointLight(0xffa852, 2.0, 12, 1.8);
    this.lanternLight.position.set(0, 0.24, 0);
    lanternGroup.add(this.lanternLight);
    this.group.add(lanternGroup);

    // === 3. TACKLE CRATE & BUCKET ON PIER (Foreground storytelling props) ===
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 0.38), this.woodMat);
    crate.position.set(-1.12, pierDeckY + 0.21, 1.15);
    crate.rotation.y = 0.22;
    crate.castShadow = true;
    crate.receiveShadow = true;
    this.group.add(crate);

    const crateTrim = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 0.40), ironMat);
    crateTrim.position.set(-1.12, pierDeckY + 0.36, 1.15);
    crateTrim.rotation.y = 0.22;
    this.group.add(crateTrim);

    const bucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.14, 0.32, 14),
      new THREE.MeshStandardMaterial({ color: 0x62707a, metalness: 0.72, roughness: 0.38 }),
    );
    bucket.position.set(1.18, pierDeckY + 0.2, 0.68);
    bucket.castShadow = true;
    this.group.add(bucket);

    // === 4. MOORED WOODEN ROWBOAT BOBBING BESIDE PIER ===
    this.buildRowboat(darkPilingMat, ironMat);
    this.rowboatGroup.position.set(-3.4, 0.02, 1.4);
    this.rowboatGroup.rotation.y = 0.28;
    this.group.add(this.rowboatGroup);

    // === 4B. DISTANT LAKESIDE FISHERMAN'S CABIN (Storytelling scale + warm reflection in lake!) ===
    this.cabinWindowMat = new THREE.MeshStandardMaterial({
      color: 0x301c0c,
      emissive: 0xffa446,
      emissiveIntensity: 1.6,
      roughness: 0.25,
    });
    this.buildDistantCabin(darkPilingMat, this.cabinWindowMat);

    // === 5. SHORELINE & SUBMERGED BOULDERS (InstancedMesh) ===
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 2);
    const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rPos.count; i++) {
      const vx = rPos.getX(i);
      const vy = rPos.getY(i);
      const vz = rPos.getZ(i);
      const n = 1 + Math.sin(vx * 3.1 + vy * 2.4) * 0.14 + Math.cos(vz * 3.7) * 0.12;
      rPos.setXYZ(i, vx * n, vy * n * 0.62, vz * n);
    }
    rockGeo.computeVertexNormals();

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x5c6062,
      bumpMap: textures.rockBump,
      bumpScale: 0.18,
      roughness: 0.82,
      metalness: 0.04,
      envMapIntensity: 0.55,
    });

    const rockCount = 95;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = false;
    rocks.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const rockColor = new THREE.Color();
    let placed = 0;

    // Place hero submerged rocks on the right rocky shelf & shoreline boulders around lake
    for (let i = 0; i < 360 && placed < rockCount; i++) {
      const angle = rng.range(0, Math.PI * 2);
      const dist = placed < 26 ? rng.range(12, 46) : rng.range(42, 74);
      const rx = Math.cos(angle) * dist * 1.15;
      const rz = -34 + Math.sin(angle) * dist * 0.85;

      // Avoid intersecting pier
      if (Math.abs(rx) < 4.5 && rz > -4 && rz < 12) continue;

      const hy = getTerrainHeight(rx, rz);
      if (hy > 7.5 || hy < -6.5) continue;

      const sx = rng.range(0.65, 2.8);
      const sy = rng.range(0.55, 1.85);
      const sz = rng.range(0.65, 2.6);
      dummy.position.set(rx, hy + sy * 0.2, rz);
      dummy.rotation.set(rng.range(-0.2, 0.2), rng.range(0, Math.PI * 2), rng.range(-0.2, 0.2));
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(placed, dummy.matrix);

      // Darker mossy tint for submerged/waterline rocks
      const shade = hy < 0.3 ? rng.range(0.45, 0.68) : rng.range(0.68, 0.95);
      rockColor.setRGB(shade * 0.92, shade * 0.95, shade * 0.90);
      rocks.setColorAt(placed, rockColor);
      placed++;
    }
    rocks.count = placed;
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.group.add(rocks);

    // === 6. SUNKEN DRIFTWOOD LOGS (Trophy fish ambush cover!) ===
    const logGeo = new THREE.CylinderGeometry(0.18, 0.32, 6.2, 10);
    const logSpecs = [
      { x: -13.5, z: -14.5, ry: 0.72, rz: 1.46 },
      { x: 16.0, z: -21.0, ry: -0.55, rz: 1.52 },
      { x: -7.5, z: -28.0, ry: 1.1, rz: 1.56 },
    ];
    for (const spec of logSpecs) {
      const log = new THREE.Mesh(logGeo, darkPilingMat);
      const bedY = getTerrainHeight(spec.x, spec.z);
      log.position.set(spec.x, Math.min(-0.25, bedY + 0.35), spec.z);
      log.rotation.set(0, spec.ry, spec.rz);
      this.group.add(log);
    }

    // Register real gameplay fish habitat landmarks
    this.landmarks.push(
      { name: 'Enseada dos Nenúfares', position: new THREE.Vector3(-19, -1.6, -17), radius: 13, kind: 'lily_cove' },
      { name: 'Laje de Pedras', position: new THREE.Vector3(21, -2.5, -22), radius: 14, kind: 'rock_shelf' },
      { name: 'Galhada Submersa', position: new THREE.Vector3(-12, -2.2, -16), radius: 9, kind: 'sunken_log' },
      { name: 'Canal Profundo', position: new THREE.Vector3(0, -7.5, -36), radius: 18, kind: 'deep_channel' },
      { name: 'Sombra do Píer', position: new THREE.Vector3(2.5, -1.8, -5), radius: 8, kind: 'pier_shadow' },
    );
  }

  private buildDistantCabin(woodMat: THREE.Material, windowMat: THREE.Material): void {
    const cx = -34;
    const cz = -68;
    const cy = Math.max(0.45, getTerrainHeight(cx, cz));

    const cabin = new THREE.Group();
    cabin.position.set(cx, cy, cz);
    cabin.rotation.y = 0.52;

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x45494e, roughness: 0.94 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x26201c, roughness: 0.88 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b1e14, roughness: 0.86 });

    // Stone foundation
    const base = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.3, 5.4), stoneMat);
    base.position.y = 0.35;
    cabin.add(base);

    // Timber cabin walls
    const body = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.9, 4.8), woodMat);
    body.position.y = 2.35;
    cabin.add(body);

    // Front & back gable triangles under the pitched roof
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-3.1, 0);
    gableShape.lineTo(3.1, 0);
    gableShape.lineTo(0, 2.05);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 4.8, bevelEnabled: false });
    gableGeo.translate(0, 3.8, -2.4);
    cabin.add(new THREE.Mesh(gableGeo, woodMat));

    // Twin overhanging pitched roof slabs + dark timber ridge beam
    const slopeGeo = new THREE.BoxGeometry(4.35, 0.18, 6.2);
    const roofL = new THREE.Mesh(slopeGeo, roofMat);
    roofL.position.set(-1.72, 4.82, 0.25);
    roofL.rotation.z = 0.58;
    const roofR = new THREE.Mesh(slopeGeo, roofMat);
    roofR.position.set(1.72, 4.82, 0.25);
    roofR.rotation.z = -0.58;
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 6.3), frameMat);
    ridge.position.set(0, 5.95, 0.25);
    cabin.add(roofL, roofR, ridge);

    // Stone chimney rising through right roof slope
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.92, 3.8, 0.92), stoneMat);
    chimney.position.set(2.05, 5.0, -0.9);
    cabin.add(chimney);

    // Warm 4-pane framed cabin windows + central timber door facing the lake
    const winGeo = new THREE.PlaneGeometry(1.1, 1.0);
    const mullionV = new THREE.BoxGeometry(0.08, 1.08, 0.08);
    const mullionH = new THREE.BoxGeometry(1.18, 0.08, 0.08);
    for (const wx of [-1.75, 1.75]) {
      const w = new THREE.Mesh(winGeo, windowMat);
      w.position.set(wx, 2.55, 2.43);
      const mv = new THREE.Mesh(mullionV, frameMat);
      mv.position.set(wx, 2.55, 2.45);
      const mh = new THREE.Mesh(mullionH, frameMat);
      mh.position.set(wx, 2.55, 2.45);
      cabin.add(w, mv, mh);
    }

    // Loft attic window in the front gable
    const loftWin = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.72), windowMat);
    loftWin.position.set(0, 4.52, 2.43);
    cabin.add(loftWin);

    // Covered wooden porch & support posts extending out over the water
    const porch = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.22, 2.8), woodMat);
    porch.position.set(0, 0.92, 3.6);
    cabin.add(porch);
    const postGeo = new THREE.CylinderGeometry(0.11, 0.12, 3.0, 8);
    for (const px of [-2.4, 2.4]) {
      const post = new THREE.Mesh(postGeo, frameMat);
      post.position.set(px, 2.4, 4.65);
      cabin.add(post);
    }

    this.group.add(cabin);
  }

  private buildRowboat(woodMat: THREE.Material, ironMat: THREE.Material): void {
    // Sculpted hull via stretched half-ellipsoid + gunwales & bench seats
    const hullGeo = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52);
    hullGeo.scale(0.88, 0.56, 2.25);
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x4c3728,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.position.y = 0.28;
    hull.castShadow = true;
    hull.receiveShadow = true;
    this.rowboatGroup.add(hull);

    // Inner bench seats
    const seatGeo = new THREE.BoxGeometry(1.38, 0.06, 0.32);
    for (const sz of [-0.75, 0.05, 0.85]) {
      const seat = new THREE.Mesh(seatGeo, woodMat);
      seat.position.set(0, 0.25, sz);
      seat.scale.x = sz === 0.05 ? 1.05 : 0.78;
      this.rowboatGroup.add(seat);
    }

    // Two wooden oars resting along the side
    const oarShaft = new THREE.CylinderGeometry(0.025, 0.025, 2.3, 8);
    const oar = new THREE.Mesh(oarShaft, woodMat);
    oar.rotation.x = Math.PI / 2;
    oar.rotation.z = 0.1;
    oar.position.set(0.35, 0.34, 0.1);
    this.rowboatGroup.add(oar);

    // Bow mooring ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.015, 6, 12), ironMat);
    ring.position.set(0, 0.36, -2.18);
    this.rowboatGroup.add(ring);
  }

  public update(elapsed: number, waveScale: number, lanternGlow: number, wetness: number): void {
    // Wet wood sheen responds to rain/storm
    this.woodMat.roughness = 0.78 - wetness * 0.44;
    this.woodMat.envMapIntensity = 0.65 + wetness * 0.75;

    // Gentle warm lantern flicker + distant cabin window glow
    const flicker = 0.92 + Math.sin(elapsed * 7.3) * 0.05 + Math.sin(elapsed * 13.7) * 0.03;
    const glow = lanternGlow * flicker;
    this.lanternCoreMat.emissiveIntensity = glow * 2.1;
    this.lanternLight.intensity = glow * 2.4;
    this.cabinWindowMat.emissiveIntensity = glow * 1.9;

    // Rowboat rides actual water waves
    const bx = this.rowboatGroup.position.x;
    const bz = this.rowboatGroup.position.z;
    const hCenter = sampleWaveHeight(bx, bz, elapsed, waveScale);
    const hFront = sampleWaveHeight(bx, bz - 1.5, elapsed, waveScale);
    const hSide = sampleWaveHeight(bx + 0.8, bz, elapsed, waveScale);
    this.rowboatGroup.position.y = hCenter - 0.04;
    this.rowboatGroup.rotation.x = (hCenter - hFront) * 0.35;
    this.rowboatGroup.rotation.z = (hSide - hCenter) * 0.45;
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
