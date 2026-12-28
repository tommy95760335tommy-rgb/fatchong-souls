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
import { FatChongPlayer } from './entities/FatChongPlayer';
import { HollowEnemy } from './entities/HollowEnemy';
import { BossGundyr } from './entities/BossGundyr';
import { VfxSystem } from './vfx/VfxSystem';
import { SoundEngine } from './audio/SoundEngine';
import { HudController } from './ui/HudController';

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
 * Gives metallic armor, forged blades, wet cobblestones, and FatChong's glossy eyes rich reflections!
 */
function buildGothicEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x141518);

  // Pale tarnished-gold Ashen Eclipse overhead panel
  const eclipsePanel = new THREE.Mesh(
    new THREE.SphereGeometry(6.5, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.05, 1.55) }),
  );
  eclipsePanel.position.set(8, 20, -28);
  envScene.add(eclipsePanel);

  // Warm bonfire / brazier ember bounce panels on lower flanks
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 1.45, 0.45) });
  const emberL = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 2), emberMat);
  emberL.position.set(-16, 3, 6);
  envScene.add(emberL);
  const emberR = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 2), emberMat);
  emberR.position.set(16, 3, -6);
  envScene.add(emberR);

  // Desaturated overcast ash-slate sky ring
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
  const hud = new HudController();
  const sound = new SoundEngine();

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

  const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 220);
  const cameraRig = new CameraRig(camera);
  const vfx = new VfxSystem(scene);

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
    0.42, // tasteful Dark Souls ember glow
    0.45, // soft smoky halo radius
    0.84, // only bright embers, eclipse corona, fire, and sword runes bloom
  );
  composer.addPass(bloomPass);

  // NaN-safe Dark Souls 3 Filmic Color Grading + Vignette + Subtle Film Grain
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

        // Preserve fiery orange/red ember saturation while desaturating cold/neutral midtones (DS3 look!)
        float warmth = clamp((col.r - col.b) * 2.2, 0.0, 1.0);
        float sat = mix(0.76, 1.08, warmth);
        col = mix(vec3(luma), col, sat);

        // Split-tone: cool ash-slate shadows, aged pale-ochre parchment highlights
        vec3 shadowTint = vec3(0.95, 0.98, 1.03);
        vec3 highTint = vec3(1.04, 1.00, 0.93);
        float hiWeight = smoothstep(0.18, 0.88, luma);
        col *= mix(shadowTint, highTint, hiWeight);

        // Subtle gothic edge vignette
        vec2 centered = vUv - 0.5;
        float vig = smoothstep(0.92, 0.24, length(centered));
        col *= mix(0.68, 1.0, vig);

        // Ultra-fine filmic grain
        float grain = (hash12(vUv * 512.0 + fract(uTime * 17.0)) - 0.5) * 0.016;
        col = max(col + vec3(grain), vec3(0.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  composer.addPass(ds3GradePass);
  composer.addPass(new OutputPass());

  let highQualityBloom = true;

  // Load all Blender-built PBR .glb models in parallel (v3: DS3 outfits & armor overhaul!)
  const loader = new GLTFLoader();
  const [fatchongModel, bossModel, hollowModelA, hollowModelB, bonfireModel] = await Promise.all([
    loadGltf(loader, './models/fatchong.glb?v=3'),
    loadGltf(loader, './models/boss_gundyr.glb?v=3'),
    loadGltf(loader, './models/hollow_soldier.glb?v=3'),
    loadGltf(loader, './models/hollow_soldier.glb?v=3'),
    loadGltf(loader, './models/bonfire.glb?v=3'),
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
      bloomPass.strength = 0.62;
      hud.showBanner('bonfire', 'ASH AWAKENED', '古達釋放體內餘燼黑霧', 2100);
    },
    (souls) => {
      player.souls += souls;
      bossFightActive = false;
      world.fogGateCleared = true;
      world.setBossPhase2Atmosphere(false);
      bloomPass.strength = 0.46;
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
      hud.showBanner(
        'bonfire',
        equipped ? 'ASHEN KNIGHT ATTIRE' : 'CLASSIC FATCHONG',
        equipped ? '已裝備灰燼騎士披風與肩甲（按 C 隨時切換）' : '已切換回原裝裸毛 FatChong（按 C 隨時切換）',
        1500,
      );
    },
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
    bloomPass.strength = 0.46;
    const dest = world.bonfireLit ? bonfireSpawnPoint : spawnPoint;
    player.respawnAt(dest);
    cameraRig.yaw = 0;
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
    const rawDt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const elapsed = now / 1000;

    // On title screen: slow majestic orbit showcasing FatChong with the moonlit gothic cathedral behind!
    if (paused) {
      const orbitA = Math.sin(elapsed * 0.30) * 0.52;
      camera.position.set(
        player.position.x + Math.sin(orbitA) * 3.4,
        player.position.y + 1.38,
        player.position.z - Math.cos(orbitA) * 3.4,
      );
      camera.lookAt(player.position.x, player.position.y + 0.72, player.position.z);
      world.update(elapsed, false);
      vfx.update(rawDt, elapsed);
      renderFrame(elapsed);
      return;
    }

    if (hitstopTimer > 0) {
      hitstopTimer -= rawDt;
      // Keep camera micro-shuddering & impact flash alive during the freeze frame!
      cameraRig.updateHitstopShake(rawDt);
      renderFrame(elapsed);
      return;
    }

    let dt = rawDt;
    if (slowMoTimer > 0) {
      slowMoTimer -= rawDt;
      dt *= 0.28;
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

    const resolveCol = (pos: THREE.Vector3, r: number) => world.resolveCollision(pos, r, bossFightActive);
    player.update(dt, elapsed, input, cameraRig, lockedTarget, resolveCol);

    if (!bossFightActive && boss.isAlive() && player.position.z < -27.5) {
      bossFightActive = true;
      boss.engage();
    }

    checkInteractions();

    for (const enemy of enemies) {
      const hitRes = enemy.checkPlayerHit(player.hitbox);
      if (hitRes.hit) {
        if (hitRes.killed) {
          hitstopTimer = Math.max(hitstopTimer, 0.145);
          cameraRig.addShake(0.62);
          cameraRig.addImpactKick(4.2);
          slowMoTimer = Math.max(slowMoTimer, 0.18);
        } else {
          hitstopTimer = Math.max(hitstopTimer, player.hitbox.heavy ? 0.120 : 0.080);
          cameraRig.addShake(player.hitbox.heavy ? 0.50 : 0.28);
          cameraRig.addImpactKick(player.hitbox.heavy ? 3.4 : 1.8);
        }
      }
      enemy.update(dt, elapsed, player.position, player.state !== 'dead', resolveCol);

      if (enemy.isAlive() && enemy.hp < enemy.maxHp) {
        enemy.getPosition(tempBarPos).y += 2.35;
        const scr = cameraRig.projectToScreen(tempBarPos);
        hud.updateFloatingEnemyBar(enemy.id, scr.visible, scr.x, scr.y, enemy.hp / enemy.maxHp);
      } else {
        hud.updateFloatingEnemyBar(enemy.id, false, 0, 0, 0);
      }
    }

    const bossHit = boss.checkPlayerHit(player.hitbox);
    if (bossHit.hit) {
      if (bossHit.killed || bossHit.poiseBroken) {
        hitstopTimer = Math.max(hitstopTimer, 0.155);
        cameraRig.addShake(0.70);
        cameraRig.addImpactKick(4.6);
      } else {
        hitstopTimer = Math.max(hitstopTimer, player.hitbox.heavy ? 0.130 : 0.085);
        cameraRig.addShake(player.hitbox.heavy ? 0.56 : 0.32);
        cameraRig.addImpactKick(player.hitbox.heavy ? 3.8 : 2.0);
      }
      hud.registerBossHit(bossHit.dmg);
    }
    boss.update(dt, elapsed, player.position, player.state !== 'dead', resolveCol);

    bonfireParticleTimer += dt;
    if (bonfireParticleTimer >= (world.bonfireLit ? 0.08 : 0.28)) {
      bonfireParticleTimer = 0;
      vfx.spawnBonfireAmbient(world.bonfirePos);
    }

    world.update(elapsed, bossFightActive);
    vfx.update(dt, elapsed);
    const { dx, dy } = input.consumeMouseDelta();
    cameraRig.update(dt, player.position, dx, dy, lockedTarget);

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

    renderFrame(elapsed);
  };

  requestAnimationFrame(tick);
}

void boot();
