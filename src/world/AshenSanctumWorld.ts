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
  private readonly bonfireFlameMesh: THREE.Mesh;
  private readonly bonfireFlameMat: THREE.ShaderMaterial;
  private readonly bossAmbientLight: THREE.PointLight;
  private readonly fogWallMesh: THREE.Mesh;
  private readonly fogWallMat: THREE.ShaderMaterial;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly braziers: BrazierEntry[] = [];
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly darkWoodMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, bonfireModel: THREE.Object3D) {
    // Rich moonlit atmospheric fog
    scene.background = new THREE.Color(0x0c111b);
    scene.fog = new THREE.FogExp2(0x101624, 0.0135);

    // 1. Custom Moonlit Gothic Night Sky Dome + Giant Full Moon behind Boss Cathedral!
    this.skyMat = this.createGothicSkyMaterial();
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(135, 32, 24), this.skyMat);
    skyDome.position.set(0, -6, -24);
    this.group.add(skyDome);

    // 2. Cinematic Lighting Rig: Cool Silver Moonlight + Warm Amber Fill + Crisp Shadows
    const hemi = new THREE.HemisphereLight(0x9fb8e0, 0x30261e, 0.92);
    scene.add(hemi);

    const moon = new THREE.DirectionalLight(0xd6e6ff, 2.15);
    moon.position.set(16, 36, -54);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    moon.shadow.camera.near = 2;
    moon.shadow.camera.far = 125;
    const d = 46;
    moon.shadow.camera.left = -d;
    moon.shadow.camera.right = d;
    moon.shadow.camera.top = d;
    moon.shadow.camera.bottom = -d;
    moon.shadow.bias = -0.0004;
    moon.shadow.normalBias = 0.03;
    scene.add(moon);

    // Soft warm frontal bounce so FatChong's brindle fur & face shine clearly
    const keyFill = new THREE.DirectionalLight(0xf0b57c, 0.72);
    keyFill.position.set(-14, 16, 26);
    scene.add(keyFill);

    // 3. Procedural 1024px PBR Cobblestone Floor (Albedo + Normal + Wet-Stone Roughness!)
    const floorMaps = this.createPbrCobblestoneMaps();
    const groundMat = new THREE.MeshStandardMaterial({
      map: floorMaps.albedo,
      normalMap: floorMaps.normal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: floorMaps.roughness,
      roughness: 0.92,
      metalness: 0.10,
    });

    // Procedural Carved Gothic Stone PBR (Albedo + Normal)
    const stoneMaps = this.createPbrStoneMaps();
    this.stoneMat = new THREE.MeshStandardMaterial({
      map: stoneMaps.albedo,
      normalMap: stoneMaps.normal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughness: 0.84,
      metalness: 0.14,
    });
    this.darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x261d17,
      normalMap: stoneMaps.normal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.94,
      metalness: 0.04,
    });
    this.ironMat = new THREE.MeshStandardMaterial({
      color: 0x2a2d33,
      roughness: 0.36,
      metalness: 0.88,
    });

    // Main ground plane
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(150, 170), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -25);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Stepped Stone Awakening Dais (z = +10)
    const daisBase = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.1, 0.14, 24), this.stoneMat);
    daisBase.position.set(0, 0.07, 10);
    daisBase.receiveShadow = true;
    this.group.add(daisBase);
    const daisTop = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.1, 0.10, 24), this.stoneMat);
    daisTop.position.set(0, 0.16, 10);
    daisTop.receiveShadow = true;
    this.group.add(daisTop);

    // Ruined Gothic Causeway: Fluted Columns, Broken Pointed Arches & Low Parapet Walls
    const causewayZs = [11, 4.5, -2.0, -8.5, -15.0, -21.5];
    for (let idx = 0; idx < causewayZs.length; idx++) {
      const z = causewayZs[idx];
      for (const side of [-1, 1]) {
        const px = side * 6.4;
        const height = 5.4 + ((idx * 3 + (side > 0 ? 1 : 0)) % 3) * 0.95;
        this.addGothicColumn(px, z, 0.72, height);

        if (idx < causewayZs.length - 1) {
          const midZ = (z + causewayZs[idx + 1]) * 0.5;
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.12, 6.4), this.stoneMat);
          wall.position.set(side * 6.8, 0.55, midZ);
          wall.castShadow = true;
          wall.receiveShadow = true;
          this.group.add(wall);
          // Beveled coping cap on top of parapet wall
          const cap = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.16, 6.48), this.stoneMat);
          cap.position.set(side * 6.8, 1.15, midZ);
          cap.receiveShadow = true;
          this.group.add(cap);
        }
      }

      // Add dramatic broken gothic overhead arches on alternating bays!
      if (idx === 1 || idx === 3 || idx === 4) {
        this.addBrokenGothicArch(z, 6.4, 5.7);
      }
    }

    // Flickering Iron Fire Braziers lining the walkway (classic Souls lighting contrast!)
    this.addFireBrazier(4.9, 1.8, true);
    this.addFireBrazier(-4.9, -6.2, true);
    this.addFireBrazier(4.9, -13.5, true);
    this.addFireBrazier(-4.9, -20.5, true);
    this.addFireBrazier(4.9, -20.5, false);

    // Atmospheric Gravestones & Fallen Ruin Stones along the Cemetery of Withered Oaks
    this.addGravestones();

    // Distant Silhouetted Gothic Cathedral Spires framing the moon!
    this.addDistantCathedralSilhouettes();

    // Gnarled Withered Ancient Trees
    const treeCoords: [number, number, number][] = [
      [-11, 8, 1.2],
      [11, 6, 1.05],
      [-12, -5, 1.35],
      [12.5, -10, 1.15],
      [-11.5, -18, 1.25],
      [11, -20, 1.3],
      [-23, -38, 1.55],
      [23, -40, 1.45],
      [-22, -56, 1.65],
      [22, -55, 1.55],
      [0, -69, 1.9],
    ];
    for (const [tx, tz, sc] of treeCoords) {
      this.addWitheredTree(tx, tz, sc);
    }

    // Ashen Dust-Bath Bonfire (Blender .glb) + Volumetric Flame Shader!
    bonfireModel.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    bonfireModel.position.copy(this.bonfirePos);
    this.group.add(bonfireModel);
    this.obstacles.push({ x: this.bonfirePos.x, z: this.bonfirePos.z, r: 1.05 });

    this.bonfireFlameMat = this.createFlameShaderMaterial(0xff7218, 0xffdf7a);
    this.bonfireFlameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.38, 14, 8, true), this.bonfireFlameMat);
    this.bonfireFlameMesh.position.set(this.bonfirePos.x, 0.88, this.bonfirePos.z);
    this.bonfireFlameMesh.scale.setScalar(0.45);
    this.group.add(this.bonfireFlameMesh);

    this.bonfireLight = new THREE.PointLight(0xff842b, 2.2, 20, 1.35);
    this.bonfireLight.position.set(this.bonfirePos.x, 1.55, this.bonfirePos.z);
    this.group.add(this.bonfireLight);

    // Monumental Fog Gate Archway at z = -25.2 with Animated Swirling Mist Shader!
    this.addGothicColumn(-4.1, -25.2, 1.05, 8.6);
    this.addGothicColumn(4.1, -25.2, 1.05, 8.6);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(10.6, 1.55, 2.1), this.stoneMat);
    lintel.position.set(0, 8.5, -25.2);
    lintel.castShadow = true;
    this.group.add(lintel);
    const gable = new THREE.Mesh(new THREE.ConeGeometry(4.8, 3.2, 4), this.stoneMat);
    gable.position.set(0, 10.6, -25.2);
    gable.rotation.y = Math.PI / 4;
    gable.scale.set(1.3, 1.0, 0.36);
    this.group.add(gable);

    this.fogWallMat = this.createFogGateMaterial();
    this.fogWallMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.9, 7.6), this.fogWallMat);
    this.fogWallMesh.position.set(0, 3.8, -25.2);
    this.group.add(this.fogWallMesh);

    // Circular Cathedral Boss Arena (Center: (0, 0, -45), Radius: 18.2)
    const arenaFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(this.arenaRadius + 0.7, this.arenaRadius + 1.2, 0.14, 56),
      groundMat,
    );
    arenaFloor.position.set(this.arenaCenter.x, 0.05, this.arenaCenter.z);
    arenaFloor.receiveShadow = true;
    this.group.add(arenaFloor);

    // Carved ring of 14 towering Gothic Cathedral Columns around Boss Arena
    const colCount = 14;
    for (let i = 0; i < colCount; i++) {
      const a = (i / colCount) * Math.PI * 2;
      const cx = this.arenaCenter.x + Math.sin(a) * (this.arenaRadius + 0.4);
      const cz = this.arenaCenter.z + Math.cos(a) * (this.arenaRadius + 0.4);
      if (cz > -28.5 && Math.abs(cx) < 4.5) continue;
      const h = 7.2 + (i % 3) * 1.9;
      this.addGothicColumn(cx, cz, 0.95, h);
    }

    // 4 Interior Cover Columns + Arena Braziers
    const innerCols: [number, number][] = [
      [-9.5, -38.5],
      [9.5, -38.5],
      [-9.5, -52.5],
      [9.5, -52.5],
    ];
    for (const [ix, iz] of innerCols) {
      this.addGothicColumn(ix, iz, 0.88, 6.4);
    }
    this.addFireBrazier(-13.5, -45.0, true);
    this.addFireBrazier(13.5, -45.0, true);

    // Dramatic Boss Arena Central Lighting (shifts fiery crimson in Phase 2!)
    this.bossAmbientLight = new THREE.PointLight(0xe0954f, 3.0, 38, 1.25);
    this.bossAmbientLight.position.set(0, 6.8, -46);
    this.group.add(this.bossAmbientLight);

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

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 zenith = mix(vec3(0.035, 0.052, 0.095), vec3(0.11, 0.03, 0.03), uPhase2 * 0.55);
          vec3 horizon = mix(vec3(0.11, 0.145, 0.21), vec3(0.24, 0.09, 0.07), uPhase2 * 0.55);
          vec3 col = mix(horizon, zenith, pow(max(clamp(d.y * 1.45, 0.0, 1.0), 0.0001), 0.72));

          // Soft drifting gothic clouds
          vec2 cloudUv = d.xz / (max(d.y, 0.14) + 0.22) * 1.5 + vec2(uTime * 0.012, uTime * 0.005);
          float c = noise(cloudUv) * 0.6 + noise(cloudUv * 2.3 + 4.1) * 0.4;
          float cloudBand = smoothstep(0.42, 0.85, c) * smoothstep(0.02, 0.35, d.y) * smoothstep(0.95, 0.25, d.y);
          col += mix(vec3(0.10, 0.13, 0.19), vec3(0.28, 0.11, 0.08), uPhase2 * 0.6) * cloudBand * 0.55;

          // Giant luminous Souls Full Moon hovering behind the Boss Cathedral (-Z, slightly +X)
          vec3 moonDir = normalize(vec3(0.16, 0.32, -0.93));
          float mDot = dot(d, moonDir);
          float moonDisc = smoothstep(0.9942, 0.9960, mDot);
          float moonHalo = pow(max(mDot, 0.0001), 36.0) * 0.55 + pow(max(mDot, 0.0001), 6.0) * 0.18;
          vec3 moonColor = mix(vec3(0.88, 0.92, 1.0), vec3(1.0, 0.55, 0.35), uPhase2 * 0.65);
          col += moonColor * moonHalo;
          col = mix(col, moonColor * 1.65, moonDisc);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  private createFogGateMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.78 },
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
          float alpha = clamp((0.30 + mist * 0.48) * edgeFade * uIntensity, 0.0, 0.88);
          vec3 col = mix(vec3(0.68, 0.75, 0.86), vec3(0.96, 0.97, 1.0), mist);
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

    // Deep dark mortar base
    aCtx.fillStyle = '#17191d';
    aCtx.fillRect(0, 0, size, size);
    hCtx.fillStyle = '#181818';
    hCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#e8e8e8';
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
        const seed = (r * 37 + c * 91) % 29;
        const base = 38 + seed;
        const mossy = (r * 13 + c * 7) % 11 === 0;
        const damp = (r * 17 + c * 23) % 7 === 0;

        const colStr = mossy
          ? `rgb(${base - 2}, ${base + 8}, ${base - 4})`
          : `rgb(${base}, ${base + 2}, ${base + 6})`;

        const drawSlab = (sx: number) => {
          aCtx.fillStyle = colStr;
          aCtx.fillRect(sx + 3, y + 3, cw - 6, ch - 6);
          // Beveled highlight top/left rim
          aCtx.fillStyle = 'rgba(205, 212, 224, 0.08)';
          aCtx.fillRect(sx + 3, y + 3, cw - 6, 3);
          aCtx.fillRect(sx + 3, y + 3, 3, ch - 6);

          // Height slab (raised bevel for crisp normal map!)
          hCtx.fillStyle = '#808080';
          hCtx.fillRect(sx + 2, y + 2, cw - 4, ch - 4);
          hCtx.fillStyle = '#d4d4d4';
          hCtx.fillRect(sx + 5, y + 5, cw - 10, ch - 10);

          // Damp stones have lower roughness (reflect moonlight & torches!)
          rCtx.fillStyle = damp ? '#484848' : mossy ? '#e0e0e0' : '#b2b2b2';
          rCtx.fillRect(sx + 3, y + 3, cw - 6, ch - 6);
        };
        drawSlab(x);
        if (x + cw > size) drawSlab(x - size);
      }
    }

    // Subtle cracks & volcanic ash speckles
    for (let i = 0; i < 2400; i++) {
      const px = Math.random() * size;
      const py = Math.random() * size;
      const bright = Math.random() > 0.4;
      aCtx.fillStyle = bright ? 'rgba(185,180,174,0.09)' : 'rgba(8,9,12,0.16)';
      aCtx.fillRect(px, py, 2, 2);
      hCtx.fillStyle = bright ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.18)';
      hCtx.fillRect(px, py, 2, 2);
    }

    const normalCanvas = this.heightCanvasToNormalCanvas(cHeight, 3.4);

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

    aCtx.fillStyle = '#3c3f46';
    aCtx.fillRect(0, 0, size, size);
    hCtx.fillStyle = '#909090';
    hCtx.fillRect(0, 0, size, size);

    // Ashlar carved gothic blocks
    const rows = 6;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      aCtx.fillStyle = '#202227';
      aCtx.fillRect(0, y, size, 3);
      hCtx.fillStyle = '#282828';
      hCtx.fillRect(0, y, size, 4);
      const cols = 3;
      const cw = size / cols;
      const off = (r % 2) * (cw * 0.5);
      for (let c = 0; c < cols; c++) {
        const vx = (c * cw + off) % size;
        aCtx.fillStyle = '#202227';
        aCtx.fillRect(vx, y, 3, rh);
        hCtx.fillStyle = '#282828';
        hCtx.fillRect(vx, y, 4, rh);
      }
    }

    for (let i = 0; i < 1800; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      aCtx.fillStyle = Math.random() > 0.5 ? 'rgba(200,205,215,0.08)' : 'rgba(15,17,22,0.14)';
      aCtx.fillRect(x, y, 3, 2);
      hCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
      hCtx.fillRect(x, y, 2, 2);
    }

    const normalCanvas = this.heightCanvasToNormalCanvas(cHeight, 3.0);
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
    // Stepped carved plinth
    const plinth1 = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.55, 0.34, radius * 2.55), this.stoneMat);
    plinth1.position.set(x, 0.17, z);
    plinth1.castShadow = true;
    plinth1.receiveShadow = true;
    this.group.add(plinth1);

    const plinth2 = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.1, 0.28, radius * 2.1), this.stoneMat);
    plinth2.position.set(x, 0.48, z);
    plinth2.castShadow = true;
    plinth2.receiveShadow = true;
    this.group.add(plinth2);

    // Fluted gothic column shaft (12-sided ribbed shaft + vertical buttress ribs)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.86, radius * 0.96, height, 12), this.stoneMat);
    shaft.position.set(x, height * 0.5 + 0.58, z);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    this.group.add(shaft);

    // Carved capital collar at top
    const cap = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.25, 0.36, radius * 2.25), this.stoneMat);
    cap.position.set(x, height + 0.62, z);
    cap.castShadow = true;
    this.group.add(cap);

    this.obstacles.push({ x, z, r: radius + 0.16 });
  }

  private addBrokenGothicArch(z: number, halfSpan: number, springY: number): void {
    // Continuous carved stone Gothic arch ribs rooted directly into the pillar capitals!
    const radius = halfSpan - 0.1;
    // Left rib rises smoothly across past the apex; right rib fractures cleanly as an ancient ruin
    const leftArc = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.36, 10, 28, Math.PI * 0.56),
      this.stoneMat,
    );
    leftArc.position.set(0, springY, z);
    leftArc.rotation.z = Math.PI - Math.PI * 0.56;
    leftArc.castShadow = true;
    leftArc.receiveShadow = true;
    this.group.add(leftArc);

    const rightArc = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.36, 10, 18, Math.PI * 0.32),
      this.stoneMat,
    );
    rightArc.position.set(0, springY, z);
    rightArc.rotation.z = 0;
    rightArc.castShadow = true;
    rightArc.receiveShadow = true;
    this.group.add(rightArc);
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

    const flameMat = this.createFlameShaderMaterial(0xff6b16, 0xffe484);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95, 10, 6, true), flameMat);
    flame.position.set(x, 2.02, z);
    this.group.add(flame);

    let light: THREE.PointLight | undefined;
    if (withLight) {
      light = new THREE.PointLight(0xff8632, 4.4, 18, 1.45);
      light.position.set(x, 2.35, z);
      this.group.add(light);
    }

    this.braziers.push({
      light,
      flameMat,
      baseIntensity: 4.4,
      phase: x * 1.7 + z * 0.9,
      pos: new THREE.Vector3(x, 2.1, z),
    });
    this.obstacles.push({ x, z, r: 0.55 });
  }

  private addGravestones(): void {
    const spots: [number, number, number, number][] = [
      [-4.6, 8.2, 0.15, 0.95],
      [4.7, 7.6, -0.22, 1.15],
      [-5.2, -3.5, 0.35, 0.9],
      [5.1, -9.8, -0.18, 1.05],
      [-5.0, -15.6, 0.25, 1.2],
      [5.2, -17.2, -0.30, 0.85],
    ];
    for (const [gx, gz, rotY, h] of spots) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.55, h, 0.16), this.stoneMat);
      slab.position.set(gx, h * 0.5, gz);
      slab.rotation.set((Math.random() - 0.5) * 0.18, rotY, (Math.random() - 0.5) * 0.14);
      slab.castShadow = true;
      slab.receiveShadow = true;
      this.group.add(slab);
    }
  }

  private addDistantCathedralSilhouettes(): void {
    const silMat = new THREE.MeshBasicMaterial({ color: 0x101520, fog: true });
    const towers: [number, number, number, number][] = [
      [-28, -74, 4.5, 34],
      [26, -78, 5.0, 38],
      [-14, -84, 3.2, 28],
      [15, -82, 3.6, 30],
      [0, -90, 6.2, 44],
    ];
    for (const [tx, tz, w, h] of towers) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), silMat);
      body.position.set(tx, h * 0.5, tz);
      this.group.add(body);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(w * 0.68, h * 0.42, 4), silMat);
      spire.position.set(tx, h + h * 0.2, tz);
      spire.rotation.y = Math.PI / 4;
      this.group.add(spire);
    }
  }

  private addWitheredTree(x: number, z: number, scale: number): void {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * scale, 0.68 * scale, 5.8 * scale, 8), this.darkWoodMat);
    trunk.position.y = 2.9 * scale;
    trunk.castShadow = true;
    tree.add(trunk);

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + x;
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * scale, 0.22 * scale, 3.6 * scale, 6), this.darkWoodMat);
      branch.position.set(Math.cos(a) * 0.9 * scale, 5.0 * scale, Math.sin(a) * 0.9 * scale);
      branch.rotation.z = Math.cos(a) * -0.75;
      branch.rotation.x = Math.sin(a) * 0.75;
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
    this.skyMat.uniforms.uPhase2.value = active ? 1.0 : 0.0;
    if (active) {
      this.bossAmbientLight.color.setHex(0xff3418);
      this.bossAmbientLight.intensity = 6.2;
    } else {
      this.bossAmbientLight.color.setHex(0xe0954f);
      this.bossAmbientLight.intensity = 3.0;
    }
  }

  public update(time: number, bossFightActive: boolean): void {
    this.skyMat.uniforms.uTime.value = time;

    // Flicker bonfire flame & warm point light
    const targetFlameScale = this.bonfireLit ? 1.05 : 0.42;
    this.bonfireFlameMesh.scale.lerp(new THREE.Vector3(targetFlameScale, targetFlameScale, targetFlameScale), 0.08);
    this.bonfireFlameMat.uniforms.uTime.value = time;
    this.bonfireFlameMat.uniforms.uStrength.value = this.bonfireLit ? 1.35 : 0.65;

    const baseIntensity = this.bonfireLit ? 7.2 : 2.0;
    this.bonfireLight.intensity = baseIntensity + Math.sin(time * 9.5) * 0.55 + Math.cos(time * 15.2) * 0.30;

    // Animate colonnade fire braziers
    for (const b of this.braziers) {
      b.flameMat.uniforms.uTime.value = time + b.phase;
      if (b.light) {
        b.light.intensity = b.baseIntensity + Math.sin(time * 8.2 + b.phase) * 0.45 + Math.cos(time * 14.1 + b.phase) * 0.25;
      }
    }

    // Animated swirling mist Fog Gate
    this.fogWallMesh.visible = !this.fogGateCleared;
    if (this.fogWallMesh.visible) {
      this.fogWallMat.uniforms.uTime.value = time;
      this.fogWallMat.uniforms.uIntensity.value = bossFightActive ? 1.05 : 0.80;
    }
  }

  public resolveCollision(pos: THREE.Vector3, radius: number, bossFightActive: boolean): void {
    pos.y = 0;

    if (pos.z < -26.0 || bossFightActive) {
      const dx = pos.x - this.arenaCenter.x;
      const dz = pos.z - this.arenaCenter.z;
      const dist = Math.hypot(dx, dz);
      const maxR = this.arenaRadius - radius;
      if (dist > maxR && dist > 0.001) {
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
      pos.x = THREE.MathUtils.clamp(pos.x, -5.8 + radius, 5.8 - radius);
      pos.z = THREE.MathUtils.clamp(pos.z, -24.4 + radius, 13.6 - radius);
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
