import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  startScale: number;
  endScale: number;
}

interface Shockwave {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxRadius: number;
}

export class VfxSystem {
  private readonly particles: Particle[] = [];
  private readonly shockwaves: Shockwave[] = [];
  private readonly ambientEmbers: THREE.Points;
  private readonly ambientPositions: Float32Array;
  private readonly ambientSpeeds: Float32Array;

  private readonly sphereGeo = new THREE.SphereGeometry(0.11, 6, 6);
  private readonly ringGeo = new THREE.RingGeometry(0.76, 1.0, 32);

  constructor(private readonly scene: THREE.Scene) {
    // Atmospheric drifting ash & golden embers across the Ashen Sanctum
    const count = 260;
    this.ambientPositions = new Float32Array(count * 3);
    this.ambientSpeeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.ambientPositions[i * 3] = (Math.random() - 0.5) * 65;
      this.ambientPositions[i * 3 + 1] = Math.random() * 14;
      this.ambientPositions[i * 3 + 2] = 14 - Math.random() * 88;
      this.ambientSpeeds[i] = 0.25 + Math.random() * 0.65;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.ambientPositions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffa04a,
      size: 0.13,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ambientEmbers = new THREE.Points(geo, mat);
    this.scene.add(this.ambientEmbers);
  }

  private spawn(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    color: number,
    maxLife: number,
    startScale: number,
    endScale: number,
    gravity = -4.5,
    additive = false,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !additive,
    });
    const mesh = new THREE.Mesh(this.sphereGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel,
      life: maxLife,
      maxLife,
      gravity,
      startScale,
      endScale,
    });
  }

  public spawnDustBathRoll(origin: THREE.Vector3): void {
    // Volcanic bath ash puffs + tiny golden ember flecks!
    for (let i = 0; i < 6; i++) {
      const p = origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.18 + Math.random() * 0.25, (Math.random() - 0.5) * 0.6));
      const v = new THREE.Vector3((Math.random() - 0.5) * 2.2, 0.8 + Math.random() * 1.4, (Math.random() - 0.5) * 2.2);
      const isEmber = i === 0;
      this.spawn(p, v, isEmber ? 0xff9b3d : 0xc8c3ba, isEmber ? 0.55 : 0.48, isEmber ? 0.45 : 1.1, isEmber ? 0.1 : 2.3, -1.2, isEmber);
    }
  }

  public spawnHitSparks(pos: THREE.Vector3, heavy = false): void {
    const count = heavy ? 18 : 11;
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * (heavy ? 8.5 : 5.5),
        1.5 + Math.random() * (heavy ? 5.2 : 3.5),
        (Math.random() - 0.5) * (heavy ? 8.5 : 5.5),
      );
      const col = i % 3 === 0 ? 0xffe4a0 : 0xff6e24;
      this.spawn(pos, v, col, 0.35 + Math.random() * 0.25, heavy ? 0.9 : 0.6, 0.05, -9.8, true);
    }
  }

  public spawnBloodImpact(pos: THREE.Vector3): void {
    for (let i = 0; i < 10; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 4.5, 1.2 + Math.random() * 2.8, (Math.random() - 0.5) * 4.5);
      this.spawn(pos, v, 0x991616, 0.38 + Math.random() * 0.2, 0.75, 0.12, -8.5, false);
    }
  }

  public spawnEstusHeal(pos: THREE.Vector3): void {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const p = pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.55, 0.25 + Math.random() * 0.5, Math.sin(a) * 0.55));
      const v = new THREE.Vector3(-Math.cos(a) * 0.4, 2.0 + Math.random() * 1.4, -Math.sin(a) * 0.4);
      this.spawn(p, v, i % 2 === 0 ? 0xf5c85b : 0xffe99e, 0.75, 0.65, 0.08, 0.5, true);
    }
  }

  public spawnBonfireBurst(pos: THREE.Vector3): void {
    for (let i = 0; i < 24; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 3.5, 2.2 + Math.random() * 4.2, (Math.random() - 0.5) * 3.5);
      this.spawn(pos.clone().add(new THREE.Vector3(0, 0.5, 0)), v, i % 2 === 0 ? 0xff9a33 : 0xffe07d, 0.9 + Math.random() * 0.5, 0.9, 0.05, 0.4, true);
    }
    this.spawnShockwave(pos, 4.5, 0xff9d3b, 0.75);
  }

  public spawnBossDeathBurst(pos: THREE.Vector3): void {
    for (let i = 0; i < 42; i++) {
      const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.8, Math.random() * 3.4, (Math.random() - 0.5) * 1.8));
      const v = new THREE.Vector3((Math.random() - 0.5) * 4.8, 1.5 + Math.random() * 4.8, (Math.random() - 0.5) * 4.8);
      this.spawn(p, v, i % 3 === 0 ? 0xffe59e : 0xff7729, 1.2 + Math.random() * 0.9, 1.1, 0.04, 0.6, true);
    }
    this.spawnShockwave(pos, 9.5, 0xf2ba5c, 1.1);
  }

  public spawnShockwave(pos: THREE.Vector3, maxRadius: number, color = 0xff6e24, duration = 0.55): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, pos.y + 0.12, pos.z);
    mesh.scale.setScalar(0.3);
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, life: duration, maxLife: duration, maxRadius });
  }

  public spawnBonfireAmbient(pos: THREE.Vector3): void {
    const p = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.45, 0.35, (Math.random() - 0.5) * 0.45));
    const v = new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.4 + Math.random() * 1.1, (Math.random() - 0.5) * 0.4);
    this.spawn(p, v, Math.random() > 0.4 ? 0xff7d24 : 0xffd269, 0.75 + Math.random() * 0.4, 0.65, 0.05, 0.6, true);
  }

  public update(dt: number, time: number): void {
    // Drift ambient embers gently upward and sideways
    for (let i = 0; i < this.ambientSpeeds.length; i++) {
      const idx = i * 3;
      this.ambientPositions[idx] += Math.sin(time * 0.6 + i) * dt * 0.28;
      this.ambientPositions[idx + 1] += this.ambientSpeeds[i] * dt;
      if (this.ambientPositions[idx + 1] > 14) {
        this.ambientPositions[idx + 1] = 0.1;
      }
    }
    this.ambientEmbers.geometry.attributes.position.needsUpdate = true;

    // Update active burst particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y += p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const t = 1 - p.life / p.maxLife;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      p.mesh.scale.setScalar(sc);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
    }

    // Update shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = 1 - s.life / s.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      s.mesh.scale.setScalar(0.3 + eased * s.maxRadius);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
    }
  }
}
