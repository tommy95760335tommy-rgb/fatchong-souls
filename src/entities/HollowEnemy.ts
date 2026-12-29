import * as THREE from 'three';
import { LockableTarget } from '../engine/CameraRig';
import { DamageOutcome, PlayerAttackHitbox } from './FatChongPlayer';
import { VfxSystem } from '../vfx/VfxSystem';
import { SoundEngine } from '../audio/SoundEngine';
import { ProjectileSystem } from '../combat/ProjectileSystem';

export type EnemyVariant = 'hollow' | 'sentinel' | 'acolyte';
type HollowState = 'idle' | 'chase' | 'windup' | 'swing' | 'windup2' | 'swing2' | 'cast' | 'recover' | 'stagger' | 'stanceBroken' | 'dead';

export interface EnemyHitResult {
  hit: boolean;
  dmg: number;
  stanceBroken: boolean;
  killed: boolean;
}

export class HollowEnemy implements LockableTarget {
  public readonly isBoss = false;
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  public readonly spawnPos: THREE.Vector3;
  public readonly radius: number;

  public maxHp: number;
  public hp: number;
  public maxStance: number;
  public stanceDamage = 0;
  public readonly soulReward: number;
  public readonly dropItemId?: string;
  public readonly label: string;

  private state: HollowState = 'idle';
  private stateTimer = 0;
  private stanceDecayDelay = 0;
  private facingYaw = 0;
  private lastHitSwingId = -1;
  private attackHitApplied = false;
  private attackCooldown = 0;

  private torsoPivot: THREE.Object3D | null = null;
  private rightArmPivot: THREE.Object3D | null = null;
  private flashMaterials: { mat: THREE.MeshStandardMaterial; origEmissive: THREE.Color; origIntensity: number }[] = [];
  private hitFlashTimer = 0;
  private readonly critWeakpointMesh: THREE.Mesh;

