import * as THREE from 'three';
import { VfxSystem } from '../vfx/VfxSystem';

export interface ProjectileHitTarget {
  isAlive(): boolean;
  getPosition(out: THREE.Vector3): THREE.Vector3;
  readonly radius: number;
}

export interface ActiveProjectile {
  id: number;
  owner: 'player' | 'enemy';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  damage: number;
  stanceDamage: number;
  heavy: boolean;
  color: number;
  life: number;
  homingTarget: ProjectileHitTarget | null;
  homingTurnRate: number;
  mesh: THREE.Group;
  trailTimer: number;
}

export class ProjectileSystem {
  public readonly projectiles: ActiveProjectile[] = [];
  private nextId = 1;
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpDesired = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly vfx: VfxSystem,
  ) {}

  public spawnProjectile(opts: {
    owner: 'player' | 'enemy';
    origin: THREE.Vector3;
    direction: THREE.Vector3;
    speed: number;
    radius: number;
    damage: number;
    stanceDamage: number;
    heavy: boolean;
    color: number;
    life?: number;
    shape?: 'orb' | 'crescent';
    homingTarget?: ProjectileHitTarget | null;
    homingTurnRate?: number;
  }): void {
    const group = new THREE.Group();
    const dir = opts.direction.clone().setY(0).normalize();
    if (dir.lengthSq() < 0.001) dir.set(0, 0, -1);

    if (opts.shape === 'crescent') {
      const geo = new THREE.TorusGeometry(opts.radius * 1.15, 0.14, 8, 22, Math.PI * 0.95);
      const mat = new THREE.MeshBasicMaterial({
        color: opts.color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const arc = new THREE.Mesh(geo, mat);
      arc.rotation.x = Math.PI / 2;
      arc.rotation.z = -Math.PI * 0.48;
      group.add(arc);

      const coreGeo = new THREE.TorusGeometry(opts.radius * 1.15, 0.06, 6, 18, Math.PI * 0.9);
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.rotation.copy(arc.rotation);
      group.add(core);
      group.rotation.y = Math.atan2(dir.x, dir.z);
    } else {
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(opts.radius * 0.55, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(opts.radius * 0.95, 12, 12),
        new THREE.MeshBasicMaterial({
          color: opts.color,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      group.add(core, halo);
    }

    group.position.copy(opts.origin);
    this.scene.add(group);

    this.projectiles.push({
      id: this.nextId++,
      owner: opts.owner,
      pos: opts.origin.clone(),
      vel: dir.multiplyScalar(opts.speed),
      radius: opts.radius,
      damage: opts.damage,
      stanceDamage: opts.stanceDamage,
      heavy: opts.heavy,
      color: opts.color,
      life: opts.life ?? 2.6,
      homingTarget: opts.homingTarget ?? null,
      homingTurnRate: opts.homingTurnRate ?? 0,
      mesh: group,
      trailTimer: 0,
    });
  }

  public removeAt(index: number): void {
    const p = this.projectiles[index];
    if (!p) return;
    this.scene.remove(p.mesh);
    p.mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mt) => mt.dispose());
      }
    });
    this.projectiles.splice(index, 1);
  }

  public clearAll(): void {
    while (this.projectiles.length > 0) {
      this.removeAt(this.projectiles.length - 1);
    }
  }

  public update(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.removeAt(i);
        continue;
      }

      if (p.homingTarget && p.homingTarget.isAlive() && p.homingTurnRate > 0) {
        p.homingTarget.getPosition(this.tmpTargetPos);
        this.tmpDesired.set(this.tmpTargetPos.x - p.pos.x, 0, this.tmpTargetPos.z - p.pos.z);
        if (this.tmpDesired.lengthSq() > 0.04) {
          const speed = p.vel.length();
          this.tmpDesired.normalize().multiplyScalar(speed);
          p.vel.lerp(this.tmpDesired, Math.min(1, dt * p.homingTurnRate));
          p.vel.normalize().multiplyScalar(speed);
        }
      }

      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      if (p.vel.lengthSq() > 0.01) {
        p.mesh.rotation.y = Math.atan2(p.vel.x, p.vel.z);
      }

      p.trailTimer += dt;
      if (p.trailTimer >= 0.045) {
        p.trailTimer = 0;
        this.vfx.spawnSpellTrail(p.pos, p.color);
      }
    }
  }
}
