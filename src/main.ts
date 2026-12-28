import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { InputManager } from './engine/InputManager';
import { CameraRig, LockableTarget } from './engine/CameraRig';
import { AshenSanctumWorld } from './world/AshenSanctumWorld';
import { FatChongPlayer } from './entities/FatChongPlayer';
import { HollowEnemy } from './entities/HollowEnemy';
import { BossGundyr } from './entities/BossGundyr';
import { VfxSystem } from './vfx/VfxSystem';
import { SoundEngine } from './audio/SoundEngine';
import { HudController } from './ui/HudController';

async function loadGltf(loader: GLTFLoader, url: string): Promise<THREE.Group> {
  const gltf = await loader.loadAsync(url);
  return gltf.scene;
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const startBtn = document.getElementById('btn-start') as HTMLButtonElement;
  const hud = new HudController();
  const sound = new SoundEngine();

  // Renderer
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.1, 180);
  const cameraRig = new CameraRig(camera);
  const vfx = new VfxSystem(scene);

  // Load all Blender-built .glb models in parallel
  const loader = new GLTFLoader();
  const [fatchongModel, bossModel, hollowModelA, hollowModelB, bonfireModel] = await Promise.all([
    loadGltf(loader, './models/fatchong.glb'),
    loadGltf(loader, './models/boss_gundyr.glb'),
    loadGltf(loader, './models/hollow_soldier.glb'),
    loadGltf(loader, './models/hollow_soldier.glb'),
    loadGltf(loader, './models/bonfire.glb'),
  ]);

  // Build World
  const world = new AshenSanctumWorld(scene, bonfireModel);

  // State flags
  let gameStarted = false;
  let paused = true;
  let bossFightActive = false;
  let hitstopTimer = 0;
  let slowMoTimer = 0;
  let respawnTimer = -1;
  let bonfireParticleTimer = 0;
  let lockedTarget: LockableTarget | null = null;

  const spawnPoint = new THREE.Vector3(0, 0, 9.6);
  const bonfireSpawnPoint = new THREE.Vector3(-0.4, 0, 2.8);

  // Player: FatChong wielding the Ironbound Applewood Greatsword!
  const player = new FatChongPlayer(
    fatchongModel,
    vfx,
    sound,
    () => hud.triggerDamageFlash(),
    (trauma) => cameraRig.addShake(trauma),
  );
  player.respawnAt(spawnPoint);
  scene.add(player.group);
  cameraRig.snapTo(player.position);

  // Enemies: 2 patrolling Withered Hollow Soldiers along the ruined gothic causeway
  const enemies: HollowEnemy[] = [];
  const onPlayerHit = (dmg: number, fromPos: THREE.Vector3, heavy: boolean) => {
    const took = player.takeDamage(dmg, fromPos, heavy);
    if (took && player.state === 'dead' && respawnTimer < 0) {
      sound.playCeremonyBell('died');
      hud.showBanner('died', 'YOU DIED', '灰燼消散於古森之中', 2800);
      lockedTarget = null;
      respawnTimer = 3.1;
    }
  };

  const hollowSpawns = [
    new THREE.Vector3(-1.8, 0, -9.2),
    new THREE.Vector3(2.1, 0, -17.5),
  ];
  [hollowModelA, hollowModelB].forEach((model, idx) => {
    const h = new HollowEnemy(
      `hollow_${idx}`,
      model,
      hollowSpawns[idx],
      vfx,
      sound,
      (souls) => {
        player.souls += souls;
      },
      onPlayerHit,
    );
    enemies.push(h);
    scene.add(h.group);
  });

  // Boss: Ash Judge Gundyr (2 Phases!)
  const boss = new BossGundyr(
    bossModel,
    world.bossSpawnPos,
    vfx,
    sound,
    () => {
      world.setBossPhase2Atmosphere(true);
      hud.showBanner('bonfire', 'ASH AWAKENED', '古達釋放體內餘燼黑霧', 2100);
    },
    (souls) => {
      player.souls += souls;
      bossFightActive = false;
      world.fogGateCleared = true;
      world.setBossPhase2Atmosphere(false);
      slowMoTimer = 1.15;
      lockedTarget = null;
      hud.showBanner('victory', 'HEIR OF ASH DESTROYED', '灰燼審判者已擊敗 · 獲得 3,000 餘燼之魂', 3800);
    },
    onPlayerHit,
    (trauma) => cameraRig.addShake(trauma),
  );
  scene.add(boss.group);

  // Input Manager
  const input = new InputManager(canvas, {
    onToggleControls: () => hud.toggleControlsPanel(),
    onPause: () => {
      if (!gameStarted) return;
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
  });

  // Resize Handler
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Lock-on Target Finder
  const toggleLockOn = (): void => {
    if (lockedTarget) {
      lockedTarget = null;
      return;
    }
    const candidates: LockableTarget[] = [...enemies.filter((e) => e.isAlive())];
    if (boss.isAlive() && (boss.engaged || player.position.z < -25)) {
      candidates.push(boss);
    }
    let best: LockableTarget | null = null;
    let bestDist = 22;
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

  // Respawn Helper
  const performRespawn = (): void => {
    respawnTimer = -1;
    bossFightActive = false;
    world.setBossPhase2Atmosphere(false);
    const dest = world.bonfireLit ? bonfireSpawnPoint : spawnPoint;
    player.respawnAt(dest);
    cameraRig.yaw = Math.PI;
    cameraRig.snapTo(player.position);
    enemies.forEach((e) => e.reset());
    if (boss.isAlive()) {
      boss.reset();
    }
    input.clearBuffers();
  };

  // World Interact Helper (Bonfire & Fog Gate)
  const checkInteractions = (): void => {
    const distBonfire = player.position.distanceTo(world.bonfirePos);
    const distFog = player.position.distanceTo(world.fogGatePos);

    if (distBonfire < 3.1 && !bossFightActive) {
      hud.updateInteractPrompt(world.bonfireLit ? '於灰燼沙浴篝火休息（回滿原素瓶）' : '點燃灰燼沙浴篝火');
      if (input.consumeAction('interact')) {
        if (!world.bonfireLit) {
          world.lightBonfire();
          sound.playCeremonyBell('bonfire');
          vfx.spawnBonfireBurst(world.bonfirePos);
          hud.showBanner('bonfire', 'BONFIRE LIT', '灰燼沙浴篝火已點燃', 2600);
        } else {
          sound.playEstusDrink();
          vfx.spawnBonfireBurst(world.bonfirePos);
          hud.showBanner('bonfire', 'RESTED AT BONFIRE', '體力與黃金提摩西原素瓶已回復', 1900);
        }
        player.restAtBonfire();
        enemies.forEach((e) => e.reset());
        if (boss.isAlive()) boss.reset();
      }
      return;
    }

    if (!world.fogGateCleared && !bossFightActive && player.position.z > -25.4 && distFog < 3.8) {
      hud.updateInteractPrompt('穿過霧門（挑戰：灰燼審判者・腐鎧古達）');
      if (input.consumeAction('interact')) {
        player.position.set(0, 0, -28.4);
        player.facingYaw = Math.PI;
        bossFightActive = true;
        boss.engage();
        sound.playEmberBlast();
        vfx.spawnShockwave(world.fogGatePos, 5.0, 0xdbe2ee, 0.6);
      }
      return;
    }

    hud.updateInteractPrompt(null);
  };

  // Main Animation Loop
  let lastTime = performance.now();
  const tempLockPos = new THREE.Vector3();
  const tempBarPos = new THREE.Vector3();

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    let rawDt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const elapsed = now / 1000;

    // On title screen: slow majestic orbit around FatChong standing at the Awakening Dais!
    if (paused) {
      const orbitA = Math.sin(elapsed * 0.32) * 0.65;
      camera.position.set(
        player.position.x + Math.sin(orbitA) * 3.8,
        player.position.y + 1.55,
        player.position.z - Math.cos(orbitA) * 3.8,
      );
      camera.lookAt(player.position.x, player.position.y + 0.72, player.position.z);
      world.update(elapsed, false);
      vfx.update(rawDt, elapsed);
      renderer.render(scene, camera);
      return;
    }

    // Hitstop freeze frame for juicy Souls melee feel
    if (hitstopTimer > 0) {
      hitstopTimer -= rawDt;
      renderer.render(scene, camera);
      return;
    }

    // Victory slow-mo
    let dt = rawDt;
    if (slowMoTimer > 0) {
      slowMoTimer -= rawDt;
      dt *= 0.28;
    }

    // Handle Death Respawn Countdown
    if (respawnTimer > 0) {
      respawnTimer -= rawDt;
      if (respawnTimer <= 0) {
        performRespawn();
      }
    }

    // Lock-on input & auto-release
    if (input.consumeAction('lockOn')) {
      toggleLockOn();
    }
    if (lockedTarget) {
      if (!lockedTarget.isAlive() || lockedTarget.getPosition(tempLockPos).distanceTo(player.position) > 28) {
        lockedTarget = null;
      }
    }

    // Update Player
    const resolveCol = (pos: THREE.Vector3, r: number) => world.resolveCollision(pos, r, bossFightActive);
    player.update(dt, elapsed, input, cameraRig, lockedTarget, resolveCol);

    // Trigger boss fight automatically if player somehow steps deep into arena
    if (!bossFightActive && boss.isAlive() && player.position.z < -27.5) {
      bossFightActive = true;
      boss.engage();
    }

    // Check Interactions
    checkInteractions();

    // Update Enemies & Player Hitboxes
    for (const enemy of enemies) {
      if (enemy.checkPlayerHit(player.hitbox)) {
        hitstopTimer = player.hitbox.heavy ? 0.055 : 0.036;
        cameraRig.addShake(player.hitbox.heavy ? 0.34 : 0.18);
      }
      enemy.update(dt, elapsed, player.position, player.state !== 'dead', resolveCol);

      // Floating HP bar for injured living hollows
      if (enemy.isAlive() && enemy.hp < enemy.maxHp) {
        enemy.getPosition(tempBarPos).y += 2.35;
        const scr = cameraRig.projectToScreen(tempBarPos);
        hud.updateFloatingEnemyBar(enemy.id, scr.visible, scr.x, scr.y, enemy.hp / enemy.maxHp);
      } else {
        hud.updateFloatingEnemyBar(enemy.id, false, 0, 0, 0);
      }
    }

    // Update Boss & Player Hitbox
    const bossHit = boss.checkPlayerHit(player.hitbox);
    if (bossHit.hit) {
      hitstopTimer = player.hitbox.heavy ? 0.065 : 0.042;
      cameraRig.addShake(player.hitbox.heavy ? 0.42 : 0.24);
      hud.registerBossHit(bossHit.dmg);
    }
    boss.update(dt, elapsed, player.position, player.state !== 'dead', resolveCol);

    // Bonfire ambient flame sparks
    bonfireParticleTimer += dt;
    if (bonfireParticleTimer >= (world.bonfireLit ? 0.09 : 0.32)) {
      bonfireParticleTimer = 0;
      vfx.spawnBonfireAmbient(world.bonfirePos);
    }

    // Update World, VFX, Camera
    world.update(elapsed, bossFightActive);
    vfx.update(dt, elapsed);
    const { dx, dy } = input.consumeMouseDelta();
    cameraRig.update(dt, player.position, dx, dy, lockedTarget);

    // Update HUD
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
      player.souls,
    );
    hud.updateBossBar(bossFightActive && boss.isAlive(), boss.name, boss.hp, boss.maxHp);

    if (lockedTarget && lockedTarget.isAlive()) {
      const scr = cameraRig.projectToScreen(lockedTarget.getLockPoint(tempLockPos));
      hud.updateLockOnReticle(scr);
    } else {
      hud.updateLockOnReticle(null);
    }

    renderer.render(scene, camera);
  };

  requestAnimationFrame(tick);
}

void boot();
