import * as THREE from 'three';
import type { EventBus, TimePreset, WeatherPreset } from '../core/EventBus';
import { clamp, lerp, SeededRng } from '../core/SeededRng';

interface TimeLook {
  sunAzimuth: number;
  sunElevation: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogColor: THREE.Color;
  fogDensity: number;
  skyStops: [THREE.Color, THREE.Color, THREE.Color, THREE.Color, THREE.Color, THREE.Color];
  starOpacity: number;
  envIntensity: number;
  lanternGlow: number;
  exposure: number;
}

function makeLook(cfg: {
  az: number;
  el: number;
  sun: number;
  sunI: number;
  hSky: number;
  hGnd: number;
  hI: number;
  fog: number;
  fogD: number;
  stops: [number, number, number, number, number, number];
  stars: number;
  env: number;
  lantern: number;
  exp: number;
}): TimeLook {
  return {
    sunAzimuth: cfg.az,
    sunElevation: cfg.el,
    sunColor: new THREE.Color(cfg.sun),
    sunIntensity: cfg.sunI,
    hemiSky: new THREE.Color(cfg.hSky),
    hemiGround: new THREE.Color(cfg.hGnd),
    hemiIntensity: cfg.hI,
    fogColor: new THREE.Color(cfg.fog),
    fogDensity: cfg.fogD,
    skyStops: cfg.stops.map((c) => new THREE.Color(c)) as TimeLook['skyStops'],
    starOpacity: cfg.stars,
    envIntensity: cfg.env,
    lanternGlow: cfg.lantern,
    exposure: cfg.exp,
  };
}

const TIME_PRESETS: Record<TimePreset, TimeLook> = {
  dawn: makeLook({
    az: 0.24,
    el: 0.19,
    sun: 0xffc478,
    sunI: 3.05,
    hSky: 0x8fb4d8,
    hGnd: 0x262922,
    hI: 0.82,
    fog: 0xc2a996,
    fogD: 0.0029,
    stops: [0x142c4c, 0x2f567d, 0x6f8fa8, 0xd99e73, 0xf7be82, 0xc99c7e],
    stars: 0.1,
    env: 0.78,
    lantern: 0.95,
    exp: 1.08,
  }),
  noon: makeLook({
    az: 0.45,
    el: 0.88,
    sun: 0xfff8ea,
    sunI: 3.3,
    hSky: 0x84bef0,
    hGnd: 0x33402d,
    hI: 0.95,
    fog: 0xa4c2d9,
    fogD: 0.0022,
    stops: [0x123e7a, 0x2464ad, 0x5493d2, 0x97c3e6, 0xc7dfef, 0xa2bfd6],
    stars: 0.0,
    env: 0.95,
    lantern: 0.0,
    exp: 1.04,
  }),
  sunset: makeLook({
    az: -0.34,
    el: 0.15,
    sun: 0xff823e,
    sunI: 3.1,
    hSky: 0x74567d,
    hGnd: 0x281b16,
    hI: 0.76,
    fog: 0xa86c5e,
    fogD: 0.0033,
    stops: [0x111a34, 0x323056, 0x7c4864, 0xde6d4d, 0xf89f5c, 0x945248],
    stars: 0.28,
    env: 0.72,
    lantern: 2.1,
    exp: 1.06,
  }),
  night: makeLook({
    az: -0.22,
    el: 0.46,
    sun: 0x9ec4f5,
    sunI: 0.85,
    hSky: 0x1a2c4c,
    hGnd: 0x091016,
    hI: 0.42,
    fog: 0x0d1826,
    fogD: 0.0044,
    stops: [0x030710, 0x081122, 0x0e1d36, 0x162942, 0x1d314a, 0x0d1724],
    stars: 1.0,
    env: 0.36,
    lantern: 2.8,
    exp: 1.1,
  }),
};

interface WeatherModifier {
  sunMul: number;
  fogMul: number;
  waveScale: number;
  rainDensity: number;
  rainSpeed: number;
  windStrength: number;
  wetness: number;
  mistOpacity: number;
  hasLightning: boolean;
}

