import * as THREE from 'three';
import { getWaterDepth } from './TerrainSystem';

const MAX_RIPPLES = 16;

interface RippleSlot {
  x: number;
  z: number;
  startTime: number;
  strength: number;
}

/**
 * Analytical CPU wave height matching the primary Gerstner waves in WaterSystem GLSL
 * so bobbers, rowboat, lily pads, and splashes ride real waves.
 */
export function sampleWaveHeight(x: number, z: number, time: number, waveScale = 1.0): number {
  const w1 = Math.sin(x * 0.24 + z * 0.16 + time * 1.45) * 0.055;
  const w2 = Math.sin(x * -0.18 + z * 0.34 + time * 1.85) * 0.038;
  const w3 = Math.sin(x * 0.45 + z * -0.41 + time * 2.35) * 0.022;
  return (w1 + w2 + w3) * waveScale;
}

export class WaterSystem {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;
  private ripples: RippleSlot[] = [];
  private rippleCursor = 0;
  private rippleVecArray: THREE.Vector4[] = [];

  constructor() {
    for (let i = 0; i < MAX_RIPPLES; i++) {
      this.ripples.push({ x: 0, z: 0, startTime: -100, strength: 0 });
      this.rippleVecArray.push(new THREE.Vector4(0, 0, -100, 0));
    }

    // High-density water mesh covering the entire lake basin
    const geo = new THREE.PlaneGeometry(190, 155, 190, 155);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -34);

