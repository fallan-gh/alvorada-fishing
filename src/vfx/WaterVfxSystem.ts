import * as THREE from 'three';
import type { ProceduralTextureSet } from './ProceduralTextures';
import { SeededRng } from '../core/SeededRng';

interface Droplet {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  scale: number;
}

interface SplashCrown {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  life: number;
  maxScale: number;
}

export class WaterVfxSystem {
  public readonly group = new THREE.Group();

  // Pooled ballistic water droplets (1 InstancedMesh, zero per-frame allocations)
  private readonly maxDroplets = 260;
  private readonly droplets: Droplet[] = [];
  private readonly dropletMesh: THREE.InstancedMesh;

  // Pooled 3D water splash crowns (sculpted flared rings rising & dissolving)
  private readonly crowns: SplashCrown[] = [];

  // Underwater suspended motes & rising bubbles
  private readonly uwPoints: THREE.Points;
  private readonly uwPosAttr: THREE.BufferAttribute;
  private readonly uwCount = 260;

  // Evening / Night fireflies drifting over reeds & water margin (HDR emissive!)
  private readonly fireflyPoints: THREE.Points;
  private readonly fireflyBase: Float32Array;
  private readonly fireflyPosAttr: THREE.BufferAttribute;
  private readonly fireflyMat: THREE.PointsMaterial;
  private readonly fireflyCount = 85;

  private readonly dummy = new THREE.Object3D();
  private readonly rng = new SeededRng(5512);