const WEATHER_MODS: Record<WeatherPreset, WeatherModifier> = {
  clear: {
    sunMul: 1.0,
    fogMul: 1.0,
    waveScale: 0.85,
    rainDensity: 0,
    rainSpeed: 1,
    windStrength: 0.55,
    wetness: 0.0,
    mistOpacity: 0.16,
    hasLightning: false,
  },
  mist: {
    sunMul: 0.72,
    fogMul: 1.95,
    waveScale: 0.48,
    rainDensity: 0,
    rainSpeed: 1,
    windStrength: 0.25,
    wetness: 0.35,
    mistOpacity: 0.55,
    hasLightning: false,
  },
  rain: {
    sunMul: 0.42,
    fogMul: 1.65,
    waveScale: 1.35,
    rainDensity: 0.58,
    rainSpeed: 1.15,
    windStrength: 1.2,
    wetness: 0.9,
    mistOpacity: 0.34,
    hasLightning: false,
  },
  storm: {
    sunMul: 0.24,
    fogMul: 2.25,
    waveScale: 2.1,
    rainDensity: 1.0,
    rainSpeed: 1.55,
    windStrength: 2.1,
    wetness: 1.0,
    mistOpacity: 0.46,
    hasLightning: true,
  },
};

function cloneLook(src: TimeLook): TimeLook {
  return {
    sunAzimuth: src.sunAzimuth,
    sunElevation: src.sunElevation,
    sunColor: src.sunColor.clone(),
    sunIntensity: src.sunIntensity,
    hemiSky: src.hemiSky.clone(),
    hemiGround: src.hemiGround.clone(),
    hemiIntensity: src.hemiIntensity,
    fogColor: src.fogColor.clone(),
    fogDensity: src.fogDensity,
    skyStops: src.skyStops.map((c) => c.clone()) as TimeLook['skyStops'],
    starOpacity: src.starOpacity,
    envIntensity: src.envIntensity,
    lanternGlow: src.lanternGlow,
    exposure: src.exposure,
  };
}