  constructor(
    public readonly id: string,
    public readonly variant: EnemyVariant,
    modelClone: THREE.Object3D,
    spawn: THREE.Vector3,
    private readonly vfx: VfxSystem,
    private readonly sound: SoundEngine,
    private readonly projectiles: ProjectileSystem,
    private readonly onKilled: (souls: number, dropItemId?: string) => void,
    private readonly onHitPlayer: (dmg: number, fromPos: THREE.Vector3, heavy: boolean) => DamageOutcome,
    private readonly onStanceBreakCallout: (label: string) => void,
  ) {
    this.spawnPos = spawn.clone();
    this.position.copy(spawn);

    if (variant === 'sentinel') {
      this.label = '灰燼重裝哨兵';
      this.maxHp = 210;
      this.maxStance = 90;
      this.soulReward = 650;
      this.radius = 0.78;
      this.dropItemId = 'smithing_stone_2';
      modelClone.scale.setScalar(1.28);
    } else if (variant === 'acolyte') {
      this.label = '星火空洞祭司';
      this.maxHp = 145;
      this.maxStance = 60;
      this.soulReward = 550;
      this.radius = 0.64;
      this.dropItemId = 'smithing_stone_1';
      modelClone.scale.setScalar(1.06);
    } else {
      this.label = '枯枝空洞兵';
      this.maxHp = 95;
      this.maxStance = 55;
      this.soulReward = 260;
      this.radius = 0.62;
    }
    this.hp = this.maxHp;

    modelClone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const std = mesh.material as THREE.MeshStandardMaterial;
        if (std && std.emissive && (!std.name || !std.name.includes('Eye'))) {
          const cloned = std.clone();
          if (variant === 'sentinel') {
            cloned.color.multiplyScalar(0.88);
            cloned.emissive.setHex(0x2e0f07);
            cloned.emissiveIntensity = 0.45;
          } else if (variant === 'acolyte') {
            cloned.color.offsetHSL(0.55, 0.1, -0.05);
            cloned.emissive.setHex(0x1b1238);
            cloned.emissiveIntensity = 0.65;
          }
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

    // Golden Elden Ring Stance-Broken Riposte Weakpoint core on chest
    this.critWeakpointMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffd25a,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.critWeakpointMesh.position.set(0, 1.05, 0.42);
    this.critWeakpointMesh.visible = false;
    this.group.add(this.critWeakpointMesh);

    this.group.add(modelClone);
    this.group.position.copy(this.position);
  }

  public isAlive(): boolean {
    return this.state !== 'dead';
  }

  public isStanceBroken(): boolean {
    return this.state === 'stanceBroken';
  }

  public getStanceRatio(): number {
    return Math.min(1, this.stanceDamage / this.maxStance);
  }

  public getPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.position);
  }

  public getLockPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + (this.variant === 'sentinel' ? 1.65 : 1.35), this.position.z);
  }

  public canBeRiposted(playerPos: THREE.Vector3): boolean {
    if (this.state !== 'stanceBroken') return false;
    return this.position.distanceTo(playerPos) <= 2.65;
  }

  public reset(): void {
    this.position.copy(this.spawnPos);
    this.hp = this.maxHp;
    this.stanceDamage = 0;
    this.stanceDecayDelay = 0;
    this.state = 'idle';
    this.stateTimer = 0;
    this.facingYaw = 0;
    this.lastHitSwingId = -1;
    this.attackCooldown = 0;
    this.hitFlashTimer = 0;
    this.critWeakpointMesh.visible = false;
    for (const f of this.flashMaterials) {
      f.mat.emissive.copy(f.origEmissive);
      f.mat.emissiveIntensity = f.origIntensity;
    }
    this.group.visible = true;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, 0, 0);
  }

  public applyStanceDamage(amount: number): boolean {
    if (!this.isAlive() || this.state === 'stanceBroken' || amount <= 0) return false;
    this.stanceDamage += amount;
    this.stanceDecayDelay = 5.5;
    if (this.stanceDamage >= this.maxStance) {
      this.stanceDamage = this.maxStance;
      this.state = 'stanceBroken';
      this.stateTimer = 0;
      this.critWeakpointMesh.visible = true;
      this.sound.playStanceBreak();
      this.vfx.spawnStanceBreakBurst(this.position.clone().add(new THREE.Vector3(0, 1.2, 0)));
      this.onStanceBreakCallout(this.label);
      return true;
    }
    return false;
  }

  public receiveRiposte(damage: number): { killed: boolean; dmg: number } {
    if (!this.isAlive()) return { killed: false, dmg: 0 };
    this.hp = Math.max(0, this.hp - damage);
    this.stanceDamage = 0;
    this.critWeakpointMesh.visible = false;
    this.vfx.spawnRiposteExplosion(this.position.clone().add(new THREE.Vector3(0, 1.15, 0)));
    const killed = this.hp <= 0;
    if (killed) {
      this.state = 'dead';
      this.stateTimer = 0;
      this.vfx.spawnBonfireBurst(this.position);
      this.onKilled(this.soulReward, this.dropItemId);
    } else {
      this.state = 'recover';
      this.stateTimer = 0;
      this.attackCooldown = 0.8;
    }
    return { killed, dmg: damage };
  }

  public takeDirectHit(
    damage: number,
    stanceDamage: number,
    heavy: boolean,
    fromPos: THREE.Vector3,
  ): EnemyHitResult {
    if (!this.isAlive()) return { hit: false, dmg: 0, stanceBroken: false, killed: false };
    const bonus = this.state === 'stanceBroken' ? 1.35 : 1.0;
    const finalDmg = Math.round(damage * bonus);
    this.hp = Math.max(0, this.hp - finalDmg);
    this.sound.playHitImpact(heavy);

    const hitDir = new THREE.Vector3(this.position.x - fromPos.x, 0, this.position.z - fromPos.z);
    const hitPos = this.position.clone().add(new THREE.Vector3(0, 1.18, 0));
    this.vfx.spawnMeleeImpact(hitPos, hitDir, heavy);
    this.hitFlashTimer = heavy ? 0.16 : 0.12;
    for (const f of this.flashMaterials) {
      f.mat.emissive.setHex(heavy ? 0xffaa44 : 0xffe4b8);
      f.mat.emissiveIntensity = heavy ? 1.85 : 1.35;
    }

    if (hitDir.lengthSq() > 0.001) {
      hitDir.normalize();
      const kbMult = this.variant === 'sentinel' ? 0.45 : 1.0;
      this.position.addScaledVector(hitDir, (heavy ? 0.92 : 0.45) * kbMult);
    }

    const killed = this.hp <= 0;
    let stanceBroken = false;
    if (killed) {
      this.state = 'dead';
      this.stateTimer = 0;
      this.critWeakpointMesh.visible = false;
      this.vfx.spawnBonfireBurst(this.position);
      this.onKilled(this.soulReward, this.dropItemId);
    } else if (this.state !== 'stanceBroken') {
      stanceBroken = this.applyStanceDamage(stanceDamage);
      if (!stanceBroken && (this.variant !== 'sentinel' || heavy)) {
        this.state = 'stagger';
        this.stateTimer = 0;
      }
    }
    return { hit: true, dmg: finalDmg, stanceBroken, killed };
  }

  public checkPlayerHit(hitbox: PlayerAttackHitbox): EnemyHitResult {
    if (!this.isAlive() || !hitbox.active) return { hit: false, dmg: 0, stanceBroken: false, killed: false };
    if (this.lastHitSwingId === hitbox.swingId) return { hit: false, dmg: 0, stanceBroken: false, killed: false };
    const dx = this.position.x - hitbox.center.x;
    const dz = this.position.z - hitbox.center.z;
    const hitDist = this.radius + hitbox.radius;
    if (dx * dx + dz * dz <= hitDist * hitDist) {
      this.lastHitSwingId = hitbox.swingId;
      return this.takeDirectHit(hitbox.damage, hitbox.stagger, hitbox.heavy, hitbox.center);
    }
    return { hit: false, dmg: 0, stanceBroken: false, killed: false };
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

    // Elden Ring stance regeneration after 5.5s without taking stance damage
    if (this.state !== 'stanceBroken' && this.stanceDamage > 0) {
      if (this.stanceDecayDelay > 0) {
        this.stanceDecayDelay -= dt;
      } else {
        this.stanceDamage = Math.max(0, this.stanceDamage - 14 * dt);
      }
    }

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

    if (this.critWeakpointMesh.visible) {
      this.critWeakpointMesh.rotation.y = time * 4.2;
      const pulse = 0.85 + Math.sin(time * 9.0) * 0.25;
      this.critWeakpointMesh.scale.setScalar(pulse);
    }

    const toPlayer = new THREE.Vector3().subVectors(playerPos, this.position).setY(0);
    const dist = toPlayer.length();
    const desiredYaw = Math.atan2(toPlayer.x, toPlayer.z);

    if (this.state === 'stanceBroken') {
      if (this.stateTimer >= 3.4) {
        this.stanceDamage = 0;
        this.critWeakpointMesh.visible = false;
        this.state = 'chase';
        this.stateTimer = 0;
        this.attackCooldown = 0.45;
      }
    } else if (this.state === 'stagger') {
      if (this.stateTimer >= 0.40) {
        this.state = 'chase';
        this.stateTimer = 0;
      }
    } else if (this.state === 'cast') {
      this.rotateToward(desiredYaw, dt * 7);
      if (!this.attackHitApplied && this.stateTimer >= 0.62) {
        this.attackHitApplied = true;
        this.sound.playSpellCast();
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.projectiles.spawnProjectile({
          owner: 'enemy',
          origin: this.position.clone().add(new THREE.Vector3(0, 1.35, 0)).addScaledVector(fwd, 0.7),
          direction: fwd,
          speed: 11.0,
          radius: 0.42,
          damage: 24,
          stanceDamage: 0,
          heavy: false,
          color: 0xa46eff,
          life: 3.0,
          shape: 'orb',
        });
      }
      if (this.stateTimer >= 1.15) {
        this.state = 'recover';
        this.stateTimer = 0;
        this.attackCooldown = 1.35;
      }
    } else if (this.state === 'windup') {
      this.rotateToward(desiredYaw, dt * 6);
      const windDur = this.variant === 'sentinel' ? 0.58 : 0.54;
      if (this.stateTimer >= windDur) {
        this.state = 'swing';
        this.stateTimer = 0;
        this.attackHitApplied = false;
        this.sound.playSwordSwing(this.variant === 'sentinel');
      }
    } else if (this.state === 'swing') {
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
      this.position.addScaledVector(fwd, (this.variant === 'sentinel' ? 4.2 : 3.2) * dt);
      const hitReach = this.variant === 'sentinel' ? 2.95 : 2.35;
      if (!this.attackHitApplied && this.stateTimer >= 0.10 && this.stateTimer <= 0.28) {
        if (dist <= hitReach && playerAlive) {
          this.attackHitApplied = true;
          const res = this.onHitPlayer(this.variant === 'sentinel' ? 28 : 20, this.position, this.variant === 'sentinel');
          if (res.kind === 'perfectGuard' && res.counterStanceDamage > 0) {
            this.applyStanceDamage(res.counterStanceDamage);
          }
        }
      }
      if (this.stateTimer >= 0.36) {
        if (this.variant === 'sentinel' && dist <= 4.2 && playerAlive) {
          this.state = 'windup2';
          this.stateTimer = 0;
        } else {
          this.state = 'recover';
          this.stateTimer = 0;
        }
      }
    } else if (this.state === 'windup2') {
      this.rotateToward(desiredYaw, dt * 6);
      if (this.stateTimer >= 0.45) {
        this.state = 'swing2';
        this.stateTimer = 0;
        this.attackHitApplied = false;
        this.sound.playSwordSwing(true);
      }
    } else if (this.state === 'swing2') {
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
      this.position.addScaledVector(fwd, 5.2 * dt);
      if (!this.attackHitApplied && this.stateTimer >= 0.12 && this.stateTimer <= 0.30) {
        if (dist <= 3.1 && playerAlive) {
          this.attackHitApplied = true;
          const res = this.onHitPlayer(34, this.position, true);
          if (res.kind === 'perfectGuard' && res.counterStanceDamage > 0) {
            this.applyStanceDamage(res.counterStanceDamage);
          }
        }
      }
      if (this.stateTimer >= 0.42) {
        this.state = 'recover';
        this.stateTimer = 0;
      }
    } else if (this.state === 'recover') {
      if (this.stateTimer >= 0.65) {
        this.state = 'chase';
        this.stateTimer = 0;
        this.attackCooldown = this.variant === 'sentinel' ? 0.65 : 0.72;
      }
    } else if (playerAlive && dist < (this.variant === 'acolyte' ? 14.5 : 11.8)) {
      this.state = 'chase';
      this.rotateToward(desiredYaw, dt * 7);
      if (this.variant === 'acolyte' && dist > 4.2 && dist < 13.5 && this.attackCooldown <= 0) {
        this.state = 'cast';
        this.stateTimer = 0;
        this.attackHitApplied = false;
      } else if (dist > (this.variant === 'sentinel' ? 2.55 : 2.0)) {
        const dir = toPlayer.normalize();
        const moveSpd = this.variant === 'sentinel' ? 3.2 : 2.85;
        this.position.addScaledVector(dir, moveSpd * dt);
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
      if (this.state === 'stanceBroken') {
        this.torsoPivot.rotation.x = 0.56;
        this.rightArmPivot.rotation.x = 0.52;
      } else if (this.state === 'windup' || this.state === 'windup2') {
        const w = Math.min(1, this.stateTimer / 0.54);
        this.rightArmPivot.rotation.x = -1.65 * w;
        this.torsoPivot.rotation.x = -0.18 * w;
      } else if (this.state === 'cast') {
        const c = Math.sin(Math.min(1, this.stateTimer / 1.15) * Math.PI);
        this.rightArmPivot.rotation.x = -1.4 * c;
        this.torsoPivot.rotation.x = -0.15 * c;
      } else if (this.state === 'swing' || this.state === 'swing2') {
        const s = Math.min(1, this.stateTimer / 0.36);
        this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(-1.65, 1.35, s);
        this.torsoPivot.rotation.x = THREE.MathUtils.lerp(-0.18, 0.28, s);
      } else if (this.state === 'stagger') {
        this.torsoPivot.rotation.x = -0.35 * Math.sin(Math.min(1, this.stateTimer / 0.40) * Math.PI);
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
