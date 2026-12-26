import * as THREE from 'three';
import './styles/main.css';
import { Engine, type RenderDiagnostics } from './core/Engine';
import { PostProcessing } from './core/PostProcessing';
import { EventBus, type CameraMode, type QualityTier, type TimePreset, type WeatherPreset } from './core/EventBus';
import { InputManager } from './core/InputManager';
import { createProceduralTextures } from './vfx/ProceduralTextures';
import { TerrainSystem } from './world/TerrainSystem';
import { WaterSystem } from './world/WaterSystem';
import { SkyWeatherSystem } from './world/SkyWeatherSystem';
import { PierAndProps } from './world/PierAndProps';
import { VegetationSystem } from './world/VegetationSystem';
import { RodAndReel } from './fishing/RodAndReel';
import { FishAI } from './fishing/FishAI';
import { FishingStateMachine } from './fishing/FishingStateMachine';
import { WaterVfxSystem } from './vfx/WaterVfxSystem';
import { ProceduralAudioEngine } from './audio/ProceduralAudioEngine';
import { HudController } from './ui/HudController';
import { TrophyModal } from './ui/TrophyModal';
import { JournalShopModal } from './ui/JournalShopModal';

declare global {
  interface Window {
    __ALVORADA__?: {
      startGame: () => void;
      setTime: (t: TimePreset) => void;
      setWeather: (w: WeatherPreset) => void;
      setCamera: (m: CameraMode) => void;
      triggerDemoCast: () => void;
      triggerDemoBite: () => void;
      triggerDemoFight: () => void;
      triggerDemoCatch: () => void;
      getDiagnostics: () => RenderDiagnostics & { phase: string; time: TimePreset; weather: WeatherPreset };
    };
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;
  const uwTintEl = document.getElementById('underwater-tint') as HTMLElement;

  const events = new EventBus();
  const engine = new Engine(canvas);
  const post = new PostProcessing(engine);
  const textures = createProceduralTextures();
  const audio = new ProceduralAudioEngine();
  const input = new InputManager(canvas, () => audio.unlock());

  // === BUILD THE AAA NATURAL WORLD ===
  const skyWeather = new SkyWeatherSystem(engine.scene, engine.renderer, events, textures.splashSprite);
  const terrain = new TerrainSystem(textures);
  const water = new WaterSystem(textures);
  const pierProps = new PierAndProps(textures);
  const vegetation = new VegetationSystem(textures);
  const vfx = new WaterVfxSystem(textures);

  engine.scene.add(terrain.mesh);
  engine.scene.add(pierProps.group);
  engine.scene.add(vegetation.group);
  engine.scene.add(water.mesh);
  engine.scene.add(vfx.group);

  // === BUILD FISHING SYSTEMS & LIVING FISH ECOSYSTEM ===
  const fishAI = new FishAI(pierProps.landmarks, events);
  engine.scene.add(fishAI.group);

  const fishing = new FishingStateMachine(events, fishAI);
  const rodAndReel = new RodAndReel(textures, fishing.getCurrentLure());
  engine.scene.add(rodAndReel.rodRoot);
  engine.scene.add(rodAndReel.lureGroup);
  engine.scene.add(rodAndReel.fishingLine);

  // === CAMERA STATE ===
  let cameraMode: CameraMode = 'pier';
  const camTargetPos = new THREE.Vector3(0, 2.32, 1.85);
  const camTargetLook = new THREE.Vector3(0, 0.35, -24);
  const camCurLook = new THREE.Vector3(0, 0.35, -24);
  let underwaterBlend = 0;

  // === UI CONTROLLERS ===
  const trophyModal = new TrophyModal(hudRoot, (release) => {
    fishing.resolveCatch(release);
    input.modalOpen = false;
  });

  const journalModal = new JournalShopModal(
    hudRoot,
    (id) => fishing.buyUpgrade(id),
    () => {
      input.modalOpen = false;
    },
  );

  const qualityOrder: QualityTier[] = ['ultra', 'high', 'medium'];

  const hud = new HudController(hudRoot, input, {
    onStartGame: () => {
      audio.unlock();
      fishing.startGame();
      hud.showGameplay();
    },
    onSelectLure: (slot) => {
      audio.unlock();
      const changed = fishing.selectLure(slot);
      if (changed) {
        rodAndReel.setLureVisual(changed);
        hud.setActiveLure(changed);
      }
    },
    onSelectTime: (t) => {
      audio.unlock();
      skyWeather.setTimePreset(t);
      hud.setActiveTime(t);
    },
    onSelectWeather: (w) => {
      audio.unlock();
      skyWeather.setWeatherPreset(w);
      hud.setActiveWeather(w);
    },
    onToggleCamera: () => {
      audio.unlock();
      toggleCamera();
    },
    onToggleMute: () => {
      audio.unlock();
      audio.setMuted(!audio.muted);
      hud.setMuted(audio.muted);
    },
    onCycleQuality: () => {
      const next = qualityOrder[(qualityOrder.indexOf(engine.quality) + 1) % qualityOrder.length];
      engine.applyQuality(next);
      hud.setQuality(next);
      hud.pushToast(`Qualidade gráfica: ${next.toUpperCase()}`, 'info');
    },
    onOpenJournal: (tab) => {
      audio.unlock();
      if (trophyModal.isOpen()) return;
      input.modalOpen = true;
      journalModal.open(fishing.progress, tab);
    },
    onCancelCast: () => {
      fishing.resetToIdle();
      if (cameraMode === 'underwater') {
        cameraMode = 'pier';
        hud.setCameraMode(cameraMode);
      }
    },
  });
  hud.setQuality(engine.quality);

  function toggleCamera(): void {
    if (fishing.phase === 'menu') return;
    if (
      cameraMode === 'pier' &&
      fishing.phase !== 'retrieving' &&
      fishing.phase !== 'bite' &&
      fishing.phase !== 'fighting'
    ) {
      hud.pushToast('Arremesse a isca na água para ativar a Câmera Subaquática!', 'info');
      return;
    }
    cameraMode = cameraMode === 'pier' ? 'underwater' : 'pier';
    hud.setCameraMode(cameraMode);
  }

  // === WIRE GAMEPLAY EVENTS TO WATER RIPPLES, VFX & PROCEDURAL AUDIO ===
  let elapsed = 0;

  events.on('castRelease', ({ power }) => {
    audio.playCastWhoosh(power);
  });

  events.on('splash', ({ position, strength, size }) => {
    water.addRipple(position.x, position.z, elapsed, strength);
    vfx.spawnSplash(position, strength, size);
    audio.playSplash(strength, size);
  });

  events.on('ripple', ({ x, z, strength }) => {
    water.addRipple(x, z, elapsed, strength);
  });

  events.on('bite', ({ intensity }) => {
    audio.playBiteAlert(intensity > 0.7);
  });

  events.on('hookset', () => {
    audio.playHookset();
  });

  events.on('lineSnap', () => {
    audio.playLineSnap();
    if (cameraMode === 'underwater') {
      cameraMode = 'pier';
      hud.setCameraMode(cameraMode);
    }
  });

  events.on('fishEscape', () => {
    if (cameraMode === 'underwater') {
      cameraMode = 'pier';
      hud.setCameraMode(cameraMode);
    }
  });

  events.on('fishCaught', ({ record }) => {
    if (cameraMode === 'underwater') {
      cameraMode = 'pier';
      hud.setCameraMode(cameraMode);
    }
    audio.playCatchFanfare(record.rarity);
    input.modalOpen = true;
    trophyModal.show(record);
  });

  events.on('thunder', ({ gain }) => {
    audio.playThunder(gain);
  });

  events.on('uiToast', ({ text, tone }) => {
    hud.pushToast(text, tone);
  });

  // === DIAGNOSTICS & DETERMINISTIC QA HOOK ===
  window.__ALVORADA__ = {
    startGame: () => {
      fishing.startGame();
      hud.showGameplay();
    },
    setTime: (t) => {
      skyWeather.setTimePreset(t);
      hud.setActiveTime(t);
    },
    setWeather: (w) => {
      skyWeather.setWeatherPreset(w);
      hud.setActiveWeather(w);
    },
    setCamera: (m) => {
      cameraMode = m;
      hud.setCameraMode(m);
    },
    triggerDemoCast: () => {
      if (fishing.phase === 'menu') {
        fishing.startGame();
        hud.showGameplay();
      }
      fishing.lurePos.set(-4.5, -1.35, -18.5);
      fishing.phase = 'retrieving';
      fishing.lineLength = 19.8;
      fishing.lureDepth = 1.35;
      events.emit('splash', { position: new THREE.Vector3(-4.5, 0, -18.5), strength: 0.9, size: 'lure' });
    },
    triggerDemoBite: () => {
      if (fishing.phase === 'menu') {
        fishing.startGame();
        hud.showGameplay();
      }
      const f = fishAI.fishes[0];
      if (f) {
        fishing.lurePos.set(2.5, -1.2, -16);
        f.position.set(2.5, -1.25, -16.4);
        f.state = 'strike';
        f.stateTimer = 5.0;
        fishing.biteCandidate = f;
        fishing.phase = 'bite';
        events.emit('splash', { position: new THREE.Vector3(2.5, 0, -16), strength: 1.0, size: 'fish' });
      }
    },
    triggerDemoFight: () => {
      if (fishing.phase === 'menu') {
        fishing.startGame();
        hud.showGameplay();
      }
      const f = fishAI.fishes.find((x) => x.species.id === 'dourado') ?? fishAI.fishes[0];
      if (f) {
        f.position.set(-2.5, -0.8, -14.5);
        f.state = 'fight';
        f.stamina = f.maxStamina * 0.65;
        fishing.hookedFish = f;
        fishing.phase = 'fighting';
        fishing.tension = 0.68;
        events.emit('splash', { position: new THREE.Vector3(-2.5, 0, -14.5), strength: 1.4, size: 'bigFish' });
      }
    },
    triggerDemoCatch: () => {
      if (fishing.phase === 'menu') {
        fishing.startGame();
        hud.showGameplay();
      }
      const f = fishAI.fishes.find((x) => x.species.id === 'dourado') ?? fishAI.fishes[0];
      if (f) {
        events.emit('fishCaught', {
          record: {
            id: 'demo_catch',
            speciesId: f.species.id,
            speciesName: f.species.name,
            scientificName: f.species.scientificName,
            weightKg: 11.45,
            lengthCm: 86,
            rarity: 'trofeu',
            xpEarned: 420,
            coinsEarned: 340,
            isNewRecord: true,
            lureId: fishing.currentLure.id,
            timePreset: skyWeather.timePreset,
            weatherPreset: skyWeather.weatherPreset,
            timestamp: Date.now(),
          },
        });
      }
    },
    getDiagnostics: () => ({
      ...engine.getDiagnostics(post.enabled),
      phase: fishing.phase,
      time: skyWeather.timePreset,
      weather: skyWeather.weatherPreset,
    }),
  };

  // === MAIN FIXED-SAFE ANIMATION LOOP ===
  let lastNow = performance.now();

  function frame(now: number): void {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    elapsed += dt;
    engine.recordFrame(dt);

    const state = input.poll();

    if (state.toggleJournal) {
      if (journalModal.isOpen()) {
        journalModal.close();
      } else if (!trophyModal.isOpen() && fishing.phase !== 'menu') {
        input.modalOpen = true;
        journalModal.open(fishing.progress);
      }
    }

    if (state.toggleCamera && !input.modalOpen) {
      toggleCamera();
    }

    // Automatically exit underwater camera when lure returns to pier
    if (
      cameraMode === 'underwater' &&
      fishing.phase !== 'retrieving' &&
      fishing.phase !== 'bite' &&
      fishing.phase !== 'fighting'
    ) {
      cameraMode = 'pier';
      hud.setCameraMode('pier');
    }

    // 1. Update Fishing Simulation & Fish AI
    fishing.update({
      dt,
      elapsed,
      input: state,
      rodTipWorld: rodAndReel.rodTipWorld,
      waveScale: skyWeather.curWeather.waveScale,
      timePreset: skyWeather.timePreset,
      weatherPreset: skyWeather.weatherPreset,
      onCastWhip: () => rodAndReel.triggerCastWhip(),
      onLureChanged: (lure) => {
        rodAndReel.setLureVisual(lure);
        hud.setActiveLure(lure);
      },
    });

    // 2. Update Camera Rig (Menu cinematic glide | First-Person Pier | Underwater Lure Cam)
    const isUnderwater = cameraMode === 'underwater';
    underwaterBlend += ((isUnderwater ? 1 : 0) - underwaterBlend) * Math.min(1, dt * 6);
    uwTintEl.classList.toggle('active', underwaterBlend > 0.35);

    if (fishing.phase === 'menu') {
      // Majestic slow sweeping dolly over the misty mountain lake showing sky, valley peaks & pier
      const sway = Math.sin(elapsed * 0.14);
      camTargetPos.set(sway * 4.2, 2.55 + Math.sin(elapsed * 0.22) * 0.18, 3.8);
      camTargetLook.set(sway * -2.8, 3.4, -36);
    } else if (isUnderwater) {
      // Smooth underwater camera trailing behind the lure / fighting fish!
      const focus = fishing.hookedFish ? fishing.hookedFish.position : fishing.lurePos;
      camTargetPos.set(
        focus.x + Math.sin(elapsed * 0.35) * 1.4,
        Math.min(-0.45, focus.y + 0.38),
        focus.z + 2.85,
      );
      camTargetLook.copy(focus);
    } else {
      // First-person angler standing at pier tip framing sky, valley peaks, lake & rod
      const lookYaw = state.aimX * 7.2;
      const lookPitch = -state.aimY * 2.4;
      camTargetPos.set(state.aimX * 0.18, 2.25, 1.85);

      if (fishing.phase === 'fighting' && fishing.hookedFish) {
        camTargetLook.set(
          fishing.hookedFish.position.x * 0.65 + lookYaw * 0.35,
          Math.max(0.2, fishing.hookedFish.position.y * 0.45 + 0.8),
          fishing.hookedFish.position.z * 0.85,
        );
      } else {
        camTargetLook.set(lookYaw, 1.85 + lookPitch, -28);
      }
    }

    const camSmooth = Math.min(1, dt * (isUnderwater ? 5.5 : 6.5));
    engine.camera.position.lerp(camTargetPos, camSmooth);
    camCurLook.lerp(camTargetLook, camSmooth);

    // Apply kinesthetic tension/jump micro-shake & FOV punch
    if (fishing.cameraShake > 0.005) {
      const s = fishing.cameraShake * 0.06;
      engine.camera.position.x += Math.sin(elapsed * 58) * s;
      engine.camera.position.y += Math.cos(elapsed * 64) * s * 0.8;
    }

    const desiredFov = (isUnderwater ? 58 : 52) + fishing.fovPunch * 4.5;
    if (Math.abs(engine.camera.fov - desiredFov) > 0.05) {
      engine.camera.fov += (desiredFov - engine.camera.fov) * Math.min(1, dt * 8);
      engine.camera.updateProjectionMatrix();
    }
    engine.camera.lookAt(camCurLook);

    // 3. Update Rod, Reel, Catenary Line & Lure Mesh
    rodAndReel.lureGroup.position.copy(fishing.lurePos);
    rodAndReel.lureGroup.visible = fishing.phase !== 'fighting' && fishing.phase !== 'menu';
    rodAndReel.lureGroup.rotation.y = Math.atan2(-fishing.lurePos.x, -fishing.lurePos.z);

    rodAndReel.update({
      dt,
      elapsed,
      tension01: fishing.tension,
      castCharge01: fishing.phase === 'charging' ? fishing.castPower : 0,
      rodSteer: state.rodSteer,
      pumpAmount: fishing.rodPump,
      reelSpeed: fishing.reelSpeed,
      lureWorldPos: fishing.lurePos,
      lineVisible: fishing.phase !== 'menu' && fishing.phase !== 'caught',
      rodVisible: !isUnderwater && fishing.phase !== 'menu',
    });

    // 4. Update Environment, Water Shader, Terrain Caustics, Props, Vegetation & VFX
    skyWeather.update(dt, elapsed, engine.camera, isUnderwater);

    terrain.update(
      elapsed,
      skyWeather.sunDirection,
      skyWeather.currentSunIntensity,
      skyWeather.curWeather.wetness,
    );

    water.update({
      elapsed,
      waveScale: skyWeather.curWeather.waveScale,
      sunDir: skyWeather.sunDirection,
      sunColor: skyWeather.sunLight.color,
      sunIntensity: skyWeather.currentSunIntensity,
      skyHorizon: skyWeather.currentSkyHorizon,
      skyZenith: skyWeather.currentSkyZenith,
      fogColor: skyWeather.currentFogColor,
      fogDensity: skyWeather.currentFogDensity,
      rainIntensity: skyWeather.curWeather.rainDensity,
    });

    pierProps.update(
      elapsed,
      skyWeather.curWeather.waveScale,
      skyWeather.currentLanternGlow,
      skyWeather.curWeather.wetness,
    );

    vegetation.update(
      elapsed,
      skyWeather.curWeather.windStrength,
      skyWeather.curWeather.waveScale,
      skyWeather.sunDirection,
      skyWeather.sunLight.color,
    );

    vfx.update(dt, elapsed, isUnderwater, skyWeather.currentLanternGlow);

    // 5. Update Procedural Audio & HUD
    audio.update({
      dt,
      windStrength: skyWeather.curWeather.windStrength,
      rainDensity: skyWeather.curWeather.rainDensity,
      reelSpeed: fishing.reelSpeed,
      dragSlipSpeed: fishing.dragSlipSpeed,
      isUnderwater,
      isNight: skyWeather.timePreset === 'night',
    });

    hud.update({
      phase: fishing.phase,
      progress: fishing.progress,
      castPower: fishing.castPower,
      tension: fishing.tension,
      dragSetting: fishing.dragSetting,
      lineLength: fishing.lineLength,
      lureDepth: fishing.lureDepth,
      hookedFishName: fishing.hookedFish
        ? `${fishing.hookedFish.species.name} (${fishing.hookedFish.weightKg.toFixed(1)} kg)`
        : null,
      hookedFishStamina01: fishing.hookedFish
        ? fishing.hookedFish.stamina / Math.max(1, fishing.hookedFish.maxStamina)
        : 0,
      lureName: fishing.currentLure.name,
    });

    // 6. Real-Time Planar Water Reflection Pass (desktop Ultra & High above water)
    const enablePlanarReflect = !isUnderwater && engine.quality !== 'medium';
    water.renderReflection(
      engine.renderer,
      engine.scene,
      engine.camera,
      [rodAndReel.rodRoot, rodAndReel.fishingLine],
      enablePlanarReflect,
    );

    // 7. Render via HalfFloatType HDR Selective Bloom + Filmic Grading Composer
    post.setUnderwater(underwaterBlend);
    post.setImpactPulse(fishing.impactPulse);
    post.render(elapsed);
  }

  requestAnimationFrame(frame);
}

bootstrap();
