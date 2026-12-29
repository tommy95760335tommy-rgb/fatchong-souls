import * as THREE from 'three';

interface CylinderObstacle {
  x: number;
  z: number;
  r: number;
}

interface BrazierEntry {
  light?: THREE.PointLight;
  flameMat: THREE.ShaderMaterial;
  baseIntensity: number;
  phase: number;
  pos: THREE.Vector3;
}

interface BannerEntry {
  mesh: THREE.Mesh;
  baseRotX: number;
  phase: number;
}

export class AshenSanctumWorld {
  public readonly group = new THREE.Group();
  public readonly bonfirePos = new THREE.Vector3(-2.4, 0, 2.5);
  public readonly bonfire2Pos = new THREE.Vector3(2.4, 0, -69.5);
  public readonly fogGatePos = new THREE.Vector3(0, 0, -25.2);
  public readonly fogGate2Pos = new THREE.Vector3(0, 0, -91.5);
  public readonly bossSpawnPos = new THREE.Vector3(0, 0, -48.0);
  public readonly boss2SpawnPos = new THREE.Vector3(0, 0, -113.5);
  public readonly arenaCenter = new THREE.Vector3(0, 0, -45.0);
  public readonly arenaRadius = 18.2;
  public readonly arena2Center = new THREE.Vector3(0, 0, -110.0);
  public readonly arena2Radius = 17.6;

  public bonfireLit = false;
  public bonfire2Lit = false;
  public fogGateCleared = false;
  public fogGate2Cleared = false;

  private readonly obstacles: CylinderObstacle[] = [];
  private readonly bonfireLight: THREE.PointLight;
  private readonly bonfireFlameMesh: THREE.Mesh;
  private readonly bonfireFlameMat: THREE.ShaderMaterial;
  private readonly bonfire2Light: THREE.PointLight;
  private readonly bonfire2FlameMesh: THREE.Mesh;
  private readonly bonfire2FlameMat: THREE.ShaderMaterial;
  private readonly bossAmbientLight: THREE.PointLight;
  private readonly boss2AmbientLight: THREE.PointLight;
  private readonly fogWallMesh: THREE.Mesh;
  private readonly fogWallMat: THREE.ShaderMaterial;
  private readonly arena1ExitSealMesh: THREE.Mesh;
  private readonly fogWall2Mesh: THREE.Mesh;
  private readonly fogWall2Mat: THREE.ShaderMaterial;
  private readonly bloodstainGroup: THREE.Group;
  private readonly bloodstainCore: THREE.Mesh;
  private readonly bloodstainRing: THREE.Mesh;
  private readonly bloodstainLight: THREE.PointLight;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly groundMistMats: THREE.ShaderMaterial[] = [];
  private readonly godRayMats: THREE.ShaderMaterial[] = [];
  private readonly banners: BannerEntry[] = [];
  private readonly braziers: BrazierEntry[] = [];
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly darkStoneMat: THREE.MeshStandardMaterial;
  private readonly darkWoodMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly bannerMat: THREE.MeshStandardMaterial;
  private readonly sceneFog: THREE.FogExp2;

  constructor(scene: THREE.Scene, bonfireModel: THREE.Object3D) {
    // Authentic Dark Souls 3 Cemetery of Ash / High Wall overcast ash-slate fog
    scene.background = new THREE.Color(0x16171a);
    this.sceneFog = new THREE.FogExp2(0x1b1c1f, 0.016);
    scene.fog = this.sceneFog;

    // 1. Ashen Eclipse Overcast Gothic Sky Dome (shifts to Darksign Eclipse in Boss Phase 2!)
    this.skyMat = this.createGothicSkyMaterial();
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(195, 36, 26), this.skyMat);
    skyDome.position.set(0, -6, -55);
    this.group.add(skyDome);

    // 2. Dark Souls 3 Moody Atmospheric Lighting Rig:
    //    Bleak overcast silver-ash sky + warm tarnished eclipse key + subtle cool bounce
    const hemi = new THREE.HemisphereLight(0x9ca3ad, 0x2a231c, 0.84);
    scene.add(hemi);

    const eclipseKey = new THREE.DirectionalLight(0xdccbb2, 2.05);
    eclipseKey.position.set(16, 34, -52);
    eclipseKey.castShadow = true;
    eclipseKey.shadow.mapSize.set(2048, 2048);
    eclipseKey.shadow.camera.near = 2;
    eclipseKey.shadow.camera.far = 130;
    const d = 48;
    eclipseKey.shadow.camera.left = -d;
    eclipseKey.shadow.camera.right = d;
    eclipseKey.shadow.camera.top = d;
    eclipseKey.shadow.camera.bottom = -d;
    eclipseKey.shadow.bias = -0.0004;
    eclipseKey.shadow.normalBias = 0.03;
    scene.add(eclipseKey);

    // Subtle frontal warm-amber & ash fill so FatChong's fur & knight outfit read clearly
    const keyFill = new THREE.DirectionalLight(0xc9b49a, 0.62);
    keyFill.position.set(-14, 15, 28);
    scene.add(keyFill);

    // 3. Procedural PBR Weathered Ash-Ochre Limestone Cobblestones + Soot Mortar + Damp Puddles
    const floorMaps = this.createPbrCobblestoneMaps();
    const groundMat = new THREE.MeshStandardMaterial({
      map: floorMaps.albedo,
      normalMap: floorMaps.normal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: floorMaps.roughness,
      roughness: 0.90,
      metalness: 0.12,
    });

