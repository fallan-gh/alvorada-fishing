import * as THREE from 'three';
import { getWaterDepth } from './TerrainSystem';
import type { ProceduralTextureSet } from '../vfx/ProceduralTextures';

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
  const w1 = Math.sin(x * 0.24 + z * 0.16 + time * 1.45) * 0.052;
  const w2 = Math.sin(x * -0.18 + z * 0.34 + time * 1.85) * 0.036;
  const w3 = Math.sin(x * 0.45 + z * -0.41 + time * 2.35) * 0.020;
  return (w1 + w2 + w3) * waveScale;
}

export class WaterSystem {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;

  // Real-time planar reflection render target + mirrored camera
  private readonly reflectRT: THREE.WebGLRenderTarget;
  private readonly reflectCam = new THREE.PerspectiveCamera();
  private readonly textureMatrix = new THREE.Matrix4();
  private readonly biasMatrix = new THREE.Matrix4().set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0,
  );
  private readonly clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.06);
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly emptyPlanes: THREE.Plane[] = [];
  private readonly clipPlanesArr: THREE.Plane[];

  private ripples: RippleSlot[] = [];
  private rippleCursor = 0;
  private rippleVecArray: THREE.Vector4[] = [];

  constructor(textures: ProceduralTextureSet) {
    this.clipPlanesArr = [this.clipPlane];

    for (let i = 0; i < MAX_RIPPLES; i++) {
      this.ripples.push({ x: 0, z: 0, startTime: -100, strength: 0 });
      this.rippleVecArray.push(new THREE.Vector4(0, 0, -100, 0));
    }

    // Half-res HDR planar reflection target (fast + reflects true mountains, pines, clouds & lantern!)
    this.reflectRT = new THREE.WebGLRenderTarget(640, 400, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });

    const geo = new THREE.PlaneGeometry(195, 160, 180, 150);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -34);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const depths = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      depths[i] = getWaterDepth(pos.getX(i), pos.getZ(i));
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
        uSunIntensity: { value: 2.2 },
        uSkyHorizon: { value: new THREE.Color(0xf0b984) },
        uSkyZenith: { value: new THREE.Color(0x284e75) },
        uShallowColor: { value: new THREE.Color(0x165e59) },
        uDeepColor: { value: new THREE.Color(0x051c24) },
        uFogColor: { value: new THREE.Color(0xcab5a3) },
        uFogDensity: { value: 0.0029 },
        uRainIntensity: { value: 0.0 },
        uNormalA: { value: textures.waterNormalA },
        uNormalB: { value: textures.waterNormalB },
        uReflectMap: { value: this.reflectRT.texture },
        uTextureMatrix: { value: this.textureMatrix },
        uHasPlanarReflect: { value: 1.0 },
        uRipples: { value: this.rippleVecArray },
      },
      vertexShader: /* glsl */ `
        attribute float aDepth;
        uniform float uTime;
        uniform float uWaveScale;
        uniform mat4 uTextureMatrix;
        uniform vec4 uRipples[${MAX_RIPPLES}];

        varying vec3 vWorldPos;
        varying vec4 vReflectUv;
        varying float vDepth;
        varying float vWaveCrest;

        void main() {
          vec3 p = position;
          float shoreDamp = smoothstep(0.0, 2.0, aDepth);
          float ws = uWaveScale * (0.22 + 0.78 * shoreDamp);

          // Multi-directional Gerstner swell
          float p1 = p.x * 0.24 + p.z * 0.16 + uTime * 1.45;
          float p2 = p.x * -0.18 + p.z * 0.34 + uTime * 1.85;
          float p3 = p.x * 0.45 + p.z * -0.41 + uTime * 2.35;
          float p4 = p.x * -0.64 + p.z * -0.58 + uTime * 2.95;

          float h = (sin(p1) * 0.052 + sin(p2) * 0.036 + sin(p3) * 0.020 + sin(p4) * 0.010) * ws;
          p.x += (cos(p1) * 0.028 + cos(p2) * -0.020) * ws;
          p.z += (cos(p1) * 0.020 + cos(p2) * 0.024) * ws;

          // Interactive concentric ripples from casts, bobber & jumping fish
          float rippleH = 0.0;
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            float age = uTime - rp.z;
            if (age > 0.0 && age < 4.8 && rp.w > 0.001) {
              float d = length(p.xz - rp.xy);
              float wf = age * 3.1;
              float env = exp(-abs(d - wf) * 1.35) * exp(-age * 0.75);
              rippleH += sin((d - wf) * 6.4) * env * rp.w * 0.085;
            }
          }

          p.y += h + rippleH;

          vec4 worldPos = modelMatrix * vec4(p, 1.0);
          vWorldPos = worldPos.xyz;
          vReflectUv = uTextureMatrix * worldPos;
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
        uniform sampler2D uNormalA;
        uniform sampler2D uNormalB;
        uniform sampler2D uReflectMap;
        uniform float uHasPlanarReflect;
        uniform vec4 uRipples[${MAX_RIPPLES}];

        varying vec3 vWorldPos;
        varying vec4 vReflectUv;
        varying float vDepth;
        varying float vWaveCrest;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        // High-precision multi-scale normal map blending + interactive ripples + rain rings
        vec3 computePhotorealWaterNormal(vec2 xz, float camDist) {
          float t = uTime;
          float ws = 0.5 + 0.55 * uWaveScale;

          // Distance fade on highest frequency ripples to prevent moire shimmer on horizon
          float detailFade = 1.0 - smoothstep(18.0, 95.0, camDist);

          vec2 uv1 = xz * 0.065 + vec2(t * 0.022, t * 0.015);
          vec2 uv2 = xz * 0.145 - vec2(t * 0.031, -t * 0.024);
          vec2 uv3 = xz * 0.42 + vec2(-t * 0.045, t * 0.038);

          vec3 n1 = texture2D(uNormalA, uv1).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormalB, uv2).xyz * 2.0 - 1.0;
          vec3 n3 = texture2D(uNormalA, uv3).xyz * 2.0 - 1.0;

          vec2 slope = (n1.xy * 0.48 + n2.xy * 0.36 + n3.xy * 0.24 * detailFade) * ws;

          // Macro Gerstner wave analytical slopes
          float p1 = xz.x * 0.24 + xz.y * 0.16 + t * 1.45;
          float p2 = xz.x * -0.18 + xz.y * 0.34 + t * 1.85;
          float p3 = xz.x * 0.45 + xz.y * -0.41 + t * 2.35;
          slope.x += (cos(p1) * 0.052 * 0.24 + cos(p2) * -0.036 * 0.18 + cos(p3) * 0.020 * 0.45) * uWaveScale;
          slope.y += (cos(p1) * 0.052 * 0.16 + cos(p2) * 0.036 * 0.34 + cos(p3) * -0.020 * 0.41) * uWaveScale;

          // Interactive concentric ripple rings
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            float age = t - rp.z;
            if (age > 0.0 && age < 4.8 && rp.w > 0.001) {
              vec2 diff = xz - rp.xy;
              float d = length(diff);
              if (d > 0.01 && d < 18.0) {
                float wf = age * 3.1;
                float env = exp(-abs(d - wf) * 1.35) * exp(-age * 0.75);
                float rSlope = cos((d - wf) * 6.4) * 6.4 * env * rp.w * 0.062;
                slope += (diff / d) * rSlope;
              }
            }
          }

          // Raindrop capillary impact rings across the lake when raining
          if (uRainIntensity > 0.02) {
            vec2 cell = floor(xz * 1.35);
            vec2 local = fract(xz * 1.35) - 0.5;
            float rnd = hash21(cell);
            float phase = fract(t * (1.3 + rnd * 0.9) + rnd * 7.13);
            float d = length(local);
            float ring = sin((d - phase * 0.46) * 48.0) * exp(-abs(d - phase * 0.46) * 18.0) * (1.0 - phase);
            slope += normalize(local + vec2(1e-4)) * ring * uRainIntensity * 0.22 * detailFade;
          }

          return normalize(vec3(-slope.x, 1.0, -slope.y));
        }

        void main() {
          vec3 toCam = cameraPosition - vWorldPos;
          float camDist = length(toCam);
          vec3 V = toCam / max(0.0001, camDist);
          vec3 N = computePhotorealWaterNormal(vWorldPos.xz, camDist);
          vec3 L = normalize(uSunDir + vec3(1e-5));

          bool underwater = !gl_FrontFacing;
          if (underwater) {
            N = -N;
          }

          float NdotV = max(0.001, dot(N, V));
          // Physical water Fresnel (IOR 1.333 => F0 = 0.02)
          float fresnel = 0.02 + 0.98 * pow(max(0.0001, 1.0 - NdotV), 5.0);

          if (underwater) {
            vec3 skyRefract = mix(uSkyHorizon, uSkyZenith, 0.52) * 1.12;
            vec3 internalRefl = uDeepColor * 1.35;
            float snell = smoothstep(0.30, 0.78, NdotV);
            vec3 col = mix(internalRefl, skyRefract, snell);
            float sunBurst = pow(max(0.0001, dot(normalize(-V + N * 0.28), L)), 28.0);
            col += uSunColor * sunBurst * uSunIntensity * 0.8;
            gl_FragColor = vec4(col, mix(0.88, 0.40, snell));
            return;
          }

          // Fallback analytical sky reflection
          vec3 R = reflect(-V, N);
          vec3 fallbackRefl = mix(uSkyHorizon, uSkyZenith, pow(max(0.0001, clamp(R.y, 0.0, 1.0)), 0.6));

          // === REAL-TIME PLANAR REFLECTION OF MOUNTAINS, PINES, CLOUDS, LANTERN & BOAT ===
          vec3 reflColor = fallbackRefl;
          if (uHasPlanarReflect > 0.5 && vReflectUv.w > 0.001) {
            vec2 baseUv = vReflectUv.xy / vReflectUv.w;
            // Realistic normal distortion scaled smoothly with distance & wave amplitude
            float distortScale = (0.048 + 0.028 * uWaveScale) / (1.0 + camDist * 0.02);
            vec2 distUv = baseUv + vec2(N.x, N.z) * distortScale;
            // Soft edge fade if distortion pushes near frustum border
            float inBounds =
              smoothstep(0.0, 0.04, distUv.x) * smoothstep(1.0, 0.96, distUv.x) *
              smoothstep(0.0, 0.04, distUv.y) * smoothstep(1.0, 0.96, distUv.y);
            vec3 planarSample = texture2D(uReflectMap, clamp(distUv, 0.002, 0.998)).rgb;
            reflColor = mix(fallbackRefl, planarSample, inBounds * 0.94);
          }

          // Beer-Lambert optical water depth absorption (clear emerald-amber shallows -> deep dark teal)
          float depthT = 1.0 - exp(-vDepth * 0.34);
          vec3 waterBody = mix(uShallowColor, uDeepColor, depthT);

          // Subsurface scattering emerald glow in backlit wave crests
          float sssDot = pow(max(0.0001, dot(V, -L + N * 0.42)), 3.2);
          float sssMask = (0.25 + 0.75 * vWaveCrest) * clamp(uSunIntensity * 0.45, 0.0, 1.0);
          waterBody += vec3(0.06, 0.36, 0.30) * sssDot * sssMask * 0.55;

          // Blend water volume with real planar reflection via physical Fresnel
          float reflWeight = clamp(fresnel * 1.12 + 0.05, 0.06, 0.96);
          vec3 color = mix(waterBody, reflColor, reflWeight);

          // Dual-lobe crisp GGX-like sun/moon specular glitter (hot peaks > 1.15 feed selective HDR bloom!)
          vec3 H = normalize(L + V + vec3(1e-5));
          float NdotH = max(0.0001, dot(N, H));
          float specSparkle = pow(NdotH, 760.0) * 5.2 * uSunIntensity;
          float specSheen = pow(NdotH, 68.0) * 0.24 * uSunIntensity;
          color += uSunColor * (specSparkle + specSheen);

          // Subtle organic shoreline & piling contact foam using normal-map noise
          float foamSample = texture2D(uNormalB, vWorldPos.xz * 0.32 + vec2(uTime * 0.03, -uTime * 0.02)).x;
          float shoreFoam = smoothstep(0.55, 0.03, vDepth) * smoothstep(0.42, 0.72, foamSample);
          float pierDist = length(max(abs(vWorldPos.xz - vec2(0.0, 3.8)) - vec2(1.85, 4.1), 0.0));
          float pierFoam = smoothstep(0.45, 0.0, pierDist) * smoothstep(0.48, 0.74, foamSample) * 0.45;
          float totalFoam = clamp(shoreFoam * 0.7 + pierFoam, 0.0, 0.85);
          vec3 foamCol = mix(vec3(0.68, 0.78, 0.84), vec3(0.95, 0.94, 0.92), clamp(uSunIntensity * 0.55, 0.15, 1.0));
          color = mix(color, foamCol, totalFoam);

          // Match scene exponential atmospheric fog
          float fogFactor = 1.0 - exp(-(uFogDensity * camDist) * (uFogDensity * camDist));
          color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

          // Transparent in crystal-clear shallows so lakebed stones, logs & fish remain crisp; opaque at grazing angles
          float alpha = clamp(mix(0.36, 0.97, max(depthT * 0.86, fresnel * 1.05)) + totalFoam * 0.38, 0.24, 0.99);
          alpha *= smoothstep(0.0, 0.14, vDepth);

          gl_FragColor = vec4(color, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 2;
  }

  /**
   * Renders the real-time planar reflection pass of the world above y=0 into reflectRT.
   */
  public renderReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    hiddenObjects: THREE.Object3D[],
    enabled: boolean,
  ): void {
    this.material.uniforms.uHasPlanarReflect.value = enabled ? 1.0 : 0.0;
    if (!enabled || camera.position.y <= 0.05) return;

    // Mirror camera vertically across y = 0 plane
    this.reflectCam.position.set(camera.position.x, -camera.position.y, camera.position.z);
    camera.getWorldDirection(this.tmpDir);
    this.tmpDir.y = -this.tmpDir.y;
    this.tmpTarget.copy(this.reflectCam.position).add(this.tmpDir);
    this.reflectCam.up.set(0, 1, 0);
    this.reflectCam.fov = camera.fov;
    this.reflectCam.aspect = camera.aspect;
    this.reflectCam.near = camera.near;
    this.reflectCam.far = camera.far;
    this.reflectCam.lookAt(this.tmpTarget);
    this.reflectCam.updateProjectionMatrix();
    this.reflectCam.updateMatrixWorld();

    // Build projective texture matrix for sampling reflectRT in water shader
    this.textureMatrix.copy(this.biasMatrix);
    this.textureMatrix.multiply(this.reflectCam.projectionMatrix);
    this.textureMatrix.multiply(this.reflectCam.matrixWorldInverse);

    // Temporarily hide water & first-person rod, clip underwater geometry, skip shadow re-render for speed
    const prevVis: boolean[] = [];
    this.mesh.visible = false;
    for (let i = 0; i < hiddenObjects.length; i++) {
      prevVis.push(hiddenObjects[i].visible);
      hiddenObjects[i].visible = false;
    }

    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevClipping = renderer.clippingPlanes;

    renderer.shadowMap.autoUpdate = false;
    renderer.clippingPlanes = this.clipPlanesArr;
    renderer.setRenderTarget(this.reflectRT);
    renderer.clear();
    renderer.render(scene, this.reflectCam);

    // Restore exact renderer state
    renderer.setRenderTarget(prevTarget);
    renderer.clippingPlanes = prevClipping.length ? prevClipping : this.emptyPlanes;
    renderer.shadowMap.autoUpdate = prevShadowAuto;

    this.mesh.visible = true;
    for (let i = 0; i < hiddenObjects.length; i++) {
      hiddenObjects[i].visible = prevVis[i];
    }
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
    this.reflectRT.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
