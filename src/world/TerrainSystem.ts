import * as THREE from 'three';
import { fbm2D, ridged2D, smoothstep, clamp } from '../core/SeededRng';
import type { ProceduralTextureSet } from '../vfx/ProceduralTextures';

/**
 * Shared analytical heightfield for the entire lake basin and mountain amphitheater.
 * Water level is y = 0.0.
 * Pier sits along x = 0, z = +10 down to z = 0 (player looks toward -Z).
 */
export function getTerrainHeight(x: number, z: number): number {
  // Distance from lake center (0, -34), stretched slightly wider in X
  const lx = x / 58;
  const lz = (z + 34) / 44;
  const r2 = lx * lx + lz * lz;
  const r = Math.sqrt(r2);

  // Domain warp for eroded organic shorelines & mountain ridges
  const wx = x + fbm2D(x * 0.015, z * 0.015, 3) * 14;
  const wz = z + fbm2D(x * 0.015 + 31.7, z * 0.015 - 19.3, 3) * 14;

  // Cove indentation on the left (shallow lily-pad bay) & rocky point on the right
  const coveFactor = Math.exp(-((x + 22) * (x + 22) + (z + 18) * (z + 18)) / 240);
  const rockyPoint = Math.exp(-((x - 28) * (x - 28) + (z + 24) * (z + 24)) / 180);

  // Lake bowl shape: negative inside basin, rising smoothly at shore
  const bowl = -10.8 * Math.exp(-r2 * 1.45) + smoothstep(0.68, 1.38, r) * 7.8;

  // Keep shoreline gently sloping right behind the pier (x ~ 0, z > 2)
  const pierShore = smoothstep(0.5, 11.5, z) * Math.exp(-(x * x) / 340) * 3.4;

  // Gentle depth under the pier tip (z ~ 0) so water is ~1.8m deep there
  const pierBasinCarve = -2.1 * Math.exp(-((x * x) / 140 + ((z + 3) * (z + 3)) / 90));

  // Broad hills + eroded alpine mountain amphitheater in the distance (framed so open sky & clouds crown the peaks)
  const mountainRing = smoothstep(1.08, 2.85, r);
  const farScale = 1 + smoothstep(1.6, 3.3, r) * 0.72;
  const valleySaddle = 1.0 - 0.58 * Math.exp(-((x - 10) * (x - 10)) / 4800);
  const hills =
    (fbm2D(wx * 0.011, wz * 0.011, 4) * 10 + ridged2D(wx * 0.019, wz * 0.019, 3) * 16) *
    mountainRing *
    farScale *
    (z < -45 ? valleySaddle : 1.0);

  // Fine lakebed undulations (sandbars & submerged drop-offs)
  const bedDetail = fbm2D(x * 0.06, z * 0.06, 3) * 0.85;

  let h = bowl + pierShore + pierBasinCarve + hills + bedDetail;
  h += coveFactor * 3.6; // Make left bay shallower (~1.2–2.2m) for lily pads
  h += rockyPoint * 2.4; // Submerged rocky shelf on the right

  // Twin-peak alpine ridge with an open golden-hour valley pass revealing sky, clouds & sun
  if (z < -72) {
    const backWall = smoothstep(-72, -195, z);
    const leftPeak = Math.exp(-((x + 86) * (x + 86)) / 3200) * 24;
    const rightPeak = Math.exp(-((x - 94) * (x - 94)) / 3600) * 22;
    h += backWall * (6 * valleySaddle + leftPeak + rightPeak + ridged2D(wx * 0.017, wz * 0.017, 4) * 16 * valleySaddle);
  }

  return h;
}

export function getWaterDepth(x: number, z: number): number {
  return Math.max(0, -getTerrainHeight(x, z));
}