  constructor(textures: ProceduralTextureSet) {
    // === 1. BALLISTIC DROPLETS (InstancedMesh) ===
    const dropGeo = new THREE.SphereGeometry(0.06, 6, 6);
    const dropMat = new THREE.MeshPhysicalMaterial({
      color: 0xeaf6fc,
      roughness: 0.08,
      metalness: 0.0,
      transparent: true,
      opacity: 0.85,
      clearcoat: 1.0,
    });
    this.dropletMesh = new THREE.InstancedMesh(dropGeo, dropMat, this.maxDroplets);
    this.dropletMesh.frustumCulled = false;

    for (let i = 0; i < this.maxDroplets; i++) {
      this.droplets.push({
        active: false,
        pos: new THREE.Vector3(0, -50, 0),
        vel: new THREE.Vector3(),
        age: 0,
        life: 1,
        scale: 0,
      });
      this.dummy.position.set(0, -50, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.dropletMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.dropletMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.dropletMesh);

    // === 2. 3D SPLASH CROWNS (Flared translucent water cones) ===
    const crownGeo = new THREE.CylinderGeometry(0.65, 0.25, 0.72, 16, 1, true);
    crownGeo.translate(0, 0.36, 0);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: textures.splashSprite,
        color: 0xe6f5fb,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(crownGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.crowns.push({ mesh, active: false, age: 0, life: 0.65, maxScale: 1 });
    }

    // === 3. UNDERWATER PLANKTON & RISING BUBBLES ===
    const uwPos = new Float32Array(this.uwCount * 3);
    for (let i = 0; i < this.uwCount; i++) {
      uwPos[i * 3] = this.rng.range(-26, 26);
      uwPos[i * 3 + 1] = this.rng.range(-7.5, -0.2);
      uwPos[i * 3 + 2] = this.rng.range(-48, -2);
    }
    const uwGeo = new THREE.BufferGeometry();
    this.uwPosAttr = new THREE.BufferAttribute(uwPos, 3);
    this.uwPosAttr.setUsage(THREE.DynamicDrawUsage);
    uwGeo.setAttribute('position', this.uwPosAttr);

    const uwMat = new THREE.PointsMaterial({
      map: textures.dropletSprite,
      color: 0xb6e8e4,
      size: 0.14,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.uwPoints = new THREE.Points(uwGeo, uwMat);
    this.uwPoints.visible = false;
    this.group.add(this.uwPoints);

    // === 4. DUSK / NIGHT FIREFLIES (HDR color > 1 feeds selective bloom!) ===
    const ffPos = new Float32Array(this.fireflyCount * 3);
    this.fireflyBase = new Float32Array(this.fireflyCount * 3);
    for (let i = 0; i < this.fireflyCount; i++) {
      const x = this.rng.range(-38, 38);
      const y = this.rng.range(0.5, 4.2);
      const z = this.rng.range(-44, 6);
      ffPos[i * 3] = x;
      ffPos[i * 3 + 1] = y;
      ffPos[i * 3 + 2] = z;
      this.fireflyBase[i * 3] = x;
      this.fireflyBase[i * 3 + 1] = y;
      this.fireflyBase[i * 3 + 2] = z;
    }
    const ffGeo = new THREE.BufferGeometry();
    this.fireflyPosAttr = new THREE.BufferAttribute(ffPos, 3);
    this.fireflyPosAttr.setUsage(THREE.DynamicDrawUsage);
    ffGeo.setAttribute('position', this.fireflyPosAttr);

    this.fireflyMat = new THREE.PointsMaterial({
      map: textures.glowSprite,
      color: new THREE.Color(2.4, 2.0, 0.75), // HDR emissive golden firefly glow!
      size: 0.34,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fireflyPoints = new THREE.Points(ffGeo, this.fireflyMat);
    this.group.add(this.fireflyPoints);
  }

  public spawnSplash(
    position: THREE.Vector3,
    strength: number,
    size: 'lure' | 'fish' | 'bigFish',
  ): void {
    const count = size === 'bigFish' ? 46 : size === 'fish' ? 28 : 16;
    const speedBase = size === 'bigFish' ? 5.8 : size === 'fish' ? 4.2 : 2.6;
    const scaleBase = size === 'bigFish' ? 1.55 : size === 'fish' ? 1.05 : 0.62;

    let spawned = 0;
    for (let i = 0; i < this.maxDroplets && spawned < count; i++) {
      const d = this.droplets[i];
      if (d.active) continue;
      d.active = true;
      d.age = 0;
      d.life = this.rng.range(0.45, 0.95);
      d.scale = scaleBase * this.rng.range(0.55, 1.35);
      d.pos.set(
        position.x + this.rng.range(-0.18, 0.18),
        Math.max(0.02, position.y),
        position.z + this.rng.range(-0.18, 0.18),
      );
      const a = this.rng.range(0, Math.PI * 2);
      const spd = speedBase * strength * this.rng.range(0.45, 1.15);
      d.vel.set(
        Math.cos(a) * spd * 0.45,
        spd * this.rng.range(0.75, 1.25),
        Math.sin(a) * spd * 0.45,
      );
      spawned++;
    }

    // Activate a 3D flared splash crown
    const crown = this.crowns.find((c) => !c.active) ?? this.crowns[0];
    crown.active = true;
    crown.age = 0;
    crown.life = size === 'bigFish' ? 0.65 : 0.46;
    crown.maxScale = (size === 'bigFish' ? 2.4 : size === 'fish' ? 1.45 : 0.72) * Math.max(0.7, strength);
    crown.mesh.visible = true;
    crown.mesh.position.set(position.x, 0.0, position.z);
    crown.mesh.rotation.y = this.rng.range(0, Math.PI * 2);
  }

  public update(dt: number, elapsed: number, isUnderwater: boolean, nightGlow01: number): void {
    // Update droplets
    let dirty = false;
    for (let i = 0; i < this.maxDroplets; i++) {
      const d = this.droplets[i];
      if (!d.active) continue;
      dirty = true;
      d.age += dt;
      if (d.age >= d.life || d.pos.y < -0.25) {
        d.active = false;
        this.dummy.position.set(0, -50, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.dropletMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      d.vel.y -= 13.5 * dt;
      d.pos.addScaledVector(d.vel, dt);
      const t = d.age / d.life;
      const sc = d.scale * (1 - t * 0.75);
      this.dummy.position.copy(d.pos);
      this.dummy.scale.set(sc, sc * 1.4, sc);
      this.dummy.updateMatrix();
      this.dropletMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (dirty) this.dropletMesh.instanceMatrix.needsUpdate = true;

    // Update 3D splash crowns
    for (const c of this.crowns) {
      if (!c.active) continue;
      c.age += dt;
      if (c.age >= c.life) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      const t = c.age / c.life;
      const radial = c.maxScale * (0.25 + Math.pow(t, 0.55) * 0.95);
      const height = c.maxScale * Math.sin(t * Math.PI) * 0.95;
      c.mesh.scale.set(radial, Math.max(0.05, height), radial);
      (c.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.72;
    }

    // Update underwater suspended particles when underwater camera is active
    this.uwPoints.visible = isUnderwater;
    if (isUnderwater) {
      const arr = this.uwPosAttr.array as Float32Array;
      for (let i = 0; i < this.uwCount; i++) {
        arr[i * 3 + 1] += dt * (0.18 + (i % 5) * 0.04);
        arr[i * 3] += Math.sin(elapsed * 0.9 + i) * dt * 0.08;
        if (arr[i * 3 + 1] > -0.15) arr[i * 3 + 1] = -7.2;
      }
      this.uwPosAttr.needsUpdate = true;
    }

    // Update evening/night fireflies
    const ffOpacity = !isUnderwater ? Math.max(0, (nightGlow01 - 0.55) * 0.55) : 0;
    this.fireflyPoints.visible = ffOpacity > 0.02;
    if (this.fireflyPoints.visible) {
      this.fireflyMat.opacity = Math.min(0.95, ffOpacity) * (0.72 + Math.sin(elapsed * 2.8) * 0.28);
      const arr = this.fireflyPosAttr.array as Float32Array;
      for (let i = 0; i < this.fireflyCount; i++) {
        const bx = this.fireflyBase[i * 3];
        const by = this.fireflyBase[i * 3 + 1];
        const bz = this.fireflyBase[i * 3 + 2];
        arr[i * 3] = bx + Math.sin(elapsed * 0.7 + i * 1.9) * 1.4;
        arr[i * 3 + 1] = by + Math.sin(elapsed * 1.3 + i * 2.7) * 0.45;
        arr[i * 3 + 2] = bz + Math.cos(elapsed * 0.65 + i * 1.3) * 1.4;
      }
      this.fireflyPosAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.dropletMesh.geometry.dispose();
    (this.dropletMesh.material as THREE.Material).dispose();
    for (const c of this.crowns) {
      c.mesh.geometry.dispose();
      (c.mesh.material as THREE.Material).dispose();
    }
    this.uwPoints.geometry.dispose();
    (this.uwPoints.material as THREE.Material).dispose();
    this.fireflyPoints.geometry.dispose();
    this.fireflyMat.dispose();
  }
}