export class SkyWeatherSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;
  private readonly boltLight: THREE.DirectionalLight;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyCanvas: HTMLCanvasElement;
  private readonly skyCtx: CanvasRenderingContext2D;
  private readonly skyTex: THREE.CanvasTexture;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly starGroup: THREE.Group;
  private readonly starMats: THREE.PointsMaterial[] = [];

  // Rain system anchored inside camera frustum (threejs-weather)
  private readonly rainLines: THREE.LineSegments;
  private readonly rainPosAttr: THREE.BufferAttribute;
  private readonly rainCount = 1600;
  private readonly rainVelocities: Float32Array;

  // Low morning mist cards over the water + angled golden volumetric sun shafts (god rays)
  private readonly mistGroup: THREE.Group;
  private readonly mistMat: THREE.MeshBasicMaterial;
  private readonly godRaysGroup: THREE.Group;
  private readonly godRayMat: THREE.ShaderMaterial;

  // Current interpolated time & weather state
  public timePreset: TimePreset = 'dawn';
  public weatherPreset: WeatherPreset = 'clear';
  private fromLook: TimeLook = cloneLook(TIME_PRESETS.dawn);
  private toLook: TimeLook = cloneLook(TIME_PRESETS.dawn);
  private curLook: TimeLook = cloneLook(TIME_PRESETS.dawn);
  private timeTransition = 1.0;

  private fromWeather: WeatherModifier = { ...WEATHER_MODS.clear };
  private toWeather: WeatherModifier = { ...WEATHER_MODS.clear };
  public curWeather: WeatherModifier = { ...WEATHER_MODS.clear };
  private weatherTransition = 1.0;

  // Lightning state (dedicated light, multi-pulse decay, delayed thunder)
  private lightningCooldown = 5.0;
  private lightningAge = 99;
  private lightningPulses: Array<{ t: number; a: number }> = [];
  private lightningEl: HTMLElement | null;

  public readonly sunDirection = new THREE.Vector3(0.4, 0.2, -0.9).normalize();
  public currentSunIntensity = 2.4;
  public currentLanternGlow = 0.75;
  public currentSkyHorizon = new THREE.Color(0xf2bf8c);
  public currentSkyZenith = new THREE.Color(0x1c3554);
  public currentFogColor = new THREE.Color(0xcab5a3);
  public currentFogDensity = 0.0054;

  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private events: EventBus;
  private rng = new SeededRng(404);

  constructor(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    events: EventBus,
    splashSprite: THREE.CanvasTexture,
  ) {
    this.scene = scene;
    this.renderer = renderer;
    this.events = events;
    this.lightningEl = document.getElementById('lightning-flash');

    // Primary Sun/Moon directional light with crisp shadow frustum covering pier & nearby shore
    this.sunLight = new THREE.DirectionalLight(0xffd2a0, 2.5);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 140;
    const d = 34;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0x9ab8d6, 0x3b352c, 0.95);
    scene.add(this.hemiLight);

    // Subtle cool back-fill to separate dark silhouette detail on the rod & pier
    this.fillLight = new THREE.DirectionalLight(0x88b4d8, 0.35);
    this.fillLight.position.set(-20, 14, 24);
    scene.add(this.fillLight);

    // Dedicated lightning light untouched by time-of-day
    this.boltLight = new THREE.DirectionalLight(0xe4eeff, 0);
    this.boltLight.position.set(40, 65, -80);
    scene.add(this.boltLight);

    // 6-stop vertical gradient sky canvas + procedural sun/moon disc & clouds
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 8;
    this.skyCanvas.height = 512;
    this.skyCtx = this.skyCanvas.getContext('2d')!;
    this.skyTex = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSkyMap: { value: this.skyTex },
        uSunDir: { value: this.sunDirection.clone() },
        uSunColor: { value: new THREE.Color(0xffdfa8) },
        uSunIntensity: { value: 2.0 },
        uTime: { value: 0 },
        uCloudCover: { value: 0.38 },
        uLightning: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uSkyMap;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        uniform float uTime;
        uniform float uCloudCover;
        uniform float uLightning;
        varying vec3 vDir;

        float h21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
            mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbmCloud(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = p * 2.08 + vec2(13.1, 7.7);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vDir + vec3(1e-5));
          vec3 sDir = normalize(uSunDir + vec3(1e-5));
          float sunDot = max(0.0001, dot(dir, sDir));

          // Map y from [-0.08 .. 1.0] into [1.0 .. 0.0] so horizon stop meets fog seamlessly
          float v = clamp(1.0 - (dir.y + 0.08) / 1.08, 0.0, 1.0);
          vec3 col = texture2D(uSkyMap, vec2(0.5, v)).rgb;

          // Physical Mie forward-scattering golden horizon glow near sun azimuth
          float horizonBand = exp(-max(0.0, dir.y) * 4.5);
          col += uSunColor * pow(sunDot, 5.0) * horizonBand * clamp(uSunIntensity * 0.22, 0.0, 0.6);

          // Two-layer volumetric-lit cumulus & wispy cirrus alpine clouds
          if (dir.y > 0.015) {
            vec2 baseUv = dir.xz / (dir.y + 0.24);
            // High cirrus streaks
            float cirrus = fbmCloud(baseUv * 2.2 + vec2(uTime * 0.014, uTime * 0.004));
            float cirrusMask = smoothstep(0.58, 0.88, cirrus) * smoothstep(0.02, 0.28, dir.y) * 0.32;

            // Mid cumulus banks with sunlit silver-lining tops & cool shaded bases
            vec2 cumUv = baseUv * 1.15 + vec2(uTime * 0.009, -uTime * 0.004);
            float warp = fbmCloud(cumUv * 0.8 + vec2(4.2, 1.7));
            float c1 = fbmCloud(cumUv + vec2(warp * 0.35, -warp * 0.25));
            float cSun = fbmCloud(cumUv + sDir.xz * 0.14 + vec2(warp * 0.35, -warp * 0.25));
            float cloudMask = smoothstep(0.54 - uCloudCover * 0.24, 0.80 - uCloudCover * 0.14, c1);
            cloudMask *= smoothstep(0.015, 0.18, dir.y);

            // Directional self-shadowing across cloud puffs
            float selfLit = clamp(0.55 + (c1 - cSun) * 2.6, 0.15, 1.0);
            float silverLining = pow(sunDot, 10.0) * 0.85 + pow(sunDot, 3.0) * 0.25;
            vec3 cloudShadow = mix(col * 0.52, vec3(0.24, 0.28, 0.38), 0.35);
            vec3 cloudBright = mix(vec3(0.95, 0.96, 0.98), uSunColor * 1.25, 0.55);
            vec3 cloudCol = mix(cloudShadow, cloudBright, selfLit) + uSunColor * silverLining * (1.0 - c1 * 0.5) * 0.55;

            col = mix(col, mix(col, uSunColor * 0.95 + vec3(0.18), 0.5), cirrusMask);
            col = mix(col, cloudCol, cloudMask * 0.78);
          }

          // Sun / Moon disc & intense Mie solar aureole (core > 1.2 feeds selective HDR bloom!)
          float disc = smoothstep(0.9992, 0.99972, sunDot) * 3.2;
          float halo = pow(sunDot, 28.0) * 0.42 + pow(sunDot, 220.0) * 0.95;
          col += uSunColor * (disc + halo) * clamp(uSunIntensity * 0.55, 0.12, 1.45);

          // Lightning flash brightening sky
          col *= (1.0 + uLightning * 0.95);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 20), this.skyMat);
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    // Three-class DPR-scaled starfield confined to upper hemisphere
    this.starGroup = new THREE.Group();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const starClasses = [
      { count: 2400, size: 1.25 * dpr, opacity: 0.55 },
      { count: 900, size: 1.85 * dpr, opacity: 0.82 },
      { count: 220, size: 2.6 * dpr, opacity: 1.0 },
    ];
    for (const sc of starClasses) {
      const pts = new Float32Array(sc.count * 3);
      for (let i = 0; i < sc.count; i++) {
        const theta = this.rng.range(0, Math.PI * 2);
        const phi = Math.acos(this.rng.range(0.08, 1.0));
        const r = 470;
        pts[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pts[i * 3 + 1] = r * Math.cos(phi);
        pts[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const m = new THREE.PointsMaterial({
        color: 0xdceaff,
        size: sc.size,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      this.starMats.push(m);
      const p = new THREE.Points(g, m);
      p.frustumCulled = false;
      this.starGroup.add(p);
    }
    scene.add(this.starGroup);

    // Frustum-anchored rain streaks (allocated once for full storm, thinned via setDrawRange)
    const rainGeo = new THREE.BufferGeometry();
    const rainVerts = new Float32Array(this.rainCount * 2 * 3);
    this.rainVelocities = new Float32Array(this.rainCount);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = this.rng.range(-18, 18);
      const ry = this.rng.range(0, 22);
      const rz = this.rng.range(-36, 4);
      const idx = i * 6;
      rainVerts[idx] = rx;
      rainVerts[idx + 1] = ry;
      rainVerts[idx + 2] = rz;
      rainVerts[idx + 3] = rx;
      rainVerts[idx + 4] = ry - 0.65;
      rainVerts[idx + 5] = rz;
      this.rainVelocities[i] = this.rng.range(16, 24);
    }
    this.rainPosAttr = new THREE.BufferAttribute(rainVerts, 3);
    this.rainPosAttr.setUsage(THREE.DynamicDrawUsage);
    rainGeo.setAttribute('position', this.rainPosAttr);
    rainGeo.setDrawRange(0, 0);

    const rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe0f0,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    scene.add(this.rainLines);

    // Subtle drifting lake mist ribbons hovering above the water
    this.mistGroup = new THREE.Group();
    this.mistMat = new THREE.MeshBasicMaterial({
      map: splashSprite,
      color: 0xe6eff5,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mistGeo = new THREE.PlaneGeometry(36, 9);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(mistGeo, this.mistMat);
      m.position.set(
        this.rng.range(-52, 52),
        this.rng.range(1.4, 3.8),
        this.rng.range(-72, -16),
      );
      m.rotation.y = this.rng.range(-0.35, 0.35);
      m.userData.baseX = m.position.x;
      m.userData.speed = this.rng.range(0.35, 0.85);
      this.mistGroup.add(m);
    }
    scene.add(this.mistGroup);

    // Subtle volumetric sunbeams (god rays) slanting down through the alpine valley pass
    this.godRaysGroup = new THREE.Group();
    this.godRayMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xffd6a0) },
        uOpacity: { value: 0.085 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float horiz = sin(vUv.x * 3.14159265);
          float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
          float shimmer = 0.78 + 0.22 * sin(vUv.x * 9.0 + uTime * 0.45);
          float a = horiz * horiz * vert * shimmer * uOpacity;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });
    const rayGeo = new THREE.PlaneGeometry(18, 48);
    const raySpecs = [
      { x: 4, z: -78, rotZ: 0.28 },
      { x: 16, z: -84, rotZ: 0.24 },
      { x: 26, z: -74, rotZ: 0.31 },
      { x: -10, z: -82, rotZ: 0.26 },
    ];
    for (const rs of raySpecs) {
      const m = new THREE.Mesh(rayGeo, this.godRayMat);
      m.position.set(rs.x, 19, rs.z);
      m.rotation.z = rs.rotZ;
      this.godRaysGroup.add(m);
    }
    scene.add(this.godRaysGroup);

    this.applyInterpolatedLook(1.0);
  }

  public setTimePreset(preset: TimePreset): void {
    if (preset === this.timePreset && this.timeTransition >= 1) return;
    // Freeze current interpolated state as the new 'from' so rapid clicks never snap
    this.fromLook = cloneLook(this.curLook);
    this.toLook = cloneLook(TIME_PRESETS[preset]);
    this.timePreset = preset;
    this.timeTransition = 0;
  }

  public setWeatherPreset(preset: WeatherPreset): void {
    if (preset === this.weatherPreset && this.weatherTransition >= 1) return;
    this.fromWeather = { ...this.curWeather };
    this.toWeather = { ...WEATHER_MODS[preset] };
    this.weatherPreset = preset;
    this.weatherTransition = 0;
  }

  private paintSkyGradient(stops: TimeLook['skyStops'], darken: number): void {
    const grd = this.skyCtx.createLinearGradient(0, 0, 0, 512);
    const positions = [0, 0.28, 0.5, 0.68, 0.84, 1.0];
    const tmp = new THREE.Color();
    const stormSlate = new THREE.Color(0x2d3a46);
    for (let i = 0; i < 6; i++) {
      tmp.copy(stops[i]).lerp(stormSlate, darken);
      grd.addColorStop(positions[i], `#${tmp.getHexString()}`);
    }
    this.skyCtx.fillStyle = grd;
    this.skyCtx.fillRect(0, 0, 8, 512);
    this.skyTex.needsUpdate = true;
  }

  private applyInterpolatedLook(t: number): void {
    const k = t * t * (3 - 2 * t);
    const A = this.fromLook;
    const B = this.toLook;
    const C = this.curLook;

    C.sunAzimuth = lerp(A.sunAzimuth, B.sunAzimuth, k);
    C.sunElevation = lerp(A.sunElevation, B.sunElevation, k);
    C.sunColor.copy(A.sunColor).lerp(B.sunColor, k);
    C.sunIntensity = lerp(A.sunIntensity, B.sunIntensity, k);
    C.hemiSky.copy(A.hemiSky).lerp(B.hemiSky, k);
    C.hemiGround.copy(A.hemiGround).lerp(B.hemiGround, k);
    C.hemiIntensity = lerp(A.hemiIntensity, B.hemiIntensity, k);
    C.fogColor.copy(A.fogColor).lerp(B.fogColor, k);
    C.fogDensity = lerp(A.fogDensity, B.fogDensity, k);
    C.starOpacity = lerp(A.starOpacity, B.starOpacity, k);
    C.envIntensity = lerp(A.envIntensity, B.envIntensity, k);
    C.lanternGlow = lerp(A.lanternGlow, B.lanternGlow, k);
    C.exposure = lerp(A.exposure, B.exposure, k);
    for (let i = 0; i < 6; i++) {
      C.skyStops[i].copy(A.skyStops[i]).lerp(B.skyStops[i], k);
    }

    // Apply multiplicative weather layer
    const w = this.curWeather;
    const overcastDesat = clamp(1 - w.sunMul, 0, 0.78);

    const cosEl = Math.cos(C.sunElevation);
    this.sunDirection.set(
      Math.sin(C.sunAzimuth) * cosEl,
      Math.sin(C.sunElevation),
      -Math.cos(C.sunAzimuth) * cosEl,
    ).normalize();

    this.sunLight.position.copy(this.sunDirection).multiplyScalar(75);
    this.sunLight.color.copy(C.sunColor);
    this.currentSunIntensity = C.sunIntensity * w.sunMul;
    this.sunLight.intensity = this.currentSunIntensity;

    this.hemiLight.color.copy(C.hemiSky);
    this.hemiLight.groundColor.copy(C.hemiGround);
    this.hemiLight.intensity = C.hemiIntensity * lerp(1.0, 0.75, overcastDesat);

    this.scene.environmentIntensity = C.envIntensity * lerp(1.0, 0.65, overcastDesat);
    this.renderer.toneMappingExposure = C.exposure;
    this.currentLanternGlow = C.lanternGlow + overcastDesat * 0.6;

    const stormFogTint = new THREE.Color(0x4a5966);
    this.currentFogColor.copy(C.fogColor).lerp(stormFogTint, overcastDesat * 0.65);
    this.currentFogDensity = C.fogDensity * w.fogMul;

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.currentFogColor);
      this.scene.fog.density = this.currentFogDensity;
    }

    this.currentSkyZenith.copy(C.skyStops[0]).lerp(stormFogTint, overcastDesat * 0.65);
    this.currentSkyHorizon.copy(C.skyStops[4]).lerp(stormFogTint, overcastDesat * 0.65);
    this.paintSkyGradient(C.skyStops, overcastDesat * 0.62);

    this.skyMat.uniforms.uSunDir.value.copy(this.sunDirection);
    this.skyMat.uniforms.uSunColor.value.copy(C.sunColor);
    this.skyMat.uniforms.uSunIntensity.value = this.currentSunIntensity;
    this.skyMat.uniforms.uCloudCover.value = clamp(0.32 + overcastDesat * 0.72, 0.2, 0.98);

    const starVis = C.starOpacity * clamp(1 - overcastDesat * 1.4, 0, 1);
    this.starGroup.visible = starVis > 0.01;
    const baseOpacities = [0.55, 0.82, 1.0];
    for (let i = 0; i < this.starMats.length; i++) {
      this.starMats[i].opacity = baseOpacities[i] * starVis;
    }

    this.mistMat.color.copy(this.currentFogColor).lerp(new THREE.Color(0xffffff), 0.25);
    this.mistMat.opacity = w.mistOpacity * (this.timePreset === 'night' ? 0.22 : 0.45);

    // God rays shine strongest during golden low-sun hours (dawn / sunset) in clear or misty air
    const lowSunFactor = Math.max(0, 1 - Math.abs(C.sunElevation - 0.17) * 3.4);
    const rayStrength = lowSunFactor * w.sunMul * (this.timePreset === 'night' ? 0 : 0.095);
    this.godRayMat.uniforms.uColor.value.copy(C.sunColor);
    this.godRayMat.uniforms.uOpacity.value = rayStrength;
    this.godRaysGroup.visible = rayStrength > 0.008;
    // Lean rays away from current sun azimuth
    this.godRaysGroup.children.forEach((child, idx) => {
      child.rotation.z = -C.sunAzimuth * 0.72 + (idx - 1.5) * 0.04;
    });
  }

  private triggerLightning(): void {
    const near = this.rng.next();
    const strength = 0.48 + near * 0.52;
    this.lightningAge = 0;
    this.lightningPulses = [{ t: 0, a: strength }];
    let tt = 0;
    const extraStrokes = 1 + Math.floor(this.rng.next() * 2.4);
    for (let i = 0; i < extraStrokes; i++) {
      tt += 0.06 + this.rng.next() * 0.13;
      this.lightningPulses.push({ t: tt, a: strength * (0.35 + this.rng.next() * 0.6) });
    }
    // Reposition lightning bolt light on each strike
    const side = this.rng.range(-80, 80);
    this.boltLight.position.set(side, 60, -90);
    this.events.emit('lightning', { intensity: strength });

    // Distance-delayed thunder sound
    const delayMs = (0.38 + (1 - near) * 2.5) * 1000;
    const gain = 0.35 + near * 0.6;
    window.setTimeout(() => {
      if (this.weatherPreset === 'storm') {
        this.events.emit('thunder', { distance01: 1 - near, gain });
      }
    }, delayMs);
  }

  public update(dt: number, elapsed: number, camera: THREE.Camera, isUnderwater: boolean): void {
    let dirty = false;

    if (this.timeTransition < 1.0) {
      this.timeTransition = Math.min(1.0, this.timeTransition + dt * 0.65);
      dirty = true;
    }

    if (this.weatherTransition < 1.0) {
      this.weatherTransition = Math.min(1.0, this.weatherTransition + dt * 0.7);
      const k = this.weatherTransition * this.weatherTransition * (3 - 2 * this.weatherTransition);
      const A = this.fromWeather;
      const B = this.toWeather;
      this.curWeather.sunMul = lerp(A.sunMul, B.sunMul, k);
      this.curWeather.fogMul = lerp(A.fogMul, B.fogMul, k);
      this.curWeather.waveScale = lerp(A.waveScale, B.waveScale, k);
      this.curWeather.rainDensity = lerp(A.rainDensity, B.rainDensity, k);
      this.curWeather.rainSpeed = lerp(A.rainSpeed, B.rainSpeed, k);
      this.curWeather.windStrength = lerp(A.windStrength, B.windStrength, k);
      this.curWeather.wetness = lerp(A.wetness, B.wetness, k);
      this.curWeather.mistOpacity = lerp(A.mistOpacity, B.mistOpacity, k);
      this.curWeather.hasLightning = B.hasLightning && k > 0.5;
      dirty = true;
    }

    if (dirty) {
      this.applyInterpolatedLook(this.timeTransition);
    }

    this.skyMat.uniforms.uTime.value = elapsed;
    this.godRayMat.uniforms.uTime.value = elapsed;
    this.skyMesh.position.copy(camera.position);
    this.starGroup.position.copy(camera.position);
    this.godRaysGroup.visible = !isUnderwater && (this.godRayMat.uniforms.uOpacity.value as number) > 0.008;

    // Underwater fog override for immersive crystal-emerald depth visibility
    if (this.scene.fog instanceof THREE.FogExp2) {
      if (isUnderwater) {
        this.scene.fog.color.setHex(0x0b363e);
        this.scene.fog.density = 0.048;
      } else {
        this.scene.fog.color.copy(this.currentFogColor);
        this.scene.fog.density = this.currentFogDensity;
      }
    }

    // Update drifting mist ribbons
    this.mistGroup.visible = !isUnderwater && this.curWeather.mistOpacity > 0.04;
    if (this.mistGroup.visible) {
      for (const child of this.mistGroup.children) {
        const baseX = child.userData.baseX as number;
        const speed = child.userData.speed as number;
        child.position.x = baseX + Math.sin(elapsed * 0.09 * speed + baseX) * 8;
      }
    }

    // Update rain streaks (anchored in front of camera, drawRange controlled)
    const rainCountActive = isUnderwater ? 0 : Math.floor(this.rainCount * this.curWeather.rainDensity);
    this.rainLines.geometry.setDrawRange(0, rainCountActive * 2);
    this.rainLines.visible = rainCountActive > 0;
    if (rainCountActive > 0) {
      const arr = this.rainPosAttr.array as Float32Array;
      const spd = this.curWeather.rainSpeed;
      const slantX = 0.22 * spd * spd * this.curWeather.windStrength;
      const streakLen = 0.55 * spd;
      const cx = camera.position.x;
      const cz = camera.position.z;

      for (let i = 0; i < rainCountActive; i++) {
        const idx = i * 6;
        let x = arr[idx] + slantX * dt * 2.2;
        let y = arr[idx + 1] - this.rainVelocities[i] * spd * dt;
        let z = arr[idx + 2];

        if (y < 0.0) {
          y = 20 + (i % 5);
          x = cx + ((i * 73.13) % 36) - 18;
          z = cz - 2 - ((i * 39.7) % 36);
        }
        arr[idx] = x;
        arr[idx + 1] = y;
        arr[idx + 2] = z;
        arr[idx + 3] = x - slantX * 0.25;
        arr[idx + 4] = y - streakLen;
        arr[idx + 5] = z;
      }
      this.rainPosAttr.needsUpdate = true;
    }

    // Lightning loop in storm weather
    if (this.curWeather.hasLightning && !isUnderwater) {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.triggerLightning();
        this.lightningCooldown = this.rng.range(6.5, 14.5);
      }
    }

    if (this.lightningAge < 1.5) {
      this.lightningAge += dt;
      let v = 0;
      for (const p of this.lightningPulses) {
        if (this.lightningAge >= p.t) {
          v += p.a * Math.exp(-(this.lightningAge - p.t) / 0.085);
        }
      }
      this.boltLight.intensity = v * 3.8;
      this.skyMat.uniforms.uLightning.value = v;
      if (this.lightningEl) {
        this.lightningEl.style.opacity = Math.min(0.16, v * 0.14).toFixed(3);
      }
    } else if (this.boltLight.intensity > 0) {
      this.boltLight.intensity = 0;
      this.skyMat.uniforms.uLightning.value = 0;
      if (this.lightningEl) this.lightningEl.style.opacity = '0';
    }
  }

  public dispose(): void {
    this.skyTex.dispose();
    this.skyMat.dispose();
    this.skyMesh.geometry.dispose();
    for (const m of this.starMats) m.dispose();
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    this.mistMat.dispose();
  }
}
