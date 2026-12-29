import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { InputManager } from './engine/InputManager';
import { CameraRig, LockableTarget } from './engine/CameraRig';
import { AshenSanctumWorld } from './world/AshenSanctumWorld';
import { DamageOutcome, FatChongPlayer } from './entities/FatChongPlayer';
import { EnemyVariant, HollowEnemy } from './entities/HollowEnemy';
import { BossGundyr } from './entities/BossGundyr';
import { VfxSystem } from './vfx/VfxSystem';
import { SoundEngine } from './audio/SoundEngine';
import { HudController } from './ui/HudController';
import { SanctuaryMenu } from './ui/SanctuaryMenu';
import { ProjectileSystem } from './combat/ProjectileSystem';
import { PlayerProgression } from './rpg/PlayerProgression';
import { getItemById, getShieldById, getWeaponById } from './rpg/GameData';

async function loadGltf(loader: GLTFLoader, url: string): Promise<THREE.Group> {
  const gltf = await loader.loadAsync(url);
  // Prevent HalfFloat GGX roughness^4 underflow NaN on Apple Silicon / Metal GPUs
  gltf.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (std && typeof std.roughness === 'number' && std.roughness < 0.08) {
        std.roughness = 0.08;
      }
    }
  });
  return gltf.scene;
}

/**
 * Generates a procedural Moonlit Gothic Cathedral HDR IBL environment map via PMREMGenerator.
 */
function buildGothicEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x141518);

  const eclipsePanel = new THREE.Mesh(
    new THREE.SphereGeometry(6.5, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.05, 1.55) }),
  );
  eclipsePanel.position.set(8, 20, -28);
  envScene.add(eclipsePanel);

  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 1.45, 0.45) });
  const emberL = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 2), emberMat);
  emberL.position.set(-16, 3, 6);
  envScene.add(emberL);
  const emberR = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 2), emberMat);
  emberR.position.set(16, 3, -6);
  envScene.add(emberR);

  const skyRing = new THREE.Mesh(
    new THREE.CylinderGeometry(28, 28, 12, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.36, 0.37, 0.40), side: THREE.BackSide }),
  );
  skyRing.position.y = 8;
  envScene.add(skyRing);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const startBtn = document.getElementById('btn-start') as HTMLButtonElement;
  const resetSaveBtn = document.getElementById('btn-reset-save') as HTMLButtonElement;
  const hud = new HudController();
  const sound = new SoundEngine();
  const progression = new PlayerProgression();

  // High-quality WebGL2 PBR Renderer
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.environment = buildGothicEnvironmentMap(renderer);
  scene.environmentIntensity = 0.82;

  const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 280);
  const cameraRig = new CameraRig(camera);
  const vfx = new VfxSystem(scene);
  const projectiles = new ProjectileSystem(scene, vfx);

  // Post-processing: RenderPass -> NaN Sanitizer -> Ember Bloom -> DS3 Filmic Grade -> ACES Output
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const sanitizePass = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      float clean(float x) {
        return (x >= 0.0 && x <= 16.0) ? x : (x > 16.0 ? 16.0 : 0.0);
      }
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        gl_FragColor = vec4(clean(c.r), clean(c.g), clean(c.b), 1.0);
      }
    `,
  });
  composer.addPass(sanitizePass);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.42,
    0.45,
    0.84,
  );
  composer.addPass(bloomPass);

  const ds3GradePass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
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
      uniform sampler2D tDiffuse;
      uniform float uTime;
      varying vec2 vUv;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        vec3 col = max(texture2D(tDiffuse, vUv).rgb, vec3(0.0));
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float warmth = clamp((col.r - col.b) * 2.2, 0.0, 1.0);
        float sat = mix(0.76, 1.08, warmth);
        col = mix(vec3(luma), col, sat);

        vec3 shadowTint = vec3(0.95, 0.98, 1.03);
        vec3 highTint = vec3(1.04, 1.00, 0.93);
        float hiWeight = smoothstep(0.18, 0.88, luma);
        col *= mix(shadowTint, highTint, hiWeight);

        vec2 centered = vUv - 0.5;
        float vig = smoothstep(0.92, 0.24, length(centered));
        col *= mix(0.68, 1.0, vig);

        float grain = (hash12(vUv * 512.0 + fract(uTime * 17.0)) - 0.5) * 0.016;
        col = max(col + vec3(grain), vec3(0.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  composer.addPass(ds3GradePass);
  composer.addPass(new OutputPass());

  let highQualityBloom = true;

  // Load all Blender-built PBR .glb models in parallel (reused for Area 2 variants & Boss 2!)
  const loader = new GLTFLoader();
  const [
    fatchongModel,
    boss1Model,
    boss2Model,
    hollowModelA,
    hollowModelB,
    sentinelModel,
    acolyteModel,
    bonfireModel,
  ] = await Promise.all([
    loadGltf(loader, './models/fatchong.glb?v=3'),
    loadGltf(loader, './models/boss_gundyr.glb?v=3'),
    loadGltf(loader, './models/boss_gundyr.glb?v=3'),
    loadGltf(loader, './models/hollow_soldier.glb?v=3'),
    loadGltf(loader, './models/hollow_soldier.glb?v=3'),
    loadGltf(loader, './models/hollow_soldier.glb?v=3'),
    loadGltf(loader, './models/hollow_soldier.glb?v=3'),
    loadGltf(loader, './models/bonfire.glb?v=3'),
  ]);

  // Build World (Area 1 + Area 2 Inner Sanctum + Bloodstain Beacon)
  const world = new AshenSanctumWorld(scene, bonfireModel);

  // State flags
  let gameStarted = false;
  let paused = true;
  let activeBossIndex: 0 | 1 | 2 = 0;
  let hitstopTimer = 0;
  let slowMoTimer = 0;
  let respawnTimer = -1;
  let bonfireParticleTimer = 0;
  let lockedTarget: LockableTarget | null = null;

  const spawnPoint = new THREE.Vector3(0, 0, 9.6);
  const bonfire1SpawnPoint = new THREE.Vector3(-0.4, 0, 2.8);
  const bonfire2SpawnPoint = new THREE.Vector3(0.2, 0, -69.2);

  // Forward declarations for circular callbacks
  const enemies: HollowEnemy[] = [];
  let boss1: BossGundyr;
  let boss2: BossGundyr;

  const tryExecuteRiposte = (): boolean => {
    // Check Bosses first, then regular enemies
    for (const b of [boss1, boss2]) {
      if (b && b.canBeRiposted(player.position)) {
        const critDmg = player.startRiposte(b.position);
        const res = b.receiveRiposte(critDmg);
        hitstopTimer = Math.max(hitstopTimer, 0.185);
        cameraRig.addShake(0.78);
        cameraRig.addImpactKick(5.2);
        hud.registerBossHit(res.dmg);
        hud.showCombatCallout('致命一擊！', `CRITICAL RIPOSTE · ${res.dmg} 傷害`, 'gold', 1500);
        return true;
      }
    }
    for (const e of enemies) {
      if (e.canBeRiposted(player.position)) {
        const critDmg = player.startRiposte(e.position);
        const res = e.receiveRiposte(critDmg);
        hitstopTimer = Math.max(hitstopTimer, 0.175);
        cameraRig.addShake(0.68);
        cameraRig.addImpactKick(4.8);
        if (res.killed) slowMoTimer = Math.max(slowMoTimer, 0.22);
        hud.showCombatCallout('致命一擊！', `CRITICAL RIPOSTE · ${res.dmg} 傷害`, 'gold', 1400);
        return true;
      }
    }
    return false;
  };

  // Player: FatChong with full Elden Ring RPG & Combat System!
  const player = new FatChongPlayer(
    fatchongModel,
    progression,
    vfx,
    sound,
    projectiles,
    {
      onDamageFlash: () => hud.triggerDamageFlash(),
      onShake: (trauma) => cameraRig.addShake(trauma),
      onCombatCallout: (title, sub, theme) => hud.showCombatCallout(title, sub, theme),
      onPerfectDodgeSlowMo: () => {
        slowMoTimer = Math.max(slowMoTimer, 0.24);
      },
      onTryRiposte: tryExecuteRiposte,
    },
  );
  scene.add(player.group);

  const syncHudEquipment = (): void => {
    const weapon = getWeaponById(progression.equippedWeaponId);
    const shield = getShieldById(progression.equippedShieldId);
    const item = getItemById(progression.quickConsumableId);
    hud.updateEquipmentHud({
      level: progression.level,
      weaponName: progression.getWeaponDisplayName(weapon.id),
      weaponKind: weapon.kind,
      weaponReqMet: player.derived.weaponReqMet,
      shieldName: shield.name,
      hasShield: shield.id !== 'none',
      itemId: progression.quickConsumableId,
      itemName: item?.name ?? '餘燼松脂',
      itemCount: progression.getItemCount(progression.quickConsumableId),
      loadTier: player.derived.loadTier,
      bloodstainSouls: progression.bloodstain?.amount ?? 0,
    });
  };

  const onPlayerHit = (dmg: number, fromPos: THREE.Vector3, heavy: boolean): DamageOutcome => {
    const outcome = player.takeDamage(dmg, fromPos, heavy);
    if (outcome.kind === 'perfectGuard') {
      hitstopTimer = Math.max(hitstopTimer, 0.105);
      cameraRig.addImpactKick(2.8);
    }
    if (outcome.kind === 'hit' || outcome.kind === 'blocked') {
      if (player.state === 'dead' && respawnTimer < 0) {
        // Drop Ember Souls bloodstain at exact death location!
        const dropped = progression.dropBloodstain(player.position.x, player.position.z);
        world.setBloodstain(dropped ? { x: dropped.x, z: dropped.z } : null);
        syncHudEquipment();
        sound.playCeremonyBell('died');
        hud.showBanner(
          'died',
          'YOU DIED',
          dropped ? `失落了 ${dropped.amount.toLocaleString('en-US')} 餘燼之魂 · 返回死亡處可拾回` : '灰燼消散於古森之中',
          2800,
        );
        lockedTarget = null;
        respawnTimer = 3.1;
      }
    }
    return outcome;
  };

  const onEnemyStanceBreak = (label: string) => {
    hitstopTimer = Math.max(hitstopTimer, 0.14);
    cameraRig.addImpactKick(4.2);
    hud.showCombatCallout('敵人失衡！', `${label} 架勢崩潰 · 靠近按左鍵／E 處決！`, 'gold', 1750);
  };

  // Spawn Area 1 Hollows + Area 2 Sentinel Knight & Cinder Acolyte
  const enemyConfigs: { id: string; variant: EnemyVariant; model: THREE.Group; pos: THREE.Vector3 }[] = [
    { id: 'hollow_0', variant: 'hollow', model: hollowModelA, pos: new THREE.Vector3(-1.8, 0, -9.2) },
    { id: 'hollow_1', variant: 'hollow', model: hollowModelB, pos: new THREE.Vector3(2.1, 0, -17.5) },
    { id: 'sentinel_0', variant: 'sentinel', model: sentinelModel, pos: new THREE.Vector3(-1.6, 0, -76.5) },
    { id: 'acolyte_0', variant: 'acolyte', model: acolyteModel, pos: new THREE.Vector3(2.2, 0, -83.5) },
  ];

  for (const cfg of enemyConfigs) {
    const enemy = new HollowEnemy(
      cfg.id,
      cfg.variant,
      cfg.model,
      cfg.pos,
      vfx,
      sound,
      projectiles,
      (souls, dropItemId) => {
        progression.souls += souls;
        if (dropItemId && Math.random() < 0.65) {
          progression.addItem(dropItemId, 1);
          const itemDef = getItemById(dropItemId);
          if (itemDef) {
            hud.showCombatCallout('戰利品獲得', `拾獲 ${itemDef.name} ×1`, 'gold', 1500);
          }
        }
        progression.save();
        syncHudEquipment();
      },
      onPlayerHit,
      onEnemyStanceBreak,
    );
    enemies.push(enemy);
    scene.add(enemy.group);
  }

  // Boss 1: Ash Judge Gundyr
  boss1 = new BossGundyr(
    'gundyr',
    boss1Model,
    world.bossSpawnPos,
    vfx,
    sound,
    projectiles,
    () => {
      world.setBossPhase2Atmosphere(true, false);
      bloomPass.strength = 0.62;
      hud.showBanner('bonfire', 'ASH AWAKENED', '古達釋放體內餘燼黑霧', 2100);
    },
    (souls, bonus) => {
      progression.souls += souls;
      progression.defeatedBosses.add('boss_gundyr');
      if (bonus) progression.addItem(bonus.id, bonus.qty);
      progression.save();
      activeBossIndex = 0;
      world.fogGateCleared = true;
      world.setBossPhase2Atmosphere(false);
      bloomPass.strength = 0.46;
      slowMoTimer = 1.15;
      lockedTarget = null;
      syncHudEquipment();
      hud.showBanner('victory', boss1.victoryTitle, boss1.victorySub, 4000);
    },
    onPlayerHit,
    (trauma) => cameraRig.addShake(trauma),
    onEnemyStanceBreak,
  );
  scene.add(boss1.group);

  // Boss 2: Pale Moon Lord of Cinder (Area 2 Inner Sanctum)
  boss2 = new BossGundyr(
    'palemoon',
    boss2Model,
    world.boss2SpawnPos,
    vfx,
    sound,
    projectiles,
    () => {
      world.setBossPhase2Atmosphere(true, true);
      bloomPass.strength = 0.66;
      hud.showBanner('bonfire', 'PALE MOON AWAKENED', '深淵騎士解放蒼月劍氣！', 2200);
    },
    (souls, bonus) => {
      progression.souls += souls;
      progression.defeatedBosses.add('boss_palemoon');
      if (bonus) progression.addItem(bonus.id, bonus.qty);
      progression.save();
      activeBossIndex = 0;
      world.fogGate2Cleared = true;
      world.setBossPhase2Atmosphere(false);
      bloomPass.strength = 0.46;
      slowMoTimer = 1.25;
      lockedTarget = null;
      syncHudEquipment();
      hud.showBanner('victory', boss2.victoryTitle, boss2.victorySub, 4200);
    },
    onPlayerHit,
    (trauma) => cameraRig.addShake(trauma),
    onEnemyStanceBreak,
  );
  scene.add(boss2.group);

  const resetEnemiesAndLivingBosses = (): void => {
    projectiles.clearAll();
    enemies.forEach((e) => e.reset());
    if (boss1.isAlive()) boss1.reset();
    if (boss2.isAlive()) boss2.reset();
    activeBossIndex = 0;
    world.setBossPhase2Atmosphere(false);
    bloomPass.strength = 0.46;
  };

  const getRespawnPoint = (): THREE.Vector3 => {
    if (progression.lastBonfireId === 'bonfire2' && world.bonfire2Lit) return bonfire2SpawnPoint;
    if (world.bonfireLit) return bonfire1SpawnPoint;
    return spawnPoint;
  };

  // Restore persisted Phase 3 world state from localStorage!
  const applyLoadedWorldState = (): void => {
    world.bonfireLit = progression.litBonfires.has('bonfire1');
    world.bonfire2Lit = progression.litBonfires.has('bonfire2');
    world.fogGateCleared = progression.defeatedBosses.has('boss_gundyr');
    world.fogGate2Cleared = progression.defeatedBosses.has('boss_palemoon');
    if (world.fogGateCleared) boss1.markAlreadyDefeated();
    else boss1.reset();
    if (world.fogGate2Cleared) boss2.markAlreadyDefeated();
    else boss2.reset();
    world.setBloodstain(progression.bloodstain ? { x: progression.bloodstain.x, z: progression.bloodstain.z } : null);
    player.respawnAt(getRespawnPoint());
    cameraRig.yaw = 0;
    cameraRig.snapTo(player.position);
    syncHudEquipment();
  };
  applyLoadedWorldState();

  // Elden Ring Sanctuary / Bonfire Native Modal Menu
  const sanctuaryMenu = new SanctuaryMenu(progression, {
    onStateChanged: () => {
      player.syncFromProgression(false);
      syncHudEquipment();
    },
    onRestAtBonfire: () => {
      sound.playEstusDrink();
      player.restAtBonfire();
      resetEnemiesAndLivingBosses();
      syncHudEquipment();
    },
    onFastTravel: (bonfireId) => {
      progression.lastBonfireId = bonfireId;
      progression.save();
      const dest = bonfireId === 'bonfire2' ? bonfire2SpawnPoint : bonfire1SpawnPoint;
      player.respawnAt(dest);
      cameraRig.yaw = 0;
      cameraRig.snapTo(player.position);
      resetEnemiesAndLivingBosses();
      sound.playCeremonyBell('bonfire');
      vfx.spawnBonfireBurst(dest);
      hud.showBanner(
        'bonfire',
        'WARPED TO GRACE',
        bonfireId === 'bonfire2' ? '已傳送至深殿前廳篝火' : '已傳送至灰燼沙浴篝火',
        2000,
      );
      syncHudEquipment();
    },
    onPlayConfirm: () => sound.playEstusDrink(),
    onPlayAnvil: () => sound.playSmithingAnvil(),
    onClose: () => {
      if (gameStarted && !paused) {
        input.active = true;
        input.clearBuffers();
      }
      syncHudEquipment();
    },
  });

  const openSanctuaryMenu = (mode: 'bonfire' | 'equipment') => {
    input.active = false;
    input.clearBuffers();
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    sanctuaryMenu.open(mode);
  };

  // Input Manager
  const input = new InputManager(canvas, {
    onToggleControls: () => hud.toggleControlsPanel(),
    onToggleGraphics: () => {
      highQualityBloom = !highQualityBloom;
      renderer.setPixelRatio(highQualityBloom ? Math.min(window.devicePixelRatio, 2) : 1);
      hud.showBanner(
        'bonfire',
        highQualityBloom ? 'ULTRA QUALITY' : 'PERFORMANCE MODE',
        highQualityBloom ? '高畫質 PBR 光影 + DS3 電影濾鏡已開啟' : '效能模式已開啟（關閉後處理濾鏡）',
        1400,
      );
    },
    onToggleOutfit: () => {
      const equipped = player.toggleOutfit();
      syncHudEquipment();
      hud.showBanner(
        'bonfire',
        equipped ? 'ASHEN KNIGHT ATTIRE' : 'CLASSIC FATCHONG',
        equipped ? '已裝備灰燼騎士披風與肩甲（按 C 隨時切換）' : '已切換回原裝裸毛 FatChong（按 C 隨時切換）',
        1500,
      );
    },
    onOpenMenu: () => {
      if (!gameStarted || paused) return;
      if (sanctuaryMenu.isOpen()) {
        sanctuaryMenu.close();
      } else {
        openSanctuaryMenu('equipment');
      }
    },
    onPause: () => {
      if (!gameStarted || sanctuaryMenu.isOpen()) return;
      paused = !paused;
      input.active = !paused;
      hud.showTitle(paused);
      if (paused && document.pointerLockElement) {
        document.exitPointerLock();
      }
    },
  });

  startBtn.addEventListener('click', () => {
    sound.unlock();
    gameStarted = true;
    paused = false;
    input.active = true;
    hud.showTitle(false);
    input.requestPointerLock();
    syncHudEquipment();
  });

  resetSaveBtn.addEventListener('click', () => {
    progression.resetSave();
    applyLoadedWorldState();
    enemies.forEach((e) => e.reset());
    projectiles.clearAll();
    hud.showBanner('bonfire', 'SAVE RESET', '存檔已重設，重新踏上傳火之路', 1800);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    bloomPass.setSize(window.innerWidth, window.innerHeight);
  });

  const renderFrame = (elapsed = 0): void => {
    if (highQualityBloom) {
      ds3GradePass.uniforms.uTime.value = elapsed;
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  // Lock-on Target Finder
  const toggleLockOn = (): void => {
    if (lockedTarget) {
      lockedTarget = null;
      return;
    }
    const candidates: LockableTarget[] = [...enemies.filter((e) => e.isAlive())];
    if (boss1.isAlive() && (boss1.engaged || player.position.z < -25)) {
      candidates.push(boss1);
    }
    if (boss2.isAlive() && (boss2.engaged || player.position.z < -91)) {
      candidates.push(boss2);
    }
    let best: LockableTarget | null = null;
    let bestDist = 24;
    const tmp = new THREE.Vector3();
    for (const c of candidates) {
      const d = c.getPosition(tmp).distanceTo(player.position);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    lockedTarget = best;
  };

  const performRespawn = (): void => {
    respawnTimer = -1;
    resetEnemiesAndLivingBosses();
    player.respawnAt(getRespawnPoint());
    cameraRig.yaw = 0;
    cameraRig.snapTo(player.position);
    input.clearBuffers();
    syncHudEquipment();
  };

  // World Interactions (Riposte Prompt, Bloodstain Retrieval, Bonfire 1 & 2, Fog Gates 1 & 2)
  const checkInteractions = (): void => {
    // 1. Stance-broken enemy or boss riposte prompt!
    const riposteBoss = [boss1, boss2].find((b) => b.canBeRiposted(player.position));
    const riposteEnemy = enemies.find((e) => e.canBeRiposted(player.position));
    if (riposteBoss || riposteEnemy) {
      hud.updateInteractPrompt('致命一擊・失衡處決！', 'LMB / E');
      if (input.consumeAction('interact')) {
        tryExecuteRiposte();
      }
      return;
    }

    // 2. Dropped Bloodstain Retrieval (跑屍撿魂)
    if (progression.bloodstain) {
      const bDist = Math.hypot(
        player.position.x - progression.bloodstain.x,
        player.position.z - progression.bloodstain.z,
      );
      if (bDist < 2.8) {
        hud.updateInteractPrompt(`拾回失落的餘燼之魂 (+${progression.bloodstain.amount.toLocaleString('en-US')})`, 'E');
        if (input.consumeAction('interact')) {
          const recovered = progression.retrieveBloodstain();
          world.setBloodstain(null);
          sound.playCeremonyBell('bonfire');
          vfx.spawnBonfireBurst(player.position);
          hud.showBanner('bonfire', 'SOULS RETRIEVED', `已拾回 ${recovered.toLocaleString('en-US')} 餘燼之魂`, 2200);
          syncHudEquipment();
        }
        return;
      }
    }

    // 3. Bonfire 1 (Area 1)
    if (activeBossIndex === 0 && player.position.distanceTo(world.bonfirePos) < 3.1) {
      hud.updateInteractPrompt(
        world.bonfireLit ? '於灰燼沙浴篝火休息（升級／裝備／鍛造／商店）' : '點燃灰燼沙浴篝火',
        'E',
      );
      if (input.consumeAction('interact')) {
        if (!world.bonfireLit) {
          world.lightBonfire();
          progression.litBonfires.add('bonfire1');
          progression.lastBonfireId = 'bonfire1';
          progression.save();
          sound.playCeremonyBell('bonfire');
          vfx.spawnBonfireBurst(world.bonfirePos);
          hud.showBanner('bonfire', 'BONFIRE LIT', '灰燼沙浴篝火已點燃 · 再次按 E 開啟升級與商店', 2600);
          player.restAtBonfire();
          resetEnemiesAndLivingBosses();
        } else {
          progression.lastBonfireId = 'bonfire1';
          progression.save();
          player.restAtBonfire();
          resetEnemiesAndLivingBosses();
          sound.playEstusDrink();
          vfx.spawnBonfireBurst(world.bonfirePos);
          openSanctuaryMenu('bonfire');
        }
        syncHudEquipment();
      }
      return;
    }

    // 4. Bonfire 2 (Area 2 Inner Sanctum)
    if (activeBossIndex === 0 && player.position.distanceTo(world.bonfire2Pos) < 3.1) {
      hud.updateInteractPrompt(
        world.bonfire2Lit ? '於深殿前廳篝火休息（升級／鍛造／商店／傳送）' : '點燃深殿前廳篝火',
        'E',
      );
      if (input.consumeAction('interact')) {
        if (!world.bonfire2Lit) {
          world.lightBonfire2();
          progression.litBonfires.add('bonfire2');
          progression.lastBonfireId = 'bonfire2';
          progression.save();
          sound.playCeremonyBell('bonfire');
          vfx.spawnBonfireBurst(world.bonfire2Pos);
          hud.showBanner('bonfire', 'BONFIRE LIT', '深殿前廳篝火已點燃 · 已解鎖雙篝火傳送', 2600);
          player.restAtBonfire();
          resetEnemiesAndLivingBosses();
        } else {
          progression.lastBonfireId = 'bonfire2';
          progression.save();
          player.restAtBonfire();
          resetEnemiesAndLivingBosses();
          sound.playEstusDrink();
          vfx.spawnBonfireBurst(world.bonfire2Pos);
          openSanctuaryMenu('bonfire');
        }
        syncHudEquipment();
      }
      return;
    }

    // 5. Fog Gate 1 -> Boss 1 Gundyr
    if (!world.fogGateCleared && activeBossIndex === 0 && player.position.z > -25.4 && player.position.distanceTo(world.fogGatePos) < 3.8) {
      hud.updateInteractPrompt('穿過霧門（挑戰：灰燼審判者・腐鎧古達）', 'E');
      if (input.consumeAction('interact')) {
        player.position.set(0, 0, -28.4);
        player.facingYaw = Math.PI;
        activeBossIndex = 1;
        boss1.engage();
        sound.playEmberBlast();
        vfx.spawnShockwave(world.fogGatePos, 5.0, 0xdbe2ee, 0.6);
      }
      return;
    }

    // 6. Fog Gate 2 -> Boss 2 Pale Moon Lord of Cinder
    if (!world.fogGate2Cleared && activeBossIndex === 0 && player.position.z > -91.8 && player.position.distanceTo(world.fogGate2Pos) < 3.8) {
      hud.updateInteractPrompt('穿過蒼月霧門（挑戰：蒼月薪王・深淵騎士阿爾托）', 'E');
      if (input.consumeAction('interact')) {
        player.position.set(0, 0, -94.6);
        player.facingYaw = Math.PI;
        activeBossIndex = 2;
        boss2.engage();
        sound.playEmberBlast();
        vfx.spawnShockwave(world.fogGate2Pos, 5.4, 0x6ad8ff, 0.65);
      }
      return;
    }

    hud.updateInteractPrompt(null);
  };

  // Update & collide projectiles with enemies, bosses, and player
  const updateProjectiles = (dt: number): void => {
    projectiles.update(dt);
    for (let i = projectiles.projectiles.length - 1; i >= 0; i--) {
      const p = projectiles.projectiles[i];
      if (p.owner === 'player') {
        let hitSomething = false;
        for (const e of enemies) {
          if (!e.isAlive()) continue;
          const dist = Math.hypot(e.position.x - p.pos.x, e.position.z - p.pos.z);
          if (dist <= e.radius + p.radius) {
            const res = e.takeDirectHit(p.damage, p.stanceDamage, p.heavy, p.pos);
            if (res.hit) {
              hitstopTimer = Math.max(hitstopTimer, res.killed ? 0.11 : 0.055);
              cameraRig.addShake(p.heavy ? 0.34 : 0.18);
            }
            hitSomething = true;
            break;
          }
        }
        if (!hitSomething) {
          for (const b of [boss1, boss2]) {
            if (!b.isAlive()) continue;
            const dist = Math.hypot(b.position.x - p.pos.x, b.position.z - p.pos.z);
            if (dist <= b.radius + p.radius) {
              const res = b.takeDirectHit(p.damage, p.stanceDamage, p.heavy, p.pos);
              if (res.hit) {
                hud.registerBossHit(res.dmg);
                hitstopTimer = Math.max(hitstopTimer, res.poiseBroken ? 0.14 : 0.06);
                cameraRig.addShake(p.heavy ? 0.38 : 0.22);
              }
              hitSomething = true;
              break;
            }
          }
        }
        if (hitSomething) {
          projectiles.removeAt(i);
        }
      } else if (player.state !== 'dead') {
        const dist = Math.hypot(player.position.x - p.pos.x, player.position.z - p.pos.z);
        if (dist <= player.radius + p.radius) {
          const outcome = onPlayerHit(p.damage, p.pos, p.heavy);
          if (outcome.kind !== 'dodged' && outcome.kind !== 'perfectDodge') {
            projectiles.removeAt(i);
          }
        }
      }
    }
  };

  // Main Animation Loop
  let lastTime = performance.now();
  const tempLockPos = new THREE.Vector3();
  const tempBarPos = new THREE.Vector3();

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    const rawDt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const elapsed = now / 1000;

    // On title screen or while Sanctuary menu dialog is open: keep world alive, pause combat!
    if (paused || sanctuaryMenu.isOpen()) {
      if (paused) {
        const orbitA = Math.sin(elapsed * 0.30) * 0.52;
        camera.position.set(
          player.position.x + Math.sin(orbitA) * 3.4,
          player.position.y + 1.38,
          player.position.z - Math.cos(orbitA) * 3.4,
        );
        camera.lookAt(player.position.x, player.position.y + 0.72, player.position.z);
      }
      world.update(elapsed, activeBossIndex);
      vfx.update(rawDt, elapsed);
      renderFrame(elapsed);
      return;
    }

    if (hitstopTimer > 0) {
      hitstopTimer -= rawDt;
      cameraRig.updateHitstopShake(rawDt);
      renderFrame(elapsed);
      return;
    }

    let dt = rawDt;
    if (slowMoTimer > 0) {
      slowMoTimer -= rawDt;
      dt *= 0.32;
    }

    if (respawnTimer > 0) {
      respawnTimer -= rawDt;
      if (respawnTimer <= 0) {
        performRespawn();
      }
    }

    if (input.consumeAction('lockOn')) {
      toggleLockOn();
    }
    if (lockedTarget) {
      if (!lockedTarget.isAlive() || lockedTarget.getPosition(tempLockPos).distanceTo(player.position) > 28) {
        lockedTarget = null;
      }
    }

    const resolveCol = (pos: THREE.Vector3, r: number) => world.resolveCollision(pos, r, activeBossIndex);
    player.update(dt, elapsed, input, cameraRig, lockedTarget, resolveCol);

    if (activeBossIndex === 0 && boss1.isAlive() && player.position.z < -27.5 && player.position.z > -63.0) {
      activeBossIndex = 1;
      boss1.engage();
    }
    if (activeBossIndex === 0 && boss2.isAlive() && player.position.z < -93.5) {
      activeBossIndex = 2;
      boss2.engage();
    }

    checkInteractions();
    updateProjectiles(dt);

    // Update & Hit-Check Regular / Elite Enemies
    for (const enemy of enemies) {
      const hitRes = enemy.checkPlayerHit(player.hitbox);
      if (hitRes.hit) {
        if (hitRes.killed || hitRes.stanceBroken) {
          hitstopTimer = Math.max(hitstopTimer, 0.145);
          cameraRig.addShake(0.62);
          cameraRig.addImpactKick(4.2);
          if (hitRes.killed) slowMoTimer = Math.max(slowMoTimer, 0.16);
        } else {
          hitstopTimer = Math.max(hitstopTimer, player.hitbox.heavy ? 0.115 : 0.075);
          cameraRig.addShake(player.hitbox.heavy ? 0.48 : 0.26);
          cameraRig.addImpactKick(player.hitbox.heavy ? 3.2 : 1.7);
        }
      }
      enemy.update(dt, elapsed, player.position, player.state !== 'dead', resolveCol);

      if (enemy.isAlive() && (enemy.hp < enemy.maxHp || enemy.stanceDamage > 0)) {
        enemy.getPosition(tempBarPos).y += enemy.variant === 'sentinel' ? 2.85 : 2.35;
        const scr = cameraRig.projectToScreen(tempBarPos);
        hud.updateFloatingEnemyBar(
          enemy.id,
          scr.visible,
          scr.x,
          scr.y,
          enemy.hp / enemy.maxHp,
          enemy.getStanceRatio(),
          enemy.isStanceBroken(),
        );
      } else {
        hud.updateFloatingEnemyBar(enemy.id, false, 0, 0, 0);
      }
    }

    // Update & Hit-Check Both Bosses
    for (const b of [boss1, boss2]) {
      const bossHit = b.checkPlayerHit(player.hitbox);
      if (bossHit.hit) {
        if (bossHit.killed || bossHit.poiseBroken) {
          hitstopTimer = Math.max(hitstopTimer, 0.155);
          cameraRig.addShake(0.70);
          cameraRig.addImpactKick(4.6);
        } else {
          hitstopTimer = Math.max(hitstopTimer, player.hitbox.heavy ? 0.125 : 0.082);
          cameraRig.addShake(player.hitbox.heavy ? 0.54 : 0.30);
          cameraRig.addImpactKick(player.hitbox.heavy ? 3.6 : 1.9);
        }
        hud.registerBossHit(bossHit.dmg);
      }
      b.update(dt, elapsed, player.position, player.state !== 'dead', resolveCol);
    }

    bonfireParticleTimer += dt;
    if (bonfireParticleTimer >= (world.bonfireLit ? 0.08 : 0.28)) {
      bonfireParticleTimer = 0;
      vfx.spawnBonfireAmbient(world.bonfirePos);
      vfx.spawnBonfireAmbient(world.bonfire2Pos);
    }

    world.update(elapsed, activeBossIndex);
    vfx.update(dt, elapsed);
    const { dx, dy } = input.consumeMouseDelta();
    cameraRig.update(dt, player.position, dx, dy, lockedTarget);

    // Sync Live HUD Vitals, Active Buffs, Boss Stance Bar & Equipment
    hud.updateVitals(
      rawDt,
      player.hp,
      player.maxHp,
      player.fp,
      player.maxFp,
      player.stamina,
      player.maxStamina,
      player.flasks,
      player.maxFlasks,
      progression.souls,
    );
    syncHudEquipment();

    const activeBuffs: { label: string; cls: string }[] = [];
    if (player.guardCounterWindow > 0) activeBuffs.push({ label: '防禦反擊就緒 (RMB)', cls: '' });
    if (player.perfectDodgeBuffTimer > 0) activeBuffs.push({ label: `見切反擊 +25% (${Math.ceil(player.perfectDodgeBuffTimer)}s)`, cls: 'buff-cyan' });
    if (player.fireGreaseTimer > 0) activeBuffs.push({ label: `餘燼松脂 (${Math.ceil(player.fireGreaseTimer)}s)`, cls: '' });
    if (player.turtleNeckTimer > 0) activeBuffs.push({ label: `綠花草耐力 (${Math.ceil(player.turtleNeckTimer)}s)`, cls: '' });
    if (player.starBarrierTimer > 0) activeBuffs.push({ label: `星塵護體 (${Math.ceil(player.starBarrierTimer)}s)`, cls: 'buff-cyan' });
    if (!player.derived.weaponReqMet) activeBuffs.push({ label: '武器能力不足 (-45%)', cls: 'buff-crimson' });
    if (player.derived.loadTier === 'overloaded') activeBuffs.push({ label: '裝備超重！', cls: 'buff-crimson' });
    hud.updateActiveBuffs(activeBuffs);

    const activeBoss = activeBossIndex === 2 ? boss2 : activeBossIndex === 1 ? boss1 : null;
    if (activeBoss && activeBoss.isAlive()) {
      hud.updateBossBar(
        true,
        activeBoss.name,
        activeBoss.hp,
        activeBoss.maxHp,
        activeBoss.getStanceRatio(),
        activeBoss.isStanceBroken(),
      );
    } else {
      hud.updateBossBar(false, '', 0, 1);
    }

    if (lockedTarget && lockedTarget.isAlive()) {
      const scr = cameraRig.projectToScreen(lockedTarget.getLockPoint(tempLockPos));
      hud.updateLockOnReticle(scr);
    } else {
      hud.updateLockOnReticle(null);
    }

    renderFrame(elapsed);
  };

  requestAnimationFrame(tick);
}

void boot();