    // Procedural Weathered Lothric Ashlar Stone PBR (warm grey-ochre limestone + rain grime)
    const stoneMaps = this.createPbrStoneMaps();
    this.stoneMat = new THREE.MeshStandardMaterial({
      map: stoneMaps.albedo,
      normalMap: stoneMaps.normal,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughness: 0.86,
      metalness: 0.12,
    });
    this.darkStoneMat = new THREE.MeshStandardMaterial({
      color: 0x262524,
      normalMap: stoneMaps.normal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.92,
      metalness: 0.08,
    });
    this.darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x221b16,
      normalMap: stoneMaps.normal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.95,
      metalness: 0.04,
    });
    this.ironMat = new THREE.MeshStandardMaterial({
      color: 0x252629,
      roughness: 0.38,
      metalness: 0.88,
    });
    this.bannerMat = new THREE.MeshStandardMaterial({
      map: this.createLothricBannerTexture(),
      roughness: 0.92,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });

    // Main weathered stone terrace floor (covers Area 1 + Area 2 Inner Sanctum)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 260), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -64);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Stepped Stone Awakening Dais (z = +10) with carved ring border
    const daisBase = new THREE.Mesh(new THREE.CylinderGeometry(4.7, 5.2, 0.14, 24), this.stoneMat);
    daisBase.position.set(0, 0.07, 10);
    daisBase.receiveShadow = true;
    this.group.add(daisBase);
    const daisTop = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.15, 0.10, 24), this.stoneMat);
    daisTop.position.set(0, 0.16, 10);
    daisTop.receiveShadow = true;
    this.group.add(daisTop);

    // Ruined Lothric Gothic Causeway:
    // Fluted Columns, Flying Buttresses, Pointed Gothic Arches, Iron Fences & Tattered Banners!
    const causewayZs = [11, 4.5, -2.0, -8.5, -15.0, -21.5];
    for (let idx = 0; idx < causewayZs.length; idx++) {
      const z = causewayZs[idx];
      for (const side of [-1, 1]) {
        const px = side * 6.4;
        const height = 5.6 + ((idx * 3 + (side > 0 ? 1 : 0)) % 3) * 0.95;
        this.addGothicColumn(px, z, 0.72, height);

        // External gothic flying buttress bracing the outer cliff wall
        if (idx % 2 === 0 || idx === causewayZs.length - 1) {
          this.addFlyingButtress(px + side * 0.4, z, side, height * 0.78);
        }

        // Hanging tattered Lothric crimson banner on alternating inner columns
        if (idx === 1 || idx === 3 || idx === 5) {
          this.addHangingBanner(side * 5.65, 4.55, z, side * -Math.PI * 0.5, idx * 1.4 + side);
        }

        if (idx < causewayZs.length - 1) {
          const midZ = (z + causewayZs[idx + 1]) * 0.5;
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.12, 6.4), this.stoneMat);
          wall.position.set(side * 6.8, 0.55, midZ);
          wall.castShadow = true;
          wall.receiveShadow = true;
          this.group.add(wall);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.16, 6.48), this.stoneMat);
          cap.position.set(side * 6.8, 1.15, midZ);
          cap.receiveShadow = true;
          this.group.add(cap);

          // Wrought-iron spiked gothic fence atop parapet wall
          this.addIronFenceSection(side * 6.8, 1.24, midZ, 6.0);
        }
      }

      // Dramatic Pointed Broken Gothic Overhead Arches!
      if (idx === 1 || idx === 3 || idx === 4) {
        this.addPointedGothicArch(z, 6.4, 5.75, idx !== 3);
      }
    }

    // Flickering Iron Fire Braziers lining the walkway
    this.addFireBrazier(4.9, 1.8, true);
    this.addFireBrazier(-4.9, -6.2, true);
    this.addFireBrazier(4.9, -13.5, true);
    this.addFireBrazier(-4.9, -20.5, true);
    this.addFireBrazier(4.9, -20.5, false);

    // Cemetery of Ash Gravestones, Sword-in-Grave Memorials & Fallen Masonry Rubble
    this.addGravestonesAndSwords();
    this.addRubbleAndCliffRocks();

    // Two Weathered Gothic Praying Knight Statues flanking the approach to the Fog Gate!
    this.addKnightStatue(-5.0, -23.0, Math.PI * 0.32);
    this.addKnightStatue(5.0, -23.0, -Math.PI * 0.32);

    // Distant High Wall of Lothric & Gothic Cathedral Citadel Silhouettes framing the Eclipse!
    this.addDistantCathedralSilhouettes();

    // Gnarled Withered Ancient Trees
    const treeCoords: [number, number, number][] = [
      [-11.5, 8, 1.25],
      [11.5, 6, 1.1],
      [-12.5, -5, 1.4],
      [12.8, -10, 1.2],
      [-12.0, -18, 1.3],
      [11.5, -20, 1.35],
      [-23.5, -38, 1.6],
      [23.5, -40, 1.5],
      [-22.5, -56, 1.7],
      [22.5, -55, 1.6],
      [-12.5, -74, 1.45],
      [12.5, -78, 1.4],
      [-23.0, -108, 1.65],
      [23.0, -108, 1.65],
      [0, -138, 2.05],
    ];
    for (const [tx, tz, sc] of treeCoords) {
      this.addWitheredTree(tx, tz, sc);
    }

    // Ashen Dust-Bath Bonfire (Blender .glb with Skulls & Coiled Sword) + Flame Shader
    bonfireModel.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    bonfireModel.position.copy(this.bonfirePos);
    this.group.add(bonfireModel);
    this.obstacles.push({ x: this.bonfirePos.x, z: this.bonfirePos.z, r: 1.05 });

    this.bonfireFlameMat = this.createFlameShaderMaterial(0xff5e12, 0xffdf7a);
    this.bonfireFlameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.42, 14, 8, true), this.bonfireFlameMat);
    this.bonfireFlameMesh.position.set(this.bonfirePos.x, 0.90, this.bonfirePos.z);
    this.bonfireFlameMesh.scale.setScalar(0.45);
    this.group.add(this.bonfireFlameMesh);

    this.bonfireLight = new THREE.PointLight(0xff7e26, 2.5, 22, 1.32);
    this.bonfireLight.position.set(this.bonfirePos.x, 1.60, this.bonfirePos.z);
    this.group.add(this.bonfireLight);

    // Monumental Fog Gate Cathedral Portal at z = -25.2 with Raised Iron Portcullis Teeth!
    this.addGothicColumn(-4.2, -25.2, 1.12, 9.0);
    this.addGothicColumn(4.2, -25.2, 1.12, 9.0);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(11.0, 1.65, 2.2), this.stoneMat);
    lintel.position.set(0, 8.9, -25.2);
    lintel.castShadow = true;
    this.group.add(lintel);
    const gable = new THREE.Mesh(new THREE.ConeGeometry(5.2, 3.8, 4), this.stoneMat);
    gable.position.set(0, 11.4, -25.2);
    gable.rotation.y = Math.PI / 4;
    gable.scale.set(1.28, 1.0, 0.36);
    this.group.add(gable);
    // Raised iron portcullis grate hanging under the fog gate lintel
    this.addPortcullisTeeth(0, 7.35, -24.45, 6.8);

    this.fogWallMat = this.createFogGateMaterial();
    this.fogWallMesh = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 8.0), this.fogWallMat);
    this.fogWallMesh.position.set(0, 4.0, -25.2);
    this.group.add(this.fogWallMesh);

    // Circular Cathedral Boss Arena (Center: (0, 0, -45), Radius: 18.2)
    const arenaFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(this.arenaRadius + 0.7, this.arenaRadius + 1.2, 0.14, 56),
      groundMat,
    );
    arenaFloor.position.set(this.arenaCenter.x, 0.05, this.arenaCenter.z);
    arenaFloor.receiveShadow = true;
    this.group.add(arenaFloor);

    // Carved ring of 14 towering Gothic Cathedral Columns + outer buttresses around Boss Arena 1
    const colCount = 14;
    for (let i = 0; i < colCount; i++) {
      const a = (i / colCount) * Math.PI * 2;
      const cx = this.arenaCenter.x + Math.sin(a) * (this.arenaRadius + 0.4);
      const cz = this.arenaCenter.z + Math.cos(a) * (this.arenaRadius + 0.4);
      const inNorthEntrance = cz > -28.5 && Math.abs(cx) < 4.5;
      const inSouthExit = cz < -61.2 && Math.abs(cx) < 4.5;
      if (inNorthEntrance || inSouthExit) continue;
      const h = 7.6 + (i % 3) * 2.1;
      this.addGothicColumn(cx, cz, 0.96, h);
      // Connect adjacent perimeter columns with weathered stone curtain walls
      const aNext = ((i + 1) / colCount) * Math.PI * 2;
      const nx = this.arenaCenter.x + Math.sin(aNext) * (this.arenaRadius + 0.75);
      const nz = this.arenaCenter.z + Math.cos(aNext) * (this.arenaRadius + 0.75);
      const nextInDoor = (nz > -28.5 && Math.abs(nx) < 4.5) || (nz < -61.2 && Math.abs(nx) < 4.5);
      if (!nextInDoor) {
        const midX = (cx + nx) * 0.5;
        const midZ = (cz + nz) * 0.5;
        const segLen = Math.hypot(nx - cx, nz - cz);
        const wallH = 2.4 + (i % 2) * 0.9;
        const cWall = new THREE.Mesh(new THREE.BoxGeometry(0.85, wallH, segLen), this.stoneMat);
        cWall.position.set(midX, wallH * 0.5, midZ);
        cWall.rotation.y = Math.atan2(nx - cx, nz - cz);
        cWall.castShadow = true;
        cWall.receiveShadow = true;
        this.group.add(cWall);
      }
    }

    // Arena 1 Far Exit Archway -> Area 2 Inner Sanctum (sealed until Gundyr is defeated)
    this.addGothicColumn(-4.2, -63.4, 1.08, 8.6);
    this.addGothicColumn(4.2, -63.4, 1.08, 8.6);
    const exitLintel = new THREE.Mesh(new THREE.BoxGeometry(10.6, 1.45, 2.0), this.stoneMat);
    exitLintel.position.set(0, 8.5, -63.4);
    this.group.add(exitLintel);
    this.arena1ExitSealMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 7.8),
      new THREE.MeshBasicMaterial({
        color: 0xd98a38,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.arena1ExitSealMesh.position.set(0, 3.9, -63.4);
    this.group.add(this.arena1ExitSealMesh);

    // 4 Interior Cathedral Pillars + Hanging Banners + Arena 1 Braziers
    const innerCols: [number, number][] = [
      [-9.5, -38.5],
      [9.5, -38.5],
      [-9.5, -52.5],
      [9.5, -52.5],
    ];
    for (let i = 0; i < innerCols.length; i++) {
      const [ix, iz] = innerCols[i];
      this.addGothicColumn(ix, iz, 0.90, 6.8);
      this.addHangingBanner(ix > 0 ? ix - 0.95 : ix + 0.95, 5.2, iz, ix > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, i * 2.1);
    }
    this.addFireBrazier(-13.5, -45.0, true);
    this.addFireBrazier(13.5, -45.0, true);

    // =========================================================================
    // PHASE 3 AREA 2: INNER SANCTUM CAUSEWAY (z = -64 to -91) & PALE MOON ARENA
    // =========================================================================
    const area2Zs = [-68.0, -75.0, -82.0, -88.5];
    for (let idx = 0; idx < area2Zs.length; idx++) {
      const z = area2Zs[idx];
      for (const side of [-1, 1]) {
        const px = side * 6.4;
        const height = 6.2 + (idx % 2) * 1.1;
        this.addGothicColumn(px, z, 0.76, height);
        if (idx % 2 === 0) {
          this.addHangingBanner(side * 5.65, 4.9, z, side * -Math.PI * 0.5, idx * 1.9 + side);
        }
        if (idx < area2Zs.length - 1) {
          const midZ = (z + area2Zs[idx + 1]) * 0.5;
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.15, 7.0), this.stoneMat);
          wall.position.set(side * 6.8, 0.56, midZ);
          wall.castShadow = true;
          wall.receiveShadow = true;
          this.group.add(wall);
          this.addIronFenceSection(side * 6.8, 1.24, midZ, 6.4);
        }
      }
      if (idx === 1 || idx === 2) {
        this.addPointedGothicArch(z, 6.4, 6.1, idx === 1);
      }
    }
    this.addFireBrazier(-4.9, -70.0, true);
    this.addFireBrazier(4.9, -78.5, false);
    this.addFireBrazier(-4.9, -87.0, true);
    this.addFireBrazier(4.9, -87.0, false);

    // Second Bonfire (Inner Sanctum Checkpoint at z = -69.5)
    const bonfire2Model = bonfireModel.clone(true);
    bonfire2Model.position.copy(this.bonfire2Pos);
    this.group.add(bonfire2Model);
    this.obstacles.push({ x: this.bonfire2Pos.x, z: this.bonfire2Pos.z, r: 1.05 });

    this.bonfire2FlameMat = this.createFlameShaderMaterial(0xff5e12, 0xffdf7a);
    this.bonfire2FlameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.42, 14, 8, true), this.bonfire2FlameMat);
    this.bonfire2FlameMesh.position.set(this.bonfire2Pos.x, 0.90, this.bonfire2Pos.z);
    this.bonfire2FlameMesh.scale.setScalar(0.45);
    this.group.add(this.bonfire2FlameMesh);

    this.bonfire2Light = new THREE.PointLight(0xff7e26, 2.2, 22, 1.32);
    this.bonfire2Light.position.set(this.bonfire2Pos.x, 1.60, this.bonfire2Pos.z);
    this.group.add(this.bonfire2Light);

    // Second Fog Gate Portal (z = -91.5 -> Pale Moon Lord of Cinder)
    this.addGothicColumn(-4.2, -91.5, 1.12, 9.2);
    this.addGothicColumn(4.2, -91.5, 1.12, 9.2);
    const lintel2 = new THREE.Mesh(new THREE.BoxGeometry(11.0, 1.65, 2.2), this.stoneMat);
    lintel2.position.set(0, 9.1, -91.5);
    this.group.add(lintel2);
    this.addPortcullisTeeth(0, 7.55, -90.75, 6.8);

    this.fogWall2Mat = this.createFogGateMaterial();
    this.fogWall2Mesh = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 8.2), this.fogWall2Mat);
    this.fogWall2Mesh.position.set(0, 4.1, -91.5);
    this.group.add(this.fogWall2Mesh);

    // Circular Boss Arena 2 (Center: (0, 0, -110.0), Radius: 17.6)
    const arena2Floor = new THREE.Mesh(
      new THREE.CylinderGeometry(this.arena2Radius + 0.7, this.arena2Radius + 1.2, 0.14, 56),
      groundMat,
    );
    arena2Floor.position.set(this.arena2Center.x, 0.05, this.arena2Center.z);
    arena2Floor.receiveShadow = true;
    this.group.add(arena2Floor);

    const colCount2 = 14;
    for (let i = 0; i < colCount2; i++) {
      const a = (i / colCount2) * Math.PI * 2;
      const cx = this.arena2Center.x + Math.sin(a) * (this.arena2Radius + 0.4);
      const cz = this.arena2Center.z + Math.cos(a) * (this.arena2Radius + 0.4);
      if (cz > -94.2 && Math.abs(cx) < 4.5) continue;
      this.addGothicColumn(cx, cz, 0.96, 8.2 + (i % 3) * 1.9);
    }
    this.addFireBrazier(-12.5, -110.0, false);
    this.addFireBrazier(12.5, -110.0, false);

    // Low-lying Drifting Ground Mist Planes
    this.addGroundMistLayer(0, 0.24, -6, 26, 36, 0.26, 1.0);
    this.addGroundMistLayer(0, 0.30, -45, 42, 42, 0.32, 1.6);
    this.addGroundMistLayer(0, 0.30, -110, 40, 40, 0.34, 2.2);

    // Volumetric-style Pale Eclipse God-Ray Shafts
    this.addGodRayShaft(-1.2, 7.2, 2.2, 3.6, 16.5, 0.14);
    this.addGodRayShaft(0.5, 9.5, -13.0, 4.5, 19.0, 0.11);
    this.addGodRayShaft(0.0, 11.0, -45.5, 7.2, 24.0, 0.14);
    this.addGodRayShaft(0.0, 11.5, -110.5, 7.4, 25.0, 0.16);

    // Boss Arena Ambient Lights
    this.bossAmbientLight = new THREE.PointLight(0xd98a42, 3.2, 40, 1.25);
    this.bossAmbientLight.position.set(0, 7.0, -46);
    this.group.add(this.bossAmbientLight);

    this.boss2AmbientLight = new THREE.PointLight(0x52a8ff, 4.2, 42, 1.22);
    this.boss2AmbientLight.position.set(0, 7.5, -110);
    this.group.add(this.boss2AmbientLight);

    // =========================================================================
    // 3D BLOODSTAIN / DROPPED EMBER SOULS BEACON (Corpse Run Retrieval!)
    // =========================================================================
    this.bloodstainGroup = new THREE.Group();
    this.bloodstainCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.36, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffd668,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.bloodstainCore.position.y = 1.05;
    this.bloodstainRing = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.78, 28),
      new THREE.MeshBasicMaterial({
        color: 0xffa638,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.bloodstainRing.rotation.x = -Math.PI / 2;
    this.bloodstainRing.position.y = 0.08;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.22, 4.6, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffc65c,
        transparent: true,
        opacity: 0.26,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    beam.position.y = 2.3;
    this.bloodstainLight = new THREE.PointLight(0xffbe4d, 4.5, 14, 1.4);
    this.bloodstainLight.position.y = 1.3;
    this.bloodstainGroup.add(this.bloodstainCore, this.bloodstainRing, beam, this.bloodstainLight);
    this.bloodstainGroup.visible = false;
    this.group.add(this.bloodstainGroup);

    scene.add(this.group);
  }

  private createGothicSkyMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uPhase2: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uPhase2;
        varying vec3 vDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = p * 2.07 + vec2(7.3, 3.1);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          // Desaturated Dark Souls 3 overcast ash sky -> smoky ochre-slate horizon
          vec3 zenith = mix(vec3(0.055, 0.060, 0.072), vec3(0.11, 0.032, 0.024), uPhase2 * 0.72);
          vec3 horizon = mix(vec3(0.18, 0.175, 0.165), vec3(0.28, 0.10, 0.065), uPhase2 * 0.75);
          float elev = clamp(d.y * 1.4, 0.0, 1.0);
          vec3 col = mix(horizon, zenith, pow(max(elev, 0.0001), 0.68));

          // Thick drifting storm-ash clouds
          vec2 cloudUv = d.xz / (max(d.y, 0.12) + 0.24) * 1.35 + vec2(uTime * 0.011, uTime * 0.006);
          float c = fbm(cloudUv);
          float cloudMask = smoothstep(0.36, 0.82, c) * smoothstep(0.01, 0.28, d.y) * smoothstep(0.96, 0.20, d.y);
          vec3 cloudCol = mix(vec3(0.24, 0.22, 0.19), vec3(0.36, 0.13, 0.08), uPhase2 * 0.75);
          col = mix(col, cloudCol, cloudMask * 0.52);

          // Iconic Dark Souls 3 Pale Fading Sun / Darksign Eclipse behind Boss Cathedral!
          vec3 sunDir = normalize(vec3(0.12, 0.30, -0.94));
          float sDot = dot(d, sunDir);
          float ang = acos(clamp(sDot, -1.0, 1.0));

          // Outer pale tarnished gold / crimson corona halo
          float corona = pow(max(sDot, 0.0001), 28.0) * 0.62 + pow(max(sDot, 0.0001), 5.0) * 0.18;
          vec3 coronaCol = mix(vec3(0.86, 0.72, 0.48), vec3(1.0, 0.38, 0.14), uPhase2 * 0.85);
          col += coronaCol * corona * (1.0 - cloudMask * 0.35);

          // Darksign Eclipse Ring: dark core ringed by burning ember corona (subtle in P1, fierce in P2!)
          float ringDist = abs(ang - 0.068);
          float ringGlow = exp(-(ringDist * ringDist) / 0.00018);
          float innerDark = smoothstep(0.064, 0.048, ang);
          vec3 sunDisc = mix(vec3(0.95, 0.86, 0.66), vec3(0.04, 0.02, 0.02), innerDark * (0.58 + uPhase2 * 0.40));
          float discMask = smoothstep(0.075, 0.060, ang);
          col = mix(col, sunDisc, discMask);
          col += mix(vec3(1.0, 0.78, 0.42), vec3(1.0, 0.36, 0.08), uPhase2) * ringGlow * (0.95 + uPhase2 * 1.15);

          gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
        }
      `,
    });
  }

  private createGroundMistMaterial(opacity: number, seed: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: opacity },
        uSeed: { value: seed },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uSeed;
        varying vec2 vUv;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec2 uv = vUv;
          float n1 = noise(uv * 5.0 + vec2(uTime * 0.06 + uSeed, -uTime * 0.04));
          float n2 = noise(uv * 9.5 + vec2(-uTime * 0.05, uTime * 0.07 + uSeed * 2.0));
          float mist = n1 * 0.6 + n2 * 0.4;
          vec2 edge = abs(uv - 0.5) * 2.0;
          float radial = smoothstep(1.0, 0.25, length(edge));
          float alpha = clamp(smoothstep(0.32, 0.85, mist) * radial * uOpacity, 0.0, 0.45);
          vec3 col = vec3(0.46, 0.45, 0.44);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  }

  private createGodRayMaterial(opacity: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: opacity },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float horiz = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
          float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
          float shimmer = 0.86 + 0.14 * sin(uTime * 0.9 + vUv.x * 8.0);
          float alpha = horiz * vert * uOpacity * shimmer;
          vec3 col = vec3(0.84, 0.76, 0.62);
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
    });
  }

  private createLothricBannerTexture(): THREE.CanvasTexture {
    const w = 128;
    const h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    // Deep dried-blood Lothric crimson wool
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#461514');
    grad.addColorStop(0.65, '#301010');
    grad.addColorStop(1.0, '#140f0f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Tarnished gold heraldic border & sun-sword emblem
    ctx.strokeStyle = 'rgba(170, 134, 72, 0.62)';
    ctx.lineWidth = 5;
    ctx.strokeRect(12, 10, w - 24, h - 36);

    ctx.fillStyle = 'rgba(180, 144, 80, 0.55)';
    ctx.fillRect(w * 0.5 - 3, 44, 6, 126);
    ctx.fillRect(w * 0.5 - 26, 78, 52, 6);
    ctx.beginPath();
    ctx.arc(w * 0.5, 81, 14, 0, Math.PI * 2);
    ctx.stroke();

    // Soot & weathering speckles
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(10,10,10,0.22)' : 'rgba(140,125,110,0.08)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 4);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createFogGateMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.80 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(41.1, 289.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec2 uv = vUv;
          float n1 = noise(vec2(uv.x * 4.0 + sin(uTime * 0.6 + uv.y * 3.0) * 0.25, uv.y * 3.2 - uTime * 0.45));
          float n2 = noise(vec2(uv.x * 8.5 - uTime * 0.25, uv.y * 6.0 - uTime * 0.72));
          float mist = n1 * 0.65 + n2 * 0.35;
          float edgeFade = smoothstep(0.0, 0.14, uv.x) * smoothstep(1.0, 0.86, uv.x) * smoothstep(1.0, 0.82, uv.y);
          float alpha = clamp((0.32 + mist * 0.48) * edgeFade * uIntensity, 0.0, 0.88);
          vec3 col = mix(vec3(0.64, 0.63, 0.61), vec3(0.95, 0.92, 0.85), mist);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  }

  private createFlameShaderMaterial(outerHex: number, coreHex: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOuter: { value: new THREE.Color(outerHex) },
        uCore: { value: new THREE.Color(coreHex) },
        uStrength: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float sway = uv.y * uv.y;
          p.x += sin(uTime * 7.5 + p.y * 5.0) * 0.09 * sway;
          p.z += cos(uTime * 6.3 + p.y * 4.2) * 0.09 * sway;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uOuter;
        uniform vec3 uCore;
        uniform float uStrength;
        varying vec2 vUv;

        void main() {
          float flicker = 0.75 + 0.25 * sin(uTime * 13.0 + vUv.x * 18.0 + vUv.y * 9.0);
          float shape = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
          float core = smoothstep(0.62, 0.05, vUv.y);
          vec3 col = mix(uOuter, uCore, core) * (1.55 * flicker * uStrength);
          gl_FragColor = vec4(col, shape * 0.82 * uStrength);
        }
      `,
    });
  }

  private createPbrCobblestoneMaps(): {
    albedo: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
    roughness: THREE.CanvasTexture;
  } {
    const size = 512;
    const cAlbedo = document.createElement('canvas');
    const cHeight = document.createElement('canvas');
    const cRough = document.createElement('canvas');
    cAlbedo.width = cHeight.width = cRough.width = size;
    cAlbedo.height = cHeight.height = cRough.height = size;

    const aCtx = cAlbedo.getContext('2d')!;
    const hCtx = cHeight.getContext('2d')!;
    const rCtx = cRough.getContext('2d')!;

    // Deep soot-charcoal mortar base (DS3 aged flagstones)
    aCtx.fillStyle = '#151413';
    aCtx.fillRect(0, 0, size, size);
    hCtx.fillStyle = '#161616';
    hCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#ebebeb';
    rCtx.fillRect(0, 0, size, size);

    const rows = 8;
    const cols = 8;
    const cw = size / cols;
    const ch = size / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const offset = (r % 2) * (cw * 0.5);
        const x = (c * cw + offset) % size;
        const y = r * ch;
        const seed = (r * 37 + c * 91) % 28;
        const base = 40 + seed;
        const mossy = (r * 13 + c * 7) % 10 === 0;
        const damp = (r * 17 + c * 23) % 6 === 0;

        // Warm weathered ash-ochre limestone slabs instead of cold blue
        const colStr = mossy
          ? `rgb(${base - 3}, ${base + 4}, ${base - 6})`
          : `rgb(${base + 4}, ${base + 1}, ${base - 3})`;

        const drawSlab = (sx: number) => {
          aCtx.fillStyle = colStr;
          aCtx.fillRect(sx + 3, y + 3, cw - 6, ch - 6);
          aCtx.fillStyle = 'rgba(218, 206, 188, 0.07)';
          aCtx.fillRect(sx + 3, y + 3, cw - 6, 3);
          aCtx.fillRect(sx + 3, y + 3, 3, ch - 6);

          hCtx.fillStyle = '#7e7e7e';
          hCtx.fillRect(sx + 2, y + 2, cw - 4, ch - 4);
          hCtx.fillStyle = '#d6d6d6';
          hCtx.fillRect(sx + 5, y + 5, cw - 10, ch - 10);

          // Damp rain-slick stones catch warm firelight & eclipse reflections!
          rCtx.fillStyle = damp ? '#3e3e3e' : mossy ? '#e2e2e2' : '#b8b8b8';
          rCtx.fillRect(sx + 3, y + 3, cw - 6, ch - 6);
        };
        drawSlab(x);
        if (x + cw > size) drawSlab(x - size);
      }
    }

    // Volcanic ash & soot weathering speckles
    for (let i = 0; i < 2800; i++) {
      const px = Math.random() * size;
      const py = Math.random() * size;
      const bright = Math.random() > 0.45;
      aCtx.fillStyle = bright ? 'rgba(195,186,172,0.09)' : 'rgba(10,9,8,0.18)';
      aCtx.fillRect(px, py, 2, 2);
      hCtx.fillStyle = bright ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.20)';
      hCtx.fillRect(px, py, 2, 2);
    }

    const normalCanvas = this.heightCanvasToNormalCanvas(cHeight, 3.6);

    const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(22, 26);
      tex.anisotropy = 8;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    return {
      albedo: configure(cAlbedo, true),
      normal: configure(normalCanvas, false),
      roughness: configure(cRough, false),
    };
  }

  private createPbrStoneMaps(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
    const size = 256;
    const cAlbedo = document.createElement('canvas');
    const cHeight = document.createElement('canvas');
    cAlbedo.width = cHeight.width = size;
    cAlbedo.height = cHeight.height = size;
    const aCtx = cAlbedo.getContext('2d')!;
    const hCtx = cHeight.getContext('2d')!;

    // Aged Lothric warm-grey limestone
    aCtx.fillStyle = '#44403a';
    aCtx.fillRect(0, 0, size, size);
    hCtx.fillStyle = '#909090';
    hCtx.fillRect(0, 0, size, size);

    const rows = 6;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      aCtx.fillStyle = '#1e1c1a';
      aCtx.fillRect(0, y, size, 3);
      hCtx.fillStyle = '#242424';
      hCtx.fillRect(0, y, size, 4);
      const cols = 3;
      const cw = size / cols;
      const off = (r % 2) * (cw * 0.5);
      for (let c = 0; c < cols; c++) {
        const vx = (c * cw + off) % size;
        aCtx.fillStyle = '#1e1c1a';
        aCtx.fillRect(vx, y, 3, rh);
        hCtx.fillStyle = '#242424';
        hCtx.fillRect(vx, y, 4, rh);
      }
    }

    // Vertical rain grime streaks & weathered ash pitting
    for (let i = 0; i < 42; i++) {
      const rx = Math.random() * size;
      aCtx.fillStyle = 'rgba(18, 17, 15, 0.14)';
      aCtx.fillRect(rx, 0, 2 + Math.random() * 4, size);
    }
    for (let i = 0; i < 2000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      aCtx.fillStyle = Math.random() > 0.5 ? 'rgba(205,196,182,0.08)' : 'rgba(14,13,12,0.16)';
      aCtx.fillRect(x, y, 3, 2);
      hCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.18)';
      hCtx.fillRect(x, y, 2, 2);
    }

    const normalCanvas = this.heightCanvasToNormalCanvas(cHeight, 3.2);
    const albedo = new THREE.CanvasTexture(cAlbedo);
    albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
    albedo.repeat.set(2, 3);
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.anisotropy = 4;

    const normal = new THREE.CanvasTexture(normalCanvas);
    normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
    normal.repeat.set(2, 3);
    normal.anisotropy = 4;
    return { albedo, normal };
  }

  private heightCanvasToNormalCanvas(heightCanvas: HTMLCanvasElement, strength: number): HTMLCanvasElement {
    const w = heightCanvas.width;
    const h = heightCanvas.height;
    const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const outCtx = out.getContext('2d')!;
    const dstImg = outCtx.createImageData(w, h);
    const dst = dstImg.data;

    const sample = (x: number, y: number) => {
      const wx = ((x % w) + w) % w;
      const wy = ((y % h) + h) % h;
      return src[(wy * w + wx) * 4] / 255;
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
        const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
        const nx = -dx;
        const ny = -dy;
        const nz = 1.0;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        const idx = (y * w + x) * 4;
        dst[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        dst[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
        dst[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
        dst[idx + 3] = 255;
      }
    }
    outCtx.putImageData(dstImg, 0, 0);
    return out;
  }

  private addGothicColumn(x: number, z: number, radius: number, height: number): void {
    const plinth1 = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.6, 0.36, radius * 2.6), this.stoneMat);
    plinth1.position.set(x, 0.18, z);
    plinth1.castShadow = true;
    plinth1.receiveShadow = true;
    this.group.add(plinth1);

    const plinth2 = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.1, 0.30, radius * 2.1), this.stoneMat);
    plinth2.position.set(x, 0.50, z);
    plinth2.castShadow = true;
    plinth2.receiveShadow = true;
    this.group.add(plinth2);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.85, radius * 0.96, height, 12), this.stoneMat);
    shaft.position.set(x, height * 0.5 + 0.60, z);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    this.group.add(shaft);

    // Carved capital collar + gothic pinnacle molding
    const cap = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.3, 0.38, radius * 2.3), this.stoneMat);
    cap.position.set(x, height + 0.65, z);
    cap.castShadow = true;
    this.group.add(cap);

    this.obstacles.push({ x, z, r: radius + 0.16 });
  }

  private addFlyingButtress(x: number, z: number, side: number, topY: number): void {
    // External gothic pier + slanted stone flying arch rib
    const pierX = x + side * 3.1;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.15, topY * 0.92, 1.15), this.stoneMat);
    pier.position.set(pierX, topY * 0.46, z);
    pier.castShadow = true;
    pier.receiveShadow = true;
    this.group.add(pier);

    const pinnacle = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.85, 4), this.stoneMat);
    pinnacle.position.set(pierX, topY * 0.92 + 0.92, z);
    pinnacle.rotation.y = Math.PI / 4;
    this.group.add(pinnacle);

    const strut = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.52, 0.58), this.stoneMat);
    strut.position.set(x + side * 1.55, topY * 0.78, z);
    strut.rotation.z = side * -0.42;
    strut.castShadow = true;
    this.group.add(strut);
  }

  private addPointedGothicArch(z: number, halfSpan: number, springY: number, brokenRight: boolean): void {
    // Authentic pointed Gothic (ogive) arch built from two offset arcs meeting cleanly at a pointed apex!
    const offset = 1.65;
    const r = halfSpan + offset;
    const leftArc = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.38, 10, 26, 0.74),
      this.stoneMat,
    );
    leftArc.position.set(offset, springY, z);
    leftArc.rotation.z = Math.PI - 0.74;
    leftArc.castShadow = true;
    leftArc.receiveShadow = true;
    this.group.add(leftArc);

    const rightAngle = brokenRight ? 0.42 : 0.74;
    const rightArc = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.38, 10, 22, rightAngle),
      this.stoneMat,
    );
    rightArc.position.set(-offset, springY, z);
    rightArc.rotation.z = 0;
    rightArc.castShadow = true;
    rightArc.receiveShadow = true;
    this.group.add(rightArc);
  }

  private addIronFenceSection(x: number, baseY: number, centerZ: number, length: number): void {
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, length), this.ironMat);
    railTop.position.set(x, baseY + 1.05, centerZ);
    this.group.add(railTop);

    const bars = 9;
    for (let i = 0; i < bars; i++) {
      const bz = centerZ - length * 0.46 + (i / (bars - 1)) * (length * 0.92);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.32, 6), this.ironMat);
      bar.position.set(x, baseY + 0.66, bz);
      this.group.add(bar);
      const spear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 4), this.ironMat);
      spear.position.set(x, baseY + 1.40, bz);
      this.group.add(spear);
    }
  }

  private addPortcullisTeeth(x: number, y: number, z: number, width: number): void {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.16, 0.16), this.ironMat);
    bar.position.set(x, y + 0.55, z);
    this.group.add(bar);
    const teeth = 11;
    for (let i = 0; i < teeth; i++) {
      const tx = x - width * 0.46 + (i / (teeth - 1)) * (width * 0.92);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.35, 6), this.ironMat);
      shaft.position.set(tx, y + 0.15, z);
      this.group.add(shaft);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.34, 4), this.ironMat);
      tip.position.set(tx, y - 0.66, z);
      tip.rotation.x = Math.PI;
      this.group.add(tip);
    }
  }

  private addHangingBanner(x: number, topY: number, z: number, rotY: number, phase: number): void {
    // Iron crossbar + swaying tattered Lothric crimson banner
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 8), this.ironMat);
    rod.position.set(x, topY, z);
    rod.rotation.z = Math.PI * 0.5;
    rod.rotation.y = rotY;
    this.group.add(rod);

    const geo = new THREE.PlaneGeometry(1.15, 2.85, 4, 8);
    // Shift pivot to top edge so rotation.x sways naturally like hanging cloth
    geo.translate(0, -1.42, 0);
    const mesh = new THREE.Mesh(geo, this.bannerMat);
    mesh.position.set(x, topY - 0.05, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    this.group.add(mesh);
    this.banners.push({ mesh, baseRotX: 0.04, phase });
  }

  private addKnightStatue(x: number, z: number, rotY: number): void {
    // Weathered Gothic Praying / Sword-Resting Stone Knight Statue on carved pedestal
    const g = new THREE.Group();
    const ped = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.15, 1.5), this.stoneMat);
    ped.position.y = 0.58;
    ped.castShadow = true;
    ped.receiveShadow = true;
    g.add(ped);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.52, 1.85, 8), this.stoneMat);
    body.position.y = 2.05;
    body.castShadow = true;
    g.add(body);

    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.42, 0.58), this.stoneMat);
    shoulders.position.y = 2.82;
    shoulders.castShadow = true;
    g.add(shoulders);

    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.72, 8), this.stoneMat);
    hood.position.set(0, 3.30, 0.04);
    hood.rotation.x = 0.14;
    hood.castShadow = true;
    g.add(hood);

    // Stone greatsword planted vertically in front of the statue
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.75, 0.07), this.darkStoneMat);
    blade.position.set(0, 2.02, 0.42);
    g.add(blade);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.10, 0.12), this.darkStoneMat);
    guard.position.set(0, 2.72, 0.42);
    g.add(guard);

    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.group.add(g);
    this.obstacles.push({ x, z, r: 0.95 });
  }

  private addFireBrazier(x: number, z: number, withLight: boolean): void {
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 1.35, 8), this.ironMat);
    stand.position.set(x, 0.68, z);
    stand.castShadow = true;
    this.group.add(stand);

    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.24, 0.34, 10), this.ironMat);
    bowl.position.set(x, 1.44, z);
    bowl.castShadow = true;
    this.group.add(bowl);

    const coalMat = new THREE.MeshStandardMaterial({
      color: 0xff5a14,
      emissive: 0xff520d,
      emissiveIntensity: 3.4,
      roughness: 0.5,
    });
    const coals = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), coalMat);
    coals.scale.set(1.1, 0.45, 1.1);
    coals.position.set(x, 1.56, z);
    this.group.add(coals);

    const flameMat = this.createFlameShaderMaterial(0xff6212, 0xffe484);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.98, 10, 6, true), flameMat);
    flame.position.set(x, 2.04, z);
    this.group.add(flame);

    let light: THREE.PointLight | undefined;
    if (withLight) {
      light = new THREE.PointLight(0xff7e28, 4.8, 20, 1.42);
      light.position.set(x, 2.38, z);
      this.group.add(light);
    }

    this.braziers.push({
      light,
      flameMat,
      baseIntensity: 4.8,
      phase: x * 1.7 + z * 0.9,
      pos: new THREE.Vector3(x, 2.1, z),
    });
    this.obstacles.push({ x, z, r: 0.55 });
  }

  private addGravestonesAndSwords(): void {
    const spots: [number, number, number, number, boolean][] = [
      [-4.6, 8.2, 0.15, 1.05, true],
      [4.7, 7.6, -0.22, 1.25, false],
      [-5.2, -3.5, 0.35, 0.95, true],
      [5.1, -9.8, -0.18, 1.15, true],
      [-5.0, -15.6, 0.25, 1.28, false],
      [5.2, -17.2, -0.30, 0.90, true],
      [-14.5, -36.0, 0.4, 1.4, true],
      [14.8, -37.5, -0.35, 1.3, false],
      [-14.2, -53.5, 0.25, 1.35, true],
      [14.5, -54.0, -0.42, 1.25, true],
    ];
    for (const [gx, gz, rotY, h, withSword] of spots) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.58, h, 0.18), this.stoneMat);
      slab.position.set(gx, h * 0.5, gz);
      slab.rotation.set((Math.sin(gx * 3.1) * 0.12), rotY, (Math.cos(gz * 2.7) * 0.10));
      slab.castShadow = true;
      slab.receiveShadow = true;
      this.group.add(slab);

      if (withSword) {
        // Rusted memorial sword thrust obliquely into the ashen grave!
        const sw = new THREE.Group();
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.03), this.ironMat);
        blade.position.y = 0.52;
        sw.add(blade);
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.06), this.ironMat);
        guard.position.y = 0.96;
        sw.add(guard);
        const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.24, 6), this.darkWoodMat);
        hilt.position.y = 1.10;
        sw.add(hilt);
        sw.position.set(gx + (gx > 0 ? -0.45 : 0.45), 0.0, gz + 0.35);
        sw.rotation.set(0.18, rotY + 0.4, gx > 0 ? 0.22 : -0.22);
        this.group.add(sw);
      }
    }
  }

  private addRubbleAndCliffRocks(): void {
    // Basalt cliffside rock outcrops flanking the causeway beyond the parapets
    const rocks: [number, number, number, number][] = [
      [-12.5, 12, 3.2, 2.8],
      [13.0, 11, 3.6, 3.2],
      [-14.0, -1, 4.2, 4.0],
      [14.2, -3, 3.8, 3.5],
      [-15.0, -14, 4.6, 4.8],
      [15.2, -16, 4.4, 4.2],
      [-23.0, -30, 5.2, 5.8],
      [23.5, -31, 5.0, 5.4],
      [-24.5, -48, 5.8, 6.4],
      [25.0, -49, 5.6, 6.0],
    ];
    for (const [rx, rz, rw, rh] of rocks) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rw, 0), this.darkStoneMat);
      rock.scale.set(1.2, rh / rw, 1.0);
      rock.position.set(rx, rh * 0.35, rz);
      rock.rotation.set(rx * 0.2, rz * 0.3, 0.15);
      rock.receiveShadow = true;
      this.group.add(rock);
    }

    // Scattered fallen masonry stone blocks near walls
    const rubble: [number, number, number][] = [
      [-5.4, 5.5, 0.45],
      [5.5, -0.5, 0.52],
      [-5.5, -11.5, 0.48],
      [5.4, -18.5, 0.55],
    ];
    for (const [bx, bz, s] of rubble) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(s * 1.4, s * 0.7, s), this.stoneMat);
      block.position.set(bx, s * 0.35, bz);
      block.rotation.y = bx * 1.1;
      block.castShadow = true;
      block.receiveShadow = true;
      this.group.add(block);
    }
  }

  private addGroundMistLayer(x: number, y: number, z: number, w: number, h: number, opacity: number, seed: number): void {
    const mat = this.createGroundMistMaterial(opacity, seed);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(x, y, z);
    this.group.add(plane);
    this.groundMistMats.push(mat);
  }

  private addGodRayShaft(x: number, y: number, z: number, width: number, height: number, opacity: number): void {
    const mat = this.createGodRayMaterial(opacity);
    const geo = new THREE.PlaneGeometry(width, height);
    // Crossed billboard planes so the light shaft reads softly from all angles
    for (const rotY of [0.25, 1.35]) {
      const shaft = new THREE.Mesh(geo, mat);
      shaft.position.set(x, y, z);
      shaft.rotation.set(0.24, rotY, -0.22);
      this.group.add(shaft);
    }
    this.godRayMats.push(mat);
  }

  private addDistantCathedralSilhouettes(): void {
    const silMat = new THREE.MeshBasicMaterial({ color: 0x151619, fog: true });
    const towers: [number, number, number, number][] = [
      [-38, -138, 5.8, 42],
      [-24, -146, 4.4, 36],
      [26, -144, 5.4, 44],
      [40, -136, 5.0, 38],
      [-14, -156, 4.0, 38],
      [14, -154, 4.2, 40],
      [0, -162, 8.0, 56],
    ];
    for (const [tx, tz, w, h] of towers) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), silMat);
      body.position.set(tx, h * 0.5, tz);
      this.group.add(body);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(w * 0.68, h * 0.46, 4), silMat);
      spire.position.set(tx, h + h * 0.22, tz);
      spire.rotation.y = Math.PI / 4;
      this.group.add(spire);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(82, 4.8, 3.4), silMat);
    bridge.position.set(0, 18, -150);
    this.group.add(bridge);
  }

  private addWitheredTree(x: number, z: number, scale: number): void {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * scale, 0.70 * scale, 5.8 * scale, 8), this.darkWoodMat);
    trunk.position.y = 2.9 * scale;
    trunk.castShadow = true;
    tree.add(trunk);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + x;
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * scale, 0.22 * scale, 3.8 * scale, 6), this.darkWoodMat);
      branch.position.set(Math.cos(a) * 0.95 * scale, 5.0 * scale, Math.sin(a) * 0.95 * scale);
      branch.rotation.z = Math.cos(a) * -0.78;
      branch.rotation.x = Math.sin(a) * 0.78;
      branch.castShadow = true;
      tree.add(branch);
    }
    tree.position.set(x, 0, z);
    this.group.add(tree);
  }

  public lightBonfire(): void {
    this.bonfireLit = true;
  }

  public lightBonfire2(): void {
    this.bonfire2Lit = true;
  }

  public setBloodstain(pos: { x: number; z: number } | null): void {
    if (!pos) {
      this.bloodstainGroup.visible = false;
      return;
    }
    this.bloodstainGroup.position.set(pos.x, 0, pos.z);
    this.bloodstainGroup.visible = true;
  }

  public setBossPhase2Atmosphere(active: boolean, isPaleMoon = false): void {
    this.skyMat.uniforms.uPhase2.value = active ? 1.0 : 0.0;
    if (active) {
      if (isPaleMoon) {
        this.sceneFog.color.setHex(0x101c28);
        this.boss2AmbientLight.color.setHex(0x3cbdff);
        this.boss2AmbientLight.intensity = 7.5;
      } else {
        this.sceneFog.color.setHex(0x231312);
        this.bossAmbientLight.color.setHex(0xff3418);
        this.bossAmbientLight.intensity = 6.5;
      }
    } else {
      this.sceneFog.color.setHex(0x1b1c1f);
      this.bossAmbientLight.color.setHex(0xd98a42);
      this.bossAmbientLight.intensity = 3.2;
      this.boss2AmbientLight.color.setHex(0x52a8ff);
      this.boss2AmbientLight.intensity = 4.2;
    }
  }

  public update(time: number, activeBossIndex: 0 | 1 | 2): void {
    this.skyMat.uniforms.uTime.value = time;

    // Flicker Bonfire 1
    const targetFlameScale = this.bonfireLit ? 1.08 : 0.44;
    this.bonfireFlameMesh.scale.lerp(new THREE.Vector3(targetFlameScale, targetFlameScale, targetFlameScale), 0.08);
    this.bonfireFlameMat.uniforms.uTime.value = time;
    this.bonfireFlameMat.uniforms.uStrength.value = this.bonfireLit ? 1.38 : 0.68;
    const baseIntensity = this.bonfireLit ? 7.8 : 2.3;
    this.bonfireLight.intensity = baseIntensity + Math.sin(time * 9.5) * 0.58 + Math.cos(time * 15.2) * 0.32;

    // Flicker Bonfire 2
    const targetFlameScale2 = this.bonfire2Lit ? 1.08 : 0.44;
    this.bonfire2FlameMesh.scale.lerp(new THREE.Vector3(targetFlameScale2, targetFlameScale2, targetFlameScale2), 0.08);
    this.bonfire2FlameMat.uniforms.uTime.value = time + 1.3;
    this.bonfire2FlameMat.uniforms.uStrength.value = this.bonfire2Lit ? 1.38 : 0.68;
    const baseIntensity2 = this.bonfire2Lit ? 7.8 : 2.3;
    this.bonfire2Light.intensity = baseIntensity2 + Math.sin(time * 9.1) * 0.58 + Math.cos(time * 14.8) * 0.32;

    // Animate colonnade fire braziers
    for (const b of this.braziers) {
      b.flameMat.uniforms.uTime.value = time + b.phase;
      if (b.light) {
        b.light.intensity = b.baseIntensity + Math.sin(time * 8.2 + b.phase) * 0.48 + Math.cos(time * 14.1 + b.phase) * 0.25;
      }
    }

    // Sway hanging Lothric banners in the ashen breeze
    for (const bn of this.banners) {
      bn.mesh.rotation.x = bn.baseRotX + Math.sin(time * 1.7 + bn.phase) * 0.085 + Math.sin(time * 3.1 + bn.phase) * 0.03;
    }

    // Drift ground mist & shimmer eclipse god-ray shafts
    for (const m of this.groundMistMats) {
      m.uniforms.uTime.value = time;
    }
    for (const g of this.godRayMats) {
      g.uniforms.uTime.value = time;
    }

    // Fog Gate 1 & Arena 1 Exit Seal (opens once Gundyr is defeated)
    this.fogWallMesh.visible = !this.fogGateCleared;
    if (this.fogWallMesh.visible) {
      this.fogWallMat.uniforms.uTime.value = time;
      this.fogWallMat.uniforms.uIntensity.value = activeBossIndex === 1 ? 1.05 : 0.82;
    }
    this.arena1ExitSealMesh.visible = !this.fogGateCleared;

    // Fog Gate 2 (Pale Moon Lord of Cinder)
    this.fogWall2Mesh.visible = !this.fogGate2Cleared;
    if (this.fogWall2Mesh.visible) {
      this.fogWall2Mat.uniforms.uTime.value = time + 2.4;
      this.fogWall2Mat.uniforms.uIntensity.value = activeBossIndex === 2 ? 1.08 : 0.86;
    }

    // Animate Bloodstain Beacon
    if (this.bloodstainGroup.visible) {
      this.bloodstainCore.rotation.y = time * 2.2;
      this.bloodstainCore.position.y = 1.05 + Math.sin(time * 3.2) * 0.16;
      this.bloodstainRing.rotation.z = time * 1.4;
      this.bloodstainLight.intensity = 4.2 + Math.sin(time * 5.0) * 0.9;
    }
  }

  public resolveCollision(pos: THREE.Vector3, radius: number, activeBossIndex: 0 | 1 | 2): void {
    pos.y = 0;

    if (activeBossIndex === 1) {
      // Locked inside Boss 1 Arena
      const dx = pos.x - this.arenaCenter.x;
      const dz = pos.z - this.arenaCenter.z;
      const dist = Math.hypot(dx, dz);
      const maxR = this.arenaRadius - radius;
      if (dist > maxR && dist > 0.001) {
        pos.x = this.arenaCenter.x + (dx / dist) * maxR;
        pos.z = this.arenaCenter.z + (dz / dist) * maxR;
      }
      if (pos.z > -26.2) pos.z = -26.2;
    } else if (activeBossIndex === 2) {
      // Locked inside Boss 2 Arena
      const dx = pos.x - this.arena2Center.x;
      const dz = pos.z - this.arena2Center.z;
      const dist = Math.hypot(dx, dz);
      const maxR = this.arena2Radius - radius;
      if (dist > maxR && dist > 0.001) {
        pos.x = this.arena2Center.x + (dx / dist) * maxR;
        pos.z = this.arena2Center.z + (dz / dist) * maxR;
      }
      if (pos.z > -92.4) pos.z = -92.4;
    } else if (pos.z < -92.0) {
      // Exploring Boss 2 Arena (after victory or before engage)
      const dx = pos.x - this.arena2Center.x;
      const dz = pos.z - this.arena2Center.z;
      const dist = Math.hypot(dx, dz);
      const maxR = this.arena2Radius - radius;
      if (dist > maxR && dist > 0.001) {
        const inNorthDoor = this.fogGate2Cleared && pos.z > -94.5 && Math.abs(pos.x) < 3.4;
        if (!inNorthDoor) {
          pos.x = this.arena2Center.x + (dx / dist) * maxR;
          pos.z = this.arena2Center.z + (dz / dist) * maxR;
        }
      }
    } else if (pos.z < -63.0) {
      // Exploring Area 2 Causeway (z = -63.0 to -91.5)
      pos.x = THREE.MathUtils.clamp(pos.x, -5.8 + radius, 5.8 - radius);
      const minZ = this.fogGate2Cleared ? -94.0 : -90.6 + radius;
      pos.z = THREE.MathUtils.clamp(pos.z, minZ, -62.5);
    } else if (pos.z < -26.0) {
      // Exploring Boss 1 Arena
      const dx = pos.x - this.arenaCenter.x;
      const dz = pos.z - this.arenaCenter.z;
      const dist = Math.hypot(dx, dz);
      const maxR = this.arenaRadius - radius;
      if (dist > maxR && dist > 0.001) {
        const inNorthDoor = this.fogGateCleared && pos.z > -28.8 && Math.abs(pos.x) < 3.4;
        const inSouthDoor = this.fogGateCleared && pos.z < -61.2 && Math.abs(pos.x) < 3.4;
        if (!inNorthDoor && !inSouthDoor) {
          pos.x = this.arenaCenter.x + (dx / dist) * maxR;
          pos.z = this.arenaCenter.z + (dz / dist) * maxR;
        }
      }
    } else {
      // Exploring Area 1 Causeway (z = 13.6 down to -25.2)
      pos.x = THREE.MathUtils.clamp(pos.x, -5.8 + radius, 5.8 - radius);
      const minZ = this.fogGateCleared ? -28.0 : -24.4 + radius;
      pos.z = THREE.MathUtils.clamp(pos.z, minZ, 13.6 - radius);
    }

    for (const obs of this.obstacles) {
      const dx = pos.x - obs.x;
      const dz = pos.z - obs.z;
      const minDist = obs.r + radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        pos.x = obs.x + (dx / dist) * minDist;
        pos.z = obs.z + (dz / dist) * minDist;
      }
    }
  }
}