    // Precompute analytical lake depth per vertex for Beer-Lambert absorption & shoreline foam
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const depths = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      depths[i] = getWaterDepth(x, z);
    }
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uWaveScale: { value: 1.0 },
        uSunDir: { value: new THREE.Vector3(0.45, 0.24, -0.85).normalize() },
        uSunColor: { value: new THREE.Color(0xffdfa8) },
        uSunIntensity: { value: 1.8 },
        uSkyHorizon: { value: new THREE.Color(0xf0b984) },
        uSkyZenith: { value: new THREE.Color(0x3a648a) },
        uShallowColor: { value: new THREE.Color(0x1f766f) },
        uDeepColor: { value: new THREE.Color(0x07232c) },
        uFogColor: { value: new THREE.Color(0xcfb19a) },
        uFogDensity: { value: 0.0052 },
        uRainIntensity: { value: 0.0 },
        uRipples: { value: this.rippleVecArray },
      },
      vertexShader: /* glsl */ `
        attribute float aDepth;
        uniform float uTime;
        uniform float uWaveScale;
        uniform vec4 uRipples[${MAX_RIPPLES}];

        varying vec3 vWorldPos;
        varying float vDepth;
        varying float vWaveCrest;

        void main() {
          vec3 p = position;
          float shoreDamp = smoothstep(0.0, 1.8, aDepth);
          float ws = uWaveScale * (0.25 + 0.75 * shoreDamp);

          // Multi-directional Gerstner-inspired waves
          float p1 = p.x * 0.24 + p.z * 0.16 + uTime * 1.45;
          float p2 = p.x * -0.18 + p.z * 0.34 + uTime * 1.85;
          float p3 = p.x * 0.45 + p.z * -0.41 + uTime * 2.35;
          float p4 = p.x * -0.62 + p.z * -0.58 + uTime * 2.95;

          float h = (sin(p1) * 0.055 + sin(p2) * 0.038 + sin(p3) * 0.022 + sin(p4) * 0.011) * ws;

          // Subtle lateral Gerstner chop
          p.x += (cos(p1) * 0.03 + cos(p2) * -0.02) * ws;
          p.z += (cos(p1) * 0.02 + cos(p2) * 0.025) * ws;

          // Interactive concentric ripples from cast impacts, bobber & jumping fish
          float rippleH = 0.0;
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            float age = uTime - rp.z;
            if (age > 0.0 && age < 4.5 && rp.w > 0.001) {
              float d = length(p.xz - rp.xy);
              float waveFront = age * 3.1;
              float env = exp(-abs(d - waveFront) * 1.35) * exp(-age * 0.78);
              rippleH += sin((d - waveFront) * 6.2) * env * rp.w * 0.085;
            }
          }

          p.y += h + rippleH;

          vec4 worldPos = modelMatrix * vec4(p, 1.0);
          vWorldPos = worldPos.xyz;
          vDepth = aDepth;
          vWaveCrest = clamp((h / max(0.04, ws)) * 0.5 + 0.5, 0.0, 1.0);

          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uWaveScale;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSkyZenith;
        uniform vec3 uShallowColor;
        uniform vec3 uDeepColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uRainIntensity;
        uniform vec4 uRipples[${MAX_RIPPLES}];

        varying vec3 vWorldPos;
        varying float vDepth;
        varying float vWaveCrest;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * vnoise(p);
            p = rot * p * 2.05;
            a *= 0.5;
          }
          return v;
        }

        // Compute fine procedural micro-wave normal + interactive ripples + rain rings
        vec3 computeWaterNormal(vec2 xz) {
          float e = 0.14;
          float t = uTime;
          float ws = 0.55 + 0.55 * uWaveScale;

          float h0 =
            fbm(xz * 0.55 + vec2(t * 0.24, t * 0.17)) * 0.14 * ws +
            fbm(xz * 1.65 - vec2(t * 0.42, -t * 0.31)) * 0.055 * ws;
          float hx =
            fbm((xz + vec2(e, 0.0)) * 0.55 + vec2(t * 0.24, t * 0.17)) * 0.14 * ws +
            fbm((xz + vec2(e, 0.0)) * 1.65 - vec2(t * 0.42, -t * 0.31)) * 0.055 * ws;
          float hz =
            fbm((xz + vec2(0.0, e)) * 0.55 + vec2(t * 0.24, t * 0.17)) * 0.14 * ws +
            fbm((xz + vec2(0.0, e)) * 1.65 - vec2(t * 0.42, -t * 0.31)) * 0.055 * ws;

          vec2 grad = vec2(hx - h0, hz - h0) / e;

          // Macro Gerstner analytical derivatives
          float p1 = xz.x * 0.24 + xz.y * 0.16 + t * 1.45;
          float p2 = xz.x * -0.18 + xz.y * 0.34 + t * 1.85;
          float p3 = xz.x * 0.45 + xz.y * -0.41 + t * 2.35;
          grad.x += (cos(p1) * 0.055 * 0.24 + cos(p2) * -0.038 * 0.18 + cos(p3) * 0.022 * 0.45) * uWaveScale;
          grad.y += (cos(p1) * 0.055 * 0.16 + cos(p2) * 0.038 * 0.34 + cos(p3) * -0.022 * 0.41) * uWaveScale;

          // Add interactive ripples into normal slope for crisp light catching
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            float age = t - rp.z;
            if (age > 0.0 && age < 4.5 && rp.w > 0.001) {
              vec2 diff = xz - rp.xy;
              float d = length(diff);
              if (d > 0.01 && d < 16.0) {
                float wf = age * 3.1;
                float env = exp(-abs(d - wf) * 1.35) * exp(-age * 0.78);
                float slope = cos((d - wf) * 6.2) * 6.2 * env * rp.w * 0.055;
                grad += (diff / d) * slope;
              }
            }
          }

          // Procedural raindrop impact rings across the lake when raining
          if (uRainIntensity > 0.02) {
            vec2 cell = floor(xz * 1.15);
            vec2 local = fract(xz * 1.15) - 0.5;
            float rnd = hash21(cell);
            float phase = fract(t * (1.2 + rnd * 0.8) + rnd * 7.13);
            float d = length(local);
            float ring = sin((d - phase * 0.46) * 44.0) * exp(-abs(d - phase * 0.46) * 18.0) * (1.0 - phase);
            grad += normalize(local + vec2(1e-4)) * ring * uRainIntensity * 0.16;
          }

          return normalize(vec3(-grad.x, 1.0, -grad.y));
        }

        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos + vec3(1e-5));
          vec3 N = computeWaterNormal(vWorldPos.xz);
          vec3 L = normalize(uSunDir + vec3(1e-5));

          bool underwater = !gl_FrontFacing;
          if (underwater) {
            N = -N;
          }

          float NdotV = max(0.001, dot(N, V));

          // Schlick Fresnel (water IOR = 1.333 => F0 = 0.02)
          float fresnel = 0.02 + 0.98 * pow(max(0.0001, 1.0 - NdotV), 5.0);

          if (underwater) {
            // Snell's window looking up from beneath the surface
            vec3 skyRefract = mix(uSkyHorizon, uSkyZenith, 0.55) * 1.15;
            vec3 internalRefl = uDeepColor * 1.3;
            float snell = smoothstep(0.32, 0.78, NdotV);
            vec3 col = mix(internalRefl, skyRefract, snell);
            float sunBurst = pow(max(0.0001, dot(normalize(-V + N * 0.25), L)), 24.0);
            col += uSunColor * sunBurst * uSunIntensity * 0.7;
            gl_FragColor = vec4(col, mix(0.88, 0.42, snell));
            return;
          }

          // Sky reflection vector with subtle distant-mountain darkening near horizon
          vec3 R = reflect(-V, N);
          float reflElev = clamp(R.y, 0.0, 1.0);
          vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(max(0.0001, reflElev), 0.58));

          // Dark pine-mountain reflection band near low reflection angles
          float mtnBand = smoothstep(0.24, 0.03, reflElev) * (0.55 + 0.45 * fbm(vec2(R.x * 5.0, 1.2)));
          skyRefl = mix(skyRefl, uDeepColor * 0.85 + uSkyHorizon * 0.22, mtnBand * 0.42);

          // Beer-Lambert depth absorption color
          float depthT = 1.0 - exp(-vDepth * 0.28);
          vec3 waterBody = mix(uShallowColor, uDeepColor, depthT);

          // Subsurface scattering glow in wave crests backlit by low sun
          float sssDot = pow(max(0.0001, dot(V, -L + N * 0.45)), 3.0);
          float sssMask = (0.3 + 0.7 * vWaveCrest) * clamp(uSunIntensity * 0.55, 0.0, 1.0);
          waterBody += vec3(0.10, 0.42, 0.34) * sssDot * sssMask * 0.65;

          // Subtle shimmering caustics visible in clear shallows
          float shallowCaust = exp(-vDepth * 0.55) * clamp(uSunIntensity * 0.6, 0.0, 1.0);
          float caustN = fbm(vWorldPos.xz * 1.3 + vec2(uTime * 0.25, -uTime * 0.18));
          waterBody += vec3(0.22, 0.44, 0.38) * pow(max(0.0001, caustN), 3.0) * shallowCaust;

          // Combine refraction body & Fresnel reflection
          vec3 color = mix(waterBody, skyRefl, clamp(fresnel * 1.08, 0.04, 0.96));

          // Crisp dual-lobe specular sun/moon glitter (hot core > 1.1 feeds selective HDR bloom!)
          vec3 H = normalize(L + V + vec3(1e-5));
          float NdotH = max(0.0001, dot(N, H));
          float specTight = pow(NdotH, 520.0) * 3.8 * uSunIntensity;
          float specBroad = pow(NdotH, 42.0) * 0.22 * uSunIntensity;
          color += uSunColor * (specTight + specBroad);

          // Shoreline & ripple crest foam
          float foamNoise = fbm(vWorldPos.xz * 2.4 + vec2(uTime * 0.15, uTime * 0.1));
          float shoreFoam = smoothstep(0.68, 0.04, vDepth) * smoothstep(0.36, 0.66, foamNoise);
          // Pier piling contact foam around x = -1.7..1.7, z = 0..8
          float pierDist = length(max(abs(vWorldPos.xz - vec2(0.0, 3.8)) - vec2(1.9, 4.2), 0.0));
          float pierFoam = smoothstep(0.55, 0.0, pierDist) * smoothstep(0.45, 0.72, foamNoise) * 0.55;
          float totalFoam = clamp(shoreFoam * 0.78 + pierFoam, 0.0, 0.92);
          vec3 foamCol = mix(vec3(0.75, 0.84, 0.88), vec3(0.98, 0.97, 0.95), clamp(uSunIntensity * 0.6, 0.15, 1.0));
          color = mix(color, foamCol, totalFoam);

          // Distance exponential fog matching Three.js FogExp2
          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(- (uFogDensity * dist) * (uFogDensity * dist));
          color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

          // Alpha: transparent in shallows so submerged stones & fish are visible, opaque at grazing angles & depth
          float alpha = clamp(mix(0.32, 0.95, max(depthT * 0.85, fresnel)) + totalFoam * 0.4, 0.22, 0.98);
          // Feather right at shoreline edge to prevent harsh seam
          alpha *= smoothstep(0.0, 0.16, vDepth);

          gl_FragColor = vec4(color, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 2;
  }

  public addRipple(x: number, z: number, time: number, strength = 1.0): void {
    const slot = this.ripples[this.rippleCursor];
    slot.x = x;
    slot.z = z;
    slot.startTime = time;
    slot.strength = strength;
    this.rippleVecArray[this.rippleCursor].set(x, z, time, strength);
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
  }

  public update(params: {
    elapsed: number;
    waveScale: number;
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    sunIntensity: number;
    skyHorizon: THREE.Color;
    skyZenith: THREE.Color;
    fogColor: THREE.Color;
    fogDensity: number;
    rainIntensity: number;
  }): void {
    const u = this.material.uniforms;
    u.uTime.value = params.elapsed;
    u.uWaveScale.value = params.waveScale;
    u.uSunDir.value.copy(params.sunDir);
    u.uSunColor.value.copy(params.sunColor);
    u.uSunIntensity.value = params.sunIntensity;
    u.uSkyHorizon.value.copy(params.skyHorizon);
    u.uSkyZenith.value.copy(params.skyZenith);
    u.uFogColor.value.copy(params.fogColor);
    u.uFogDensity.value = params.fogDensity;
    u.uRainIntensity.value = params.rainIntensity;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
