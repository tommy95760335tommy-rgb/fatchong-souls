import * as THREE from 'three';

interface CylinderObstacle {
  x: number;
  z: number;
  r: number;
}

export class AshenSanctumWorld {
  public readonly group = new THREE.Group();
  public readonly bonfirePos = new THREE.Vector3(-2.4, 0, 2.5);
  public readonly fogGatePos = new THREE.Vector3(0, 0, -25.2);
  public readonly bossSpawnPos = new THREE.Vector3(0, 0, -48.0);
  public readonly arenaCenter = new THREE.Vector3(0, 0, -45.0);
  public readonly arenaRadius = 18.2;

  public bonfireLit = false;
  public fogGateCleared = false;

  private readonly obstacles: CylinderObstacle[] = [];
  private readonly bonfireLight: THREE.PointLight;
  private readonly bossAmbientLight: THREE.PointLight;
  private readonly fogWallMesh: THREE.Mesh;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly darkWoodMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, bonfireModel: THREE.Object3D) {
    // Atmosphere: moonlit ash-blue fog with crisp foreground readability
    scene.background = new THREE.Color(0x111621);
    scene.fog = new THREE.FogExp2(0x131924, 0.0145);

    // Lighting rig: cool moonlight + soft bounce + warm bonfire + colonnade torches
    const hemi = new THREE.HemisphereLight(0x9bb4db, 0x3b3228, 1.05);
    scene.add(hemi);

    const moon = new THREE.DirectionalLight(0xd2e2fa, 1.75);
    moon.position.set(18, 34, 14);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    moon.shadow.camera.near = 2;
    moon.shadow.camera.far = 110;
    const d = 44;
    moon.shadow.camera.left = -d;
    moon.shadow.camera.right = d;
    moon.shadow.camera.top = d;
    moon.shadow.camera.bottom = -d;
    moon.shadow.bias = -0.0005;
    scene.add(moon);

    // Warm rim & colonnade torchlight accents so pillars, Hollows, and Fog Gate stand out dramatically
    const rim = new THREE.DirectionalLight(0xe6aa6e, 0.65);
    rim.position.set(-16, 14, -30);
    scene.add(rim);

    for (const tz of [-6, -18]) {
      const torch = new THREE.PointLight(0xff8e3c, 3.2, 20, 1.3);
      torch.position.set(0, 3.6, tz);
      scene.add(torch);
    }

    // Procedural weathered cobblestone & ash ground texture
    const groundTex = this.createStoneFloorTexture();
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.92,
      metalness: 0.08,
    });
    this.stoneMat = new THREE.MeshStandardMaterial({
      color: 0x3b3d42,
      roughness: 0.88,
      metalness: 0.12,
    });
    this.darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x29201a,
      roughness: 0.94,
      metalness: 0.04,
    });

    // Main ground plane
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 160), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -25);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Raised stone dais at Awakening spawn (z = +10)
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.7, 0.18, 16), this.stoneMat);
    dais.position.set(0, 0.09, 10);
    dais.receiveShadow = true;
    this.group.add(dais);

    // Ruined Gothic Causeway Pillars & Low Parapet Walls (z = +10 to z = -24)
    for (let z = 11; z >= -23; z -= 6.5) {
      for (const side of [-1, 1]) {
        const px = side * 6.4;
        const height = 4.5 + ((Math.abs(z * 17 + side * 7) % 5) * 0.75);
        this.addRuinedPillar(px, z, 0.72, height);
        // Low crumbling boundary wall between pillars
        if (z > -22) {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.15, 6.4), this.stoneMat);
          wall.position.set(side * 6.8, 0.56, z - 3.25);
          wall.castShadow = true;
          wall.receiveShadow = true;
          this.group.add(wall);
        }
      }
    }

    // Gnarled withered ancient trees outside the walkway & arena
    const treeCoords: [number, number, number][] = [
      [-11, 8, 1.15],
      [11, 6, 1.0],
      [-12, -5, 1.3],
      [12.5, -10, 1.1],
      [-11.5, -18, 1.2],
      [11, -20, 1.25],
      [-23, -38, 1.5],
      [23, -40, 1.4],
      [-22, -56, 1.6],
      [22, -55, 1.5],
      [0, -68, 1.85],
    ];
    for (const [tx, tz, sc] of treeCoords) {
      this.addWitheredTree(tx, tz, sc);
    }

    // Bonfire (Blender .glb)
    bonfireModel.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    bonfireModel.position.copy(this.bonfirePos);
    this.group.add(bonfireModel);
    this.obstacles.push({ x: this.bonfirePos.x, z: this.bonfirePos.z, r: 1.05 });

    this.bonfireLight = new THREE.PointLight(0xff842b, 1.6, 16, 1.4);
    this.bonfireLight.position.set(this.bonfirePos.x, 1.35, this.bonfirePos.z);
    this.bonfireLight.castShadow = false;
    this.group.add(this.bonfireLight);

    // Monumental Fog Gate Archway at z = -25.2
    this.addRuinedPillar(-4.0, -25.2, 1.05, 8.2);
    this.addRuinedPillar(4.0, -25.2, 1.05, 8.2);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(10.2, 1.45, 1.9), this.stoneMat);
    lintel.position.set(0, 8.1, -25.2);
    lintel.castShadow = true;
    this.group.add(lintel);

    const fogMat = new THREE.MeshBasicMaterial({
      color: 0xdbe2ee,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.fogWallMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 7.2), fogMat);
    this.fogWallMesh.position.set(0, 3.6, -25.2);
    this.group.add(this.fogWallMesh);

    // Circular Cathedral Boss Arena (Center: (0, 0, -45), Radius: 18.2)
    const arenaFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(this.arenaRadius + 0.6, this.arenaRadius + 1.1, 0.14, 48),
      groundMat,
    );
    arenaFloor.position.set(this.arenaCenter.x, 0.05, this.arenaCenter.z);
    arenaFloor.receiveShadow = true;
    this.group.add(arenaFloor);

    // Ring of 14 towering cathedral columns around the Boss Arena (leaving entrance open!)
    const colCount = 14;
    for (let i = 0; i < colCount; i++) {
      const a = (i / colCount) * Math.PI * 2;
      const cx = this.arenaCenter.x + Math.sin(a) * (this.arenaRadius + 0.4);
      const cz = this.arenaCenter.z + Math.cos(a) * (this.arenaRadius + 0.4);
      // Leave the northern entrance opening facing the Fog Gate (cos(a) > 0.90)
      if (cz > -28.5 && Math.abs(cx) < 4.5) continue;
      const h = 6.5 + (i % 3) * 1.8;
      this.addRuinedPillar(cx, cz, 0.95, h);
    }

    // 4 interior cover pillars inside the Boss Arena (classic Souls arena geometry!)
    const innerCols: [number, number][] = [
      [-9.5, -38.5],
      [9.5, -38.5],
      [-9.5, -52.5],
      [9.5, -52.5],
    ];
    for (const [ix, iz] of innerCols) {
      this.addRuinedPillar(ix, iz, 0.88, 5.8);
    }

    // Dramatic Boss Arena Central Lighting (shifts crimson in Phase 2!)
    this.bossAmbientLight = new THREE.PointLight(0xd98a45, 2.2, 34, 1.3);
    this.bossAmbientLight.position.set(0, 6.2, -46);
    this.group.add(this.bossAmbientLight);

    scene.add(this.group);
  }

  private createStoneFloorTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#25262a';
    ctx.fillRect(0, 0, size, size);

    // Flagstone grid with subtle weathered color variation & ash dust
    const rows = 8;
    const cols = 8;
    const cw = size / cols;
    const ch = size / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const offset = (r % 2) * (cw * 0.5);
        const shade = 34 + ((r * 19 + c * 31) % 20);
        ctx.fillStyle = `rgb(${shade}, ${shade + 1}, ${shade + 4})`;
        ctx.fillRect((c * cw + offset) % size + 2, r * ch + 2, cw - 4, ch - 4);
      }
    }
    // Ash flecks
    for (let i = 0; i < 1600; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const a = 0.04 + Math.random() * 0.1;
      ctx.fillStyle = `rgba(180, 175, 168, ${a})`;
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 26);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private addRuinedPillar(x: number, z: number, radius: number, height: number): void {
    const base = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.4, 0.5, radius * 2.4), this.stoneMat);
    base.position.set(x, 0.25, z);
    base.castShadow = true;
    base.receiveShadow = true;
    this.group.add(base);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.88, radius, height, 10), this.stoneMat);
    shaft.position.set(x, height * 0.5 + 0.35, z);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    this.group.add(shaft);

    this.obstacles.push({ x, z, r: radius + 0.12 });
  }

  private addWitheredTree(x: number, z: number, scale: number): void {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * scale, 0.65 * scale, 5.5 * scale, 8), this.darkWoodMat);
    trunk.position.y = 2.75 * scale;
    trunk.castShadow = true;
    tree.add(trunk);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + x;
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * scale, 0.22 * scale, 3.2 * scale, 6), this.darkWoodMat);
      branch.position.set(Math.cos(a) * 0.85 * scale, 4.8 * scale, Math.sin(a) * 0.85 * scale);
      branch.rotation.z = Math.cos(a) * -0.7;
      branch.rotation.x = Math.sin(a) * 0.7;
      branch.castShadow = true;
      tree.add(branch);
    }
    tree.position.set(x, 0, z);
    this.group.add(tree);
  }

  public lightBonfire(): void {
    this.bonfireLit = true;
  }

  public setBossPhase2Atmosphere(active: boolean): void {
    if (active) {
      this.bossAmbientLight.color.setHex(0xe8321a);
      this.bossAmbientLight.intensity = 4.6;
    } else {
      this.bossAmbientLight.color.setHex(0xd98a45);
      this.bossAmbientLight.intensity = 2.2;
    }
  }

  public update(time: number, bossFightActive: boolean): void {
    // Flicker bonfire point light warmly
    const baseIntensity = this.bonfireLit ? 5.2 : 1.3;
    this.bonfireLight.intensity = baseIntensity + Math.sin(time * 9.5) * 0.45 + Math.cos(time * 15.2) * 0.25;

    // Fog Gate shimmer visibility
    this.fogWallMesh.visible = !this.fogGateCleared;
    if (this.fogWallMesh.visible) {
      const mat = this.fogWallMesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (bossFightActive ? 0.48 : 0.34) + Math.sin(time * 2.2) * 0.06;
    }
  }

  public resolveCollision(pos: THREE.Vector3, radius: number, bossFightActive: boolean): void {
    pos.y = 0;

    // Boss Arena circular containment when inside arena (z < -26)
    if (pos.z < -26.0 || bossFightActive) {
      const dx = pos.x - this.arenaCenter.x;
      const dz = pos.z - this.arenaCenter.z;
      const dist = Math.hypot(dx, dz);
      const maxR = this.arenaRadius - radius;
      if (dist > maxR && dist > 0.001) {
        // Allow exiting north toward causeway only if boss fight is NOT active and fog cleared
        const inNorthDoor = !bossFightActive && this.fogGateCleared && pos.z > -28.5 && Math.abs(pos.x) < 3.2;
        if (!inNorthDoor) {
          pos.x = this.arenaCenter.x + (dx / dist) * maxR;
          pos.z = this.arenaCenter.z + (dz / dist) * maxR;
        }
      }
      if (bossFightActive && pos.z > -26.2) {
        pos.z = -26.2;
      }
    } else {
      // Causeway & Awakening Terrace bounds
      pos.x = THREE.MathUtils.clamp(pos.x, -5.8 + radius, 5.8 - radius);
      pos.z = THREE.MathUtils.clamp(pos.z, -24.4 + radius, 13.6 - radius);
    }

    // Slide smoothly around pillars & bonfire basin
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
