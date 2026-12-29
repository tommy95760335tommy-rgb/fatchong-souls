import * as THREE from 'three';

interface SpriteParticle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  startScale: number;
  endScale: number;
  maxOpacity: number;
}

interface Shockwave {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  life: number;
  maxLife: number;
  maxRadius: number;
}

export class VfxSystem {
  private readonly particles: SpriteParticle[] = [];
  private readonly shockwaves: Shockwave[] = [];
  private readonly ambientEmbers: THREE.Points;
  private readonly ambientPositions: Float32Array;
  private readonly ambientSpeeds: Float32Array;

  private readonly glowTex: THREE.CanvasTexture;
  private readonly smokeTex: THREE.CanvasTexture;
  private readonly ringGeo = new THREE.PlaneGeometry(2, 2);
  private readonly impactFlashLight: THREE.PointLight;
  private impactFlashTimer = 0;
  private impactFlashPeak = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.glowTex = this.createRadialSpriteTexture(true);
    this.smokeTex = this.createRadialSpriteTexture(false);

    // Instant dynamic strike-flash light illuminating armor & stone floor on melee connect!
    this.impactFlashLight = new THREE.PointLight(0xffc978, 0, 12, 1.6);
    this.scene.add(this.impactFlashLight);

    // Atmospheric drifting glowing embers across the Ashen Sanctum
    const count = 340;
    this.ambientPositions = new Float32Array(count * 3);
    this.ambientSpeeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.ambientPositions[i * 3] = (Math.random() - 0.5) * 68;
      this.ambientPositions[i * 3 + 1] = Math.random() * 15;
      this.ambientPositions[i * 3 + 2] = 15 - Math.random() * 92;
      this.ambientSpeeds[i] = 0.28 + Math.random() * 0.72;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.ambientPositions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.glowTex,
      color: 0xffa64d,
      size: 0.34,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ambientEmbers = new THREE.Points(geo, mat);
    this.scene.add(this.ambientEmbers);
  }

  private createRadialSpriteTexture(brightCore: boolean): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
    if (brightCore) {
      grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
      grad.addColorStop(0.24, 'rgba(255,240,210,0.85)');
      grad.addColorStop(0.55, 'rgba(255,170,90,0.28)');
      grad.addColorStop(1.0, 'rgba(255,120,40,0.0)');
    } else {
      grad.addColorStop(0.0, 'rgba(235,230,222,0.58)');
      grad.addColorStop(0.45, 'rgba(205,198,188,0.28)');
      grad.addColorStop(1.0, 'rgba(180,175,168,0.0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private spawn(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    color: number,
    maxLife: number,
    startScale: number,
    endScale: number,
    gravity = -4.5,
    additive = true,
    maxOpacity = 0.92,
  ): void {
    const mat = new THREE.SpriteMaterial({
      map: additive ? this.glowTex : this.smokeTex,
      color,
      transparent: true,
      opacity: maxOpacity,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.setScalar(startScale);
    this.scene.add(sprite);
    this.particles.push({
      sprite,
      vel,
      life: maxLife,
      maxLife,
      gravity,
      startScale,
      endScale,
      maxOpacity,
    });
  }

  public spawnDustBathRoll(origin: THREE.Vector3): void {
    // Soft billowing volcanic bath-ash wisps + tiny golden ember flecks!
    for (let i = 0; i < 6; i++) {
      const p = origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.65, 0.22 + Math.random() * 0.24, (Math.random() - 0.5) * 0.65));
      const v = new THREE.Vector3((Math.random() - 0.5) * 1.9, 0.7 + Math.random() * 1.3, (Math.random() - 0.5) * 1.9);
      const isEmber = i === 0;
      this.spawn(
        p,
        v,
        isEmber ? 0xffaa44 : 0xd2ccc2,
        isEmber ? 0.58 : 0.62,
        isEmber ? 0.28 : 0.65,
        isEmber ? 0.05 : 1.75,
        isEmber ? -1.0 : -0.6,
        isEmber,
        isEmber ? 0.95 : 0.62,
      );
    }
  }

  public spawnHitSparks(pos: THREE.Vector3, heavy = false): void {
    const count = heavy ? 22 : 14;
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * (heavy ? 9.5 : 6.0),
        1.8 + Math.random() * (heavy ? 5.6 : 3.6),
        (Math.random() - 0.5) * (heavy ? 9.5 : 6.0),
      );
      const col = i % 3 === 0 ? 0xfff0c2 : 0xff7b28;
      this.spawn(pos, v, col, 0.36 + Math.random() * 0.28, heavy ? 0.52 : 0.34, 0.04, -10.5, true, 1.0);
    }
  }

  /** High-impact Souls melee strike: dynamic flash light + core flare + directional sparks + blood mist + shockwave */
  public spawnMeleeImpact(pos: THREE.Vector3, hitDir: THREE.Vector3, heavy = false): void {
    const dir = hitDir.lengthSq() > 0.001 ? hitDir.clone().normalize() : new THREE.Vector3(0, 0, -1);

    // 1. Instant bright strike-flash light illuminating enemy armor & flagstones
    this.impactFlashLight.position.copy(pos);
    this.impactFlashPeak = heavy ? 14.0 : 8.5;
    this.impactFlashLight.intensity = this.impactFlashPeak;
    this.impactFlashLight.color.setHex(heavy ? 0xffb354 : 0xffe0a8);
    this.impactFlashTimer = heavy ? 0.17 : 0.12;

    // 2. Crisp white-gold core contact flash sprite right on impact point
    this.spawn(
      pos.clone(),
      new THREE.Vector3(0, 0.3, 0),
      0xfff6dc,
      heavy ? 0.18 : 0.12,
      heavy ? 2.1 : 1.35,
      0.15,
      0,
      true,
      1.0,
    );

    // 3. Directional high-velocity metallic sparks spraying along the blade cut!
    const sparkCount = heavy ? 30 : 18;
    for (let i = 0; i < sparkCount; i++) {
      const spread = heavy ? 6.8 : 4.6;
      const forwardBoost = (heavy ? 6.5 : 4.2) * (0.4 + Math.random() * 0.9);
      const v = new THREE.Vector3(
        dir.x * forwardBoost + (Math.random() - 0.5) * spread,
        1.5 + Math.random() * (heavy ? 6.2 : 4.0),
        dir.z * forwardBoost + (Math.random() - 0.5) * spread,
      );
      const col = i % 3 === 0 ? 0xfff5d4 : i % 2 === 0 ? 0xff9232 : 0xff5a18;
      this.spawn(pos, v, col, 0.28 + Math.random() * 0.30, heavy ? 0.58 : 0.38, 0.03, -12.5, true, 1.0);
    }

    // 4. Visceral dark-crimson blood / ashen-mist spray away from impact
    const bloodCount = heavy ? 16 : 9;
    for (let i = 0; i < bloodCount; i++) {
      const v = new THREE.Vector3(
        dir.x * (2.6 + Math.random() * 3.8) + (Math.random() - 0.5) * 3.4,
        1.0 + Math.random() * 2.8,
        dir.z * (2.6 + Math.random() * 3.8) + (Math.random() - 0.5) * 3.4,
      );
      const col = i % 3 === 0 ? 0x5c0c0c : 0xa61616;
      this.spawn(pos, v, col, 0.36 + Math.random() * 0.24, heavy ? 0.56 : 0.38, heavy ? 0.95 : 0.65, -7.8, false, 0.88);
    }

    // 5. Crisp expanding impact shockwave ring
    this.spawnShockwave(
      new THREE.Vector3(pos.x, Math.max(0.16, pos.y * 0.15), pos.z),
      heavy ? 3.8 : 2.1,
      heavy ? 0xff8c30 : 0xffd28a,
      heavy ? 0.36 : 0.24,
    );
  }

  public spawnBloodImpact(pos: THREE.Vector3): void {
    for (let i = 0; i < 12; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 4.6, 1.3 + Math.random() * 2.8, (Math.random() - 0.5) * 4.6);
      this.spawn(pos, v, 0xb81a1a, 0.42 + Math.random() * 0.2, 0.42, 0.14, -8.5, false, 0.85);
    }
  }

  public spawnEstusHeal(pos: THREE.Vector3): void {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const p = pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.58, 0.22 + Math.random() * 0.5, Math.sin(a) * 0.58));
      const v = new THREE.Vector3(-Math.cos(a) * 0.35, 2.2 + Math.random() * 1.4, -Math.sin(a) * 0.35);
      this.spawn(p, v, i % 2 === 0 ? 0xffd466 : 0xfff3ba, 0.82, 0.42, 0.05, 0.45, true, 0.95);
    }
  }

  public spawnBonfireBurst(pos: THREE.Vector3): void {
    for (let i = 0; i < 28; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 3.8, 2.4 + Math.random() * 4.5, (Math.random() - 0.5) * 3.8);
      this.spawn(pos.clone().add(new THREE.Vector3(0, 0.5, 0)), v, i % 2 === 0 ? 0xff9d36 : 0xffe891, 0.95 + Math.random() * 0.5, 0.58, 0.04, 0.35, true, 1.0);
    }
    this.spawnShockwave(pos, 5.2, 0xffa63d, 0.78);
  }

  public spawnBossDeathBurst(pos: THREE.Vector3): void {
    for (let i = 0; i < 48; i++) {
      const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.0, Math.random() * 3.6, (Math.random() - 0.5) * 2.0));
      const v = new THREE.Vector3((Math.random() - 0.5) * 5.2, 1.8 + Math.random() * 5.2, (Math.random() - 0.5) * 5.2);
      this.spawn(p, v, i % 3 === 0 ? 0xffedb0 : 0xff7b28, 1.3 + Math.random() * 0.9, 0.72, 0.04, 0.65, true, 1.0);
    }
    this.spawnShockwave(pos, 10.5, 0xffc668, 1.15);
  }

  public spawnShockwave(pos: THREE.Vector3, maxRadius: number, color = 0xff6e24, duration = 0.58): void {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uProgress: { value: 0 },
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
        uniform float uProgress;
        varying vec2 vUv;
        void main() {
          float dist = length(vUv - 0.5) * 2.0;
          float ring = smoothstep(0.68, 0.90, dist) * smoothstep(1.0, 0.92, dist);
          float glow = smoothstep(0.42, 0.90, dist) * smoothstep(1.0, 0.88, dist) * 0.45;
          float fade = pow(max(1.0 - uProgress, 0.0001), 1.4);
          vec3 col = mix(uColor, vec3(1.0, 0.95, 0.8), ring * 0.55) * 1.8;
          gl_FragColor = vec4(col, (ring + glow) * fade);
        }
      `,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, pos.y + 0.14, pos.z);
    mesh.scale.setScalar(0.35);
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, mat, life: duration, maxLife: duration, maxRadius });
  }

  public spawnBonfireAmbient(pos: THREE.Vector3): void {
    const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.48, 0.42, (Math.random() - 0.5) * 0.48));
    const v = new THREE.Vector3((Math.random() - 0.5) * 0.45, 1.55 + Math.random() * 1.25, (Math.random() - 0.5) * 0.45);
    this.spawn(p, v, Math.random() > 0.38 ? 0xff8224 : 0xffe07d, 0.82 + Math.random() * 0.45, 0.34, 0.03, 0.55, true, 0.95);
  }

  public spawnPerfectGuardBurst(pos: THREE.Vector3, isBuckler = false): void {
    this.impactFlashLight.position.copy(pos);
    this.impactFlashPeak = isBuckler ? 16.0 : 12.0;
    this.impactFlashLight.intensity = this.impactFlashPeak;
    this.impactFlashLight.color.setHex(isBuckler ? 0xfff0c8 : 0xffd27a);
    this.impactFlashTimer = 0.22;

    this.spawn(pos.clone(), new THREE.Vector3(0, 0.2, 0), 0xffffff, 0.22, 2.3, 0.15, 0, true, 1.0);
    for (let i = 0; i < (isBuckler ? 26 : 18); i++) {
      const a = (i / (isBuckler ? 26 : 18)) * Math.PI * 2;
      const spd = 4.2 + Math.random() * 4.5;
      const v = new THREE.Vector3(Math.cos(a) * spd, 1.4 + Math.random() * 3.8, Math.sin(a) * spd);
      const col = isBuckler && i % 2 === 0 ? 0xe6e0d6 : i % 3 === 0 ? 0xffffff : 0xffca5a;
      this.spawn(pos, v, col, 0.36 + Math.random() * 0.24, isBuckler ? 0.62 : 0.42, 0.05, -6.5, !isBuckler || i % 2 === 1, 0.95);
    }
    this.spawnShockwave(new THREE.Vector3(pos.x, 0.25, pos.z), isBuckler ? 4.8 : 3.2, isBuckler ? 0xefe7d6 : 0xffd268, 0.42);
  }

  public spawnPerfectDodgeFlash(pos: THREE.Vector3): void {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const p = pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.5, 0.45 + Math.random() * 0.5, Math.sin(a) * 0.5));
      const v = new THREE.Vector3(Math.cos(a) * 2.8, 1.0 + Math.random() * 1.8, Math.sin(a) * 2.8);
      this.spawn(p, v, i % 2 === 0 ? 0xaef0ff : 0xffffff, 0.45, 0.46, 0.06, -1.2, true, 0.92);
    }
    this.spawnShockwave(new THREE.Vector3(pos.x, 0.18, pos.z), 3.4, 0x8be5ff, 0.36);
  }

  public spawnStanceBreakBurst(pos: THREE.Vector3): void {
    this.impactFlashLight.position.copy(pos);
    this.impactFlashPeak = 18.0;
    this.impactFlashLight.intensity = this.impactFlashPeak;
    this.impactFlashLight.color.setHex(0xffd25a);
    this.impactFlashTimer = 0.28;

    this.spawn(pos.clone(), new THREE.Vector3(0, 0.4, 0), 0xfff4c2, 0.34, 2.8, 0.2, 0, true, 1.0);
    for (let i = 0; i < 28; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 8.5, 2.0 + Math.random() * 5.2, (Math.random() - 0.5) * 8.5);
      this.spawn(pos, v, i % 2 === 0 ? 0xffe488 : 0xff9b28, 0.55 + Math.random() * 0.3, 0.55, 0.04, -7.0, true, 1.0);
    }
    this.spawnShockwave(new THREE.Vector3(pos.x, 0.2, pos.z), 5.8, 0xffcc4d, 0.55);
  }

  public spawnRiposteExplosion(pos: THREE.Vector3): void {
    this.impactFlashLight.position.copy(pos);
    this.impactFlashPeak = 22.0;
    this.impactFlashLight.intensity = this.impactFlashPeak;
    this.impactFlashLight.color.setHex(0xff7824);
    this.impactFlashTimer = 0.30;

    this.spawn(pos.clone(), new THREE.Vector3(0, 0.5, 0), 0xfff8dc, 0.28, 3.2, 0.2, 0, true, 1.0);
    for (let i = 0; i < 40; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 11.0, 2.2 + Math.random() * 6.5, (Math.random() - 0.5) * 11.0);
      const isBlood = i % 3 === 0;
      this.spawn(
        pos,
        v,
        isBlood ? 0xb51818 : i % 2 === 0 ? 0xffdb78 : 0xff621a,
        0.5 + Math.random() * 0.35,
        isBlood ? 0.65 : 0.62,
        isBlood ? 1.05 : 0.05,
        -10.0,
        !isBlood,
        0.95,
      );
    }
    this.spawnShockwave(new THREE.Vector3(pos.x, 0.22, pos.z), 7.2, 0xff7824, 0.52);
  }

  public spawnSpellTrail(pos: THREE.Vector3, color: number): void {
    this.spawn(
      pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.22, (Math.random() - 0.5) * 0.22, (Math.random() - 0.5) * 0.22)),
      new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8),
      color,
      0.34,
      0.42,
      0.04,
      0.2,
      true,
      0.85,
    );
  }

  public update(dt: number, time: number): void {
    if (this.impactFlashTimer > 0) {
      this.impactFlashTimer = Math.max(0, this.impactFlashTimer - dt);
      const frac = this.impactFlashTimer / 0.17;
      this.impactFlashLight.intensity = this.impactFlashPeak * Math.min(1, frac * frac);
    } else if (this.impactFlashLight.intensity > 0) {
      this.impactFlashLight.intensity = 0;
    }

    for (let i = 0; i < this.ambientSpeeds.length; i++) {
      const idx = i * 3;
      this.ambientPositions[idx] += Math.sin(time * 0.65 + i) * dt * 0.32;
      this.ambientPositions[idx + 1] += this.ambientSpeeds[i] * dt;
      if (this.ambientPositions[idx + 1] > 15) {
        this.ambientPositions[idx + 1] = 0.1;
      }
    }
    this.ambientEmbers.geometry.attributes.position.needsUpdate = true;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y += p.gravity * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      const t = 1 - p.life / p.maxLife;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      p.sprite.scale.setScalar(sc);
      p.sprite.material.opacity = Math.pow(1 - t, 1.2) * p.maxOpacity;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        s.mat.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = 1 - s.life / s.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      s.mesh.scale.setScalar(0.35 + eased * s.maxRadius);
      s.mat.uniforms.uProgress.value = t;
    }
  }
}
