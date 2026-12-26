import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { Engine } from './Engine';

const FinishingShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.28 },
    uUnderwater: { value: 0.0 },
    uTime: { value: 0.0 },
    uImpactPulse: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uUnderwater;
    uniform float uTime;
    uniform float uImpactPulse;
    varying vec2 vUv;

    void main() {
      vec2 uv = vUv;

      // Subtle underwater refraction ripple & radial chromatic accent on big fish hookset/jump
      if (uUnderwater > 0.001) {
        uv.x += sin(uv.y * 22.0 + uTime * 2.6) * 0.0022 * uUnderwater;
        uv.y += cos(uv.x * 18.0 + uTime * 2.1) * 0.0018 * uUnderwater;
      }

      vec2 centered = uv - vec2(0.5);
      float dist = length(centered);

      vec4 baseCol;
      float chroma = uImpactPulse * 0.0045 + uUnderwater * 0.0014;
      if (chroma > 0.0002) {
        vec2 dir = centered / max(0.0001, dist);
        float r = texture2D(tDiffuse, uv + dir * chroma * dist).r;
        float g = texture2D(tDiffuse, uv).g;
        float b = texture2D(tDiffuse, uv - dir * chroma * dist).b;
        baseCol = vec4(r, g, b, 1.0);
      } else {
        baseCol = texture2D(tDiffuse, uv);
      }

      // Subtle underwater color absorption grade + caustic sheen near top of frame
      if (uUnderwater > 0.001) {
        vec3 uwTint = vec3(0.54, 0.88, 0.90);
        baseCol.rgb = mix(baseCol.rgb, baseCol.rgb * uwTint, uUnderwater * 0.58);
        float topShaft = smoothstep(0.35, 1.0, vUv.y) * (0.5 + 0.5 * sin(vUv.x * 14.0 + uTime * 1.4));
        baseCol.rgb += vec3(0.05, 0.14, 0.13) * topShaft * uUnderwater * 0.45;
      }

      // Cinematic AAA filmic color grading: gentle S-curve + warm highlights / cool teal shadows
      float luma = dot(baseCol.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.94, 0.98, 1.04);
      vec3 highTint = vec3(1.04, 1.01, 0.96);
      baseCol.rgb *= mix(shadowTint, highTint, smoothstep(0.18, 0.82, luma));
      // Subtle contrast lift without crushing blacks
      baseCol.rgb = clamp(mix(baseCol.rgb, baseCol.rgb * baseCol.rgb * (3.0 - 2.0 * baseCol.rgb), 0.14), 0.0, 1.0);
      // Gentle vibrance boost on natural hues
      baseCol.rgb = mix(vec3(luma), baseCol.rgb, 1.08);

      // Filmic subtle vignette that keeps gameplay path crystal clear
      float vig = mix(1.0, smoothstep(0.90, 0.30, dist), uVignette + uUnderwater * 0.14);
      baseCol.rgb *= vig;

      // Ultra-fine cinema micro-grain eliminates any 8-bit sky/water banding
      float grain = fract(sin(dot(uv * vec2(1280.0, 720.0) + uTime * 13.7, vec2(12.9898, 78.233))) * 43758.5453);
      baseCol.rgb += (grain - 0.5) * 0.012;

      gl_FragColor = baseCol;
    }
  `,
};

export class PostProcessing {
  private engine: Engine;
  private composer: EffectComposer;
  private hdrTarget: THREE.WebGLRenderTarget;
  private bloomPass: UnrealBloomPass;
  private finishingPass: ShaderPass;
  public enabled = true;

  constructor(engine: Engine) {
    this.engine = engine;
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const dpr = engine.getDprCap();

    // Explicit HalfFloatType MSAA render target preserves HDR > 1.0 for selective bloom
    this.hdrTarget = new THREE.WebGLRenderTarget(Math.floor(w * dpr), Math.floor(h * dpr), {
      type: THREE.HalfFloatType,
      samples: engine.renderer.capabilities.isWebGL2 && engine.quality === 'ultra' ? 4 : 0,
    });

    this.composer = new EffectComposer(engine.renderer, this.hdrTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);

    this.composer.addPass(new RenderPass(engine.scene, engine.camera));

    // Selective HDR bloom (threshold > 1.0 so ONLY hot sun glints, lantern & fireflies bloom)
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.30, 0.25, 1.08);
    this.composer.addPass(this.bloomPass);

    this.composer.addPass(new OutputPass());

    this.finishingPass = new ShaderPass(FinishingShader);
    this.composer.addPass(this.finishingPass);

    engine.onResize((rw, rh, rdpr) => {
      this.composer.setPixelRatio(rdpr);
      this.composer.setSize(rw, rh);
      this.bloomPass.resolution.set(rw, rh);
      this.enabled = engine.quality !== 'medium';
    });
  }

  public setUnderwater(amount: number): void {
    this.finishingPass.uniforms.uUnderwater.value = amount;
  }

  public setImpactPulse(amount: number): void {
    this.finishingPass.uniforms.uImpactPulse.value = amount;
  }

  public setBloomStrength(strength: number): void {
    this.bloomPass.strength = strength;
  }

  public render(elapsed: number): void {
    this.finishingPass.uniforms.uTime.value = elapsed;
    if (this.enabled && this.engine.quality !== 'medium') {
      this.composer.render();
    } else {
      this.engine.renderer.render(this.engine.scene, this.engine.camera);
    }
  }

  public dispose(): void {
    this.hdrTarget.dispose();
    this.composer.dispose();
  }
}
