import * as THREE from 'three';
import { LockableTarget } from '../engine/CameraRig';
import { PlayerAttackHitbox } from './FatChongPlayer';
import { VfxSystem } from '../vfx/VfxSystem';
import { SoundEngine } from '../audio/SoundEngine';

type HollowState = 'idle' | 'chase' | 'windup' | 'swing' | 'recover' | 'stagger' | 'dead';

export class HollowEnemy implements LockableTarget {
  public readonly isBoss = false;
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  public readonly spawnPos: THREE.Vector3;
  public readonly radius = 0.62;

  public maxHp = 85;
  public hp = 85;
  public readonly soulReward = 250;

  private state: HollowState = 'idle';
  private stateTimer = 0;
  private facingYaw = 0;
  private lastHitSwingId = -1;
  private attackHitApplied = false;
  private attackCooldown = 0;

  private torsoPivot: THREE.Object3D | null = null;
  private rightArmPivot: THREE.Object3D | null = null;
  private flashMaterials: { mat: THREE.MeshStandardMaterial; origEmissive: THREE.Color; origIntensity: number }[] = [];
  private hitFlashTimer = 0;

  constructor(
    public readonly id: string,
    modelClone: THREE.Object3D,
    spawn: THREE.Vector3,
    private readonly vfx: VfxSystem,
    private readonly sound: SoundEngine,
    private readonly onKilled: (souls: number) => void,
    private readonly onHitPlayer: (dmg: number, fromPos: THREE.Vector3, heavy: boolean) => void,
  ) {
    this.spawnPos = spawn.clone();
    this.position.copy(spawn);

    modelClone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const std = mesh.material as THREE.MeshStandardMaterial;
        if (std && std.emissive && (!std.name || !std.name.includes('Eye'))) {
          // Clone material per enemy instance so hit-flash only affects the struck Hollow!
          const cloned = std.clone();
          mesh.material = cloned;
          this.flashMaterials.push({
            mat: cloned,
            origEmissive: cloned.emissive.clone(),
            origIntensity: cloned.emissiveIntensity ?? 1,
          });
        }
      }
      if (o.name === 'Torso_Pivot') this.torsoPivot = o;
      if (o.name === 'RightArm_Pivot') this.rightArmPivot = o;
    });

    this.group.add(modelClone);
    this.group.position.copy(this.position);
  }

  public isAlive(): boolean {
    return this.state !== 'dead';
  }

  public getPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.position);
  }

  public getLockPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + 1.35, this.position.z);
  }

  public reset(): void {
    this.position.copy(this.spawnPos);
    this.hp = this.maxHp;
    this.state = 'idle';
    this.stateTimer = 0;
    this.facingYaw = 0;
    this.lastHitSwingId = -1;
    this.attackCooldown = 0;
    this.hitFlashTimer = 0;
    for (const f of this.flashMaterials) {
      f.mat.emissive.copy(f.origEmissive);
      f.mat.emissiveIntensity = f.origIntensity;
    }
    this.group.visible = true;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, 0, 0);
  }

  public checkPlayerHit(hitbox: PlayerAttackHitbox): { hit: boolean; killed: boolean } {
    if (!this.isAlive() || !hitbox.active) return { hit: false, killed: false };
    if (this.lastHitSwingId === hitbox.swingId) return { hit: false, killed: false };
    const dx = this.position.x - hitbox.center.x;
    const dz = this.position.z - hitbox.center.z;
    const hitDist = this.radius + hitbox.radius;
    if (dx * dx + dz * dz <= hitDist * hitDist) {
      this.lastHitSwingId = hitbox.swingId;
      this.hp = Math.max(0, this.hp - hitbox.damage);
      this.sound.playHitImpact(hitbox.heavy);

      // Visceral directional impact burst + armor hit-flash!
      const hitDir = new THREE.Vector3(dx, 0, dz);
      const hitPos = this.position.clone().add(new THREE.Vector3(0, 1.18, 0));
      this.vfx.spawnMeleeImpact(hitPos, hitDir, hitbox.heavy);
      this.hitFlashTimer = hitbox.heavy ? 0.16 : 0.12;
      for (const f of this.flashMaterials) {
        f.mat.emissive.setHex(hitbox.heavy ? 0xffaa44 : 0xffe4b8);
        f.mat.emissiveIntensity = hitbox.heavy ? 1.85 : 1.35;
      }

      // Crisp knockback
      if (hitDir.lengthSq() > 0.001) {
        hitDir.normalize();
        this.position.addScaledVector(hitDir, hitbox.heavy ? 0.92 : 0.45);
      }

      const killed = this.hp <= 0;
      if (killed) {
        this.state = 'dead';
        this.stateTimer = 0;
        this.vfx.spawnBonfireBurst(this.position);
        this.onKilled(this.soulReward);
      } else {
        this.state = 'stagger';
        this.stateTimer = 0;
      }
      return { hit: true, killed };
    }
    return { hit: false, killed: false };
  }

  public update(
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    resolveCollision: (pos: THREE.Vector3, radius: number) => void,
  ): void {
    this.stateTimer += dt;
    if (this.attackCooldown > 0) this.attackCooldown -= dt;

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      if (this.hitFlashTimer <= 0) {
        for (const f of this.flashMaterials) {
          f.mat.emissive.copy(f.origEmissive);
          f.mat.emissiveIntensity = f.origIntensity;
        }
      }
    }

    if (this.state === 'dead') {
      const t = Math.min(1, this.stateTimer / 0.8);
      this.group.rotation.x = -t * (Math.PI * 0.48);
      if (this.stateTimer > 1.8) {
        this.group.visible = false;
      }
      return;
    }

    const toPlayer = new THREE.Vector3().subVectors(playerPos, this.position).setY(0);
    const dist = toPlayer.length();
    const desiredYaw = Math.atan2(toPlayer.x, toPlayer.z);

    if (this.state === 'stagger') {
      if (this.stateTimer >= 0.42) {
        this.state = 'chase';
        this.stateTimer = 0;
      }
    } else if (this.state === 'windup') {
      this.rotateToward(desiredYaw, dt * 6);
      if (this.stateTimer >= 0.56) {
        this.state = 'swing';
        this.stateTimer = 0;
        this.attackHitApplied = false;
        this.sound.playSwordSwing(false);
      }
    } else if (this.state === 'swing') {
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
      this.position.addScaledVector(fwd, 3.2 * dt);
      if (!this.attackHitApplied && this.stateTimer >= 0.12 && this.stateTimer <= 0.28) {
        if (dist <= 2.35 && playerAlive) {
          this.attackHitApplied = true;
          this.onHitPlayer(20, this.position, false);
        }
      }
      if (this.stateTimer >= 0.36) {
        this.state = 'recover';
        this.stateTimer = 0;
      }
    } else if (this.state === 'recover') {
      if (this.stateTimer >= 0.65) {
        this.state = 'chase';
        this.stateTimer = 0;
        this.attackCooldown = 0.7;
      }
    } else if (playerAlive && dist < 11.5) {
      this.state = 'chase';
      this.rotateToward(desiredYaw, dt * 7);
      if (dist > 2.0) {
        const dir = toPlayer.normalize();
        this.position.addScaledVector(dir, 2.85 * dt);
      } else if (this.attackCooldown <= 0) {
        this.state = 'windup';
        this.stateTimer = 0;
      }
    } else {
      this.state = 'idle';
    }

    resolveCollision(this.position, this.radius);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;

    // Procedural animation on Blender pivots
    if (this.rightArmPivot && this.torsoPivot) {
      if (this.state === 'windup') {
        const w = Math.min(1, this.stateTimer / 0.56);
        this.rightArmPivot.rotation.x = -1.65 * w;
        this.torsoPivot.rotation.x = -0.18 * w;
      } else if (this.state === 'swing') {
        const s = Math.min(1, this.stateTimer / 0.36);
        this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(-1.65, 1.35, s);
        this.torsoPivot.rotation.x = THREE.MathUtils.lerp(-0.18, 0.28, s);
      } else if (this.state === 'stagger') {
        this.torsoPivot.rotation.x = -0.35 * Math.sin(Math.min(1, this.stateTimer / 0.42) * Math.PI);
        this.rightArmPivot.rotation.x = -0.3;
      } else {
        const sway = Math.sin(time * (this.state === 'chase' ? 6.5 : 2.0));
        this.rightArmPivot.rotation.x = sway * 0.14;
        this.torsoPivot.rotation.x = this.state === 'chase' ? 0.12 : 0.04;
      }
    }
  }

  private rotateToward(targetYaw: number, step: number): void {
    let diff = targetYaw - this.facingYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facingYaw += diff * Math.min(1, step);
  }
}