export class TerrainSystem {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.MeshStandardMaterial;
  private causticUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.3, -0.8).normalize() },
    uCausticIntensity: { value: 1.0 },
    uWetness: { value: 0.0 },
  };

  constructor(textures: ProceduralTextureSet) {
    // High-density near-lake & polar-graded rectangular grid centered on the basin
    const geo = this.buildTerrainGeometry();

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.terrainDetailAlbedo,
      normalMap: textures.terrainDetailNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.94,
      metalness: 0.01,
      envMapIntensity: 0.34,
    });

    // Inject underwater animated caustics + wet shoreline glossiness via onBeforeCompile
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.causticUniforms);
      shader.vertexShader =
        `varying vec3 vWorldPos;\n` +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 wpCustom = vec4(transformed, 1.0);
           #ifdef USE_INSTANCING
             wpCustom = instanceMatrix * wpCustom;
           #endif
           wpCustom = modelMatrix * wpCustom;
           vWorldPos = wpCustom.xyz;`
        );

      shader.fragmentShader =
        `uniform float uTime;
         uniform vec3 uSunDir;
         uniform float uCausticIntensity;
         uniform float uWetness;
         varying vec3 vWorldPos;

         float causticPattern(vec2 p, float t) {
           vec2 p1 = p * 0.42 + vec2(t * 0.14, t * 0.09);
           vec2 p2 = p * 0.68 - vec2(t * 0.11, -t * 0.15);
           float a = sin(p1.x * 2.7 + sin(p1.y * 2.1 + t * 0.8));
           float b = sin(p2.y * 3.1 + sin(p2.x * 2.5 - t * 0.7));
           float c = 1.0 - abs(a + b) * 0.5;
           return pow(max(0.0001, c), 4.0);
         }\n` +
        shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             float wetBand = 1.0 - smoothstep(-0.1, 0.95, vWorldPos.y);
             float totalWet = max(wetBand, uWetness * 0.42);
             roughnessFactor = mix(roughnessFactor, 0.52, totalWet);`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             // Photographic micro-grain rock/soil surface variation so hillsides never look smooth
             float g1 = sin(vWorldPos.x * 1.9 + sin(vWorldPos.z * 2.1)) * cos(vWorldPos.z * 1.7 - sin(vWorldPos.x * 1.5));
             float g2 = sin(vWorldPos.x * 6.3 - vWorldPos.z * 5.7) * 0.5;
             float microGrain = (g1 * 0.65 + g2 * 0.35) * 0.095;
             diffuseColor.rgb *= (1.0 + microGrain);

             // Darken wet stone/soil near the water line
             float dampMask = 1.0 - smoothstep(-0.05, 0.75, vWorldPos.y);
             diffuseColor.rgb *= mix(1.0, 0.56, max(dampMask, uWetness * 0.38));

             // Animated sunlight caustics on the shallow lakebed
             if (vWorldPos.y < 0.05) {
               float depth = max(0.0, -vWorldPos.y);
               float fade = exp(-depth * 0.28) * smoothstep(0.05, -0.25, vWorldPos.y);
               float caust = causticPattern(vWorldPos.xz + uSunDir.xz * depth * 0.35, uTime);
               diffuseColor.rgb += vec3(0.42, 0.68, 0.62) * caust * fade * uCausticIntensity * 0.65;
             }`
          );
    };
    this.material.customProgramCacheKey = () => 'alvorada-terrain-caustics';

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
  }

  private buildTerrainGeometry(): THREE.BufferGeometry {
    // Non-uniform resolution grid: dense around the playable lake ([-80..80], [-95..30]), stretching to 260m mountains
    const segX = 160;
    const segZ = 160;
    const vertCount = (segX + 1) * (segZ + 1);
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 3);

    const mapCoord = (t: number, minVal: number, maxVal: number, center: number): number => {
      // Nonlinear warp concentrating resolution near lake center
      const s = t * 2 - 1; // -1..1
      const warped = Math.sign(s) * Math.pow(Math.abs(s), 1.38);
      const halfSpan = (maxVal - minVal) * 0.5;
      return center + warped * halfSpan;
    };

    let ptr = 0;
    let uvPtr = 0;
    for (let iz = 0; iz <= segZ; iz++) {
      const vz = iz / segZ;
      const z = mapCoord(vz, -240, 110, -45);
      for (let ix = 0; ix <= segX; ix++) {
        const vx = ix / segX;
        const x = mapCoord(vx, -230, 230, 0);
        const y = getTerrainHeight(x, z);
        positions[ptr++] = x;
        positions[ptr++] = y;
        positions[ptr++] = z;
        uvs[uvPtr++] = x * 0.08;
        uvs[uvPtr++] = z * 0.08;
      }
    }

    const indices: number[] = [];
    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iz * (segX + 1) + ix;
        const b = a + 1;
        const c = (iz + 1) * (segX + 1) + ix;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    // Colour terrain by slope, elevation, and moisture (following threejs-landscape)
    const normals = geo.attributes.normal as THREE.BufferAttribute;
    const cSand = new THREE.Color(0x8e7c5f);
    const cDeepSilt = new THREE.Color(0x162621);
    const cPebble = new THREE.Color(0x4f4b44);
    const cMossGrass = new THREE.Color(0x23381d);
    const cMeadow = new THREE.Color(0x364d27);
    const cRock = new THREE.Color(0x3c4148);
    const cAlpinePeak = new THREE.Color(0x8b95a2);
    const cSnowCap = new THREE.Color(0xdce5ee);
    const tmp = new THREE.Color();

    for (let i = 0; i < vertCount; i++) {
      const x = positions[i * 3];
      const y = positions[i * 3 + 1];
      const z = positions[i * 3 + 2];
      const ny = normals.getY(i);
      const slope = clamp(1 - ny, 0, 1);
      const macroNoise = fbm2D(x * 0.035, z * 0.035, 2) * 0.5 + 0.5;

      if (y < 0.25) {
        const depthT = smoothstep(0.25, -8.0, y);
        tmp.copy(cSand).lerp(cPebble, macroNoise * 0.55).lerp(cDeepSilt, depthT * 0.88);
      } else {
        const shoreT = smoothstep(0.15, 2.2, y);
        const grassCol = tmp.copy(cMossGrass).lerp(cMeadow, macroNoise);
        const bankBlend = new THREE.Color().copy(cPebble).lerp(grassCol, shoreT);
        const rockWeight = smoothstep(0.16, 0.46, slope) * 0.94;
        tmp.copy(bankBlend).lerp(cRock, rockWeight);

        const highRock = smoothstep(14, 34, y);
        tmp.lerp(cAlpinePeak, highRock * 0.62);

        // Subtle high-altitude snow dusting on sunlit mountain ridges
        const snowMask = smoothstep(32, 48, y) * smoothstep(0.45, 0.14, slope);
        tmp.lerp(cSnowCap, snowMask * 0.72);
      }

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  public update(elapsed: number, sunDir: THREE.Vector3, sunIntensity: number, wetness: number): void {
    this.causticUniforms.uTime.value = elapsed;
    this.causticUniforms.uSunDir.value.copy(sunDir);
    this.causticUniforms.uCausticIntensity.value = clamp(sunIntensity * 0.9, 0.08, 1.4);
    this.causticUniforms.uWetness.value = wetness;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
