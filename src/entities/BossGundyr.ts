import * as THREE from 'three';
import { LockableTarget } from '../engine/CameraRig';
import { PlayerAttackHitbox } from './FatChongPlayer';
import { VfxSystem } from '../vfx/VfxSystem';
import { SoundEngine } from '../audio/SoundEngine';

type BossState =
  | 'dormant'
  | 'chase'
  | 'sweep1'
  | 'sweep2'
  | 'lunge'
  | 'leapSlam'
  | 'phase2Roar'
  | 'emberSlam'
  | 'whirlwind'
  | 'recover'
  | 'poiseBroken'
  | 'dead';

export class BossGundyr implements LockableTarget {
  public readonly id = 'boss_gundyr';
  public readonly isBoss = true;
  public readonly name = '灰燼審判者・腐鎧古達';
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  public readonly spawnPos: THREE.Vector3;
  public readonly radius = 1.25;

  public maxHp = 520;
  public hp = 520;
  public phase2 = false;
  public engaged = false;
  public readonly soulReward = 3000;

  private state: BossState = 'dormant';
  private stateTimer = 0;
  private facingYaw = 0;
  private staggerAccum = 0;
  private lastHitSwingId = -1;
  private hitAppliedThisPhase = false;
  private attackCooldown = 0.8;
  private attackPatternIdx = 0;

  // Named Blender pivots
  private torsoPivot: THREE.Object3D | null = null;
  private rightArmPivot: THREE.Object3D | null = null;
  private leftArmPivot: THREE.Object3D | null = null;
  private emberMaterials: THREE.MeshStandardMaterial[] = [];
  private flashMaterials: { mat: THREE.MeshStandardMaterial; origEmissive: THREE.Color; origIntensity: number }[] = [];
  private hitFlashTimer = 0;

  constructor(
    modelRoot: THREE.Object3D,
    spawn: THREE.Vector3,
    private readonly vfx: VfxSystem,
    private readonly sound: SoundEngine,
    private readonly onPhase2: () => void,
    private readonly onDefeated: (souls: number) => void,
    private readonly onHitPlayer: (dmg: number, fromPos: THREE.Vector3, heavy: boolean) => void,
    private readonly onShake: (trauma: number) => void,
  ) {
    this.spawnPos = spawn.clone();
    this.position.copy(spawn);

    modelRoot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && mat.name && mat.name.includes('Boss_EmberCore')) {
          this.emberMaterials.push(mat);
        } else if (mat && mat.emissive) {
          this.flashMaterials.push({
            mat,
            origEmissive: mat.emissive.clone(),
            origIntensity: mat.emissiveIntensity ?? 1,
          });
        }
      }
      if (o.name === 'Torso_Pivot') this.torsoPivot = o;
      if (o.name === 'RightArm_Pivot') this.rightArmPivot = o;
      if (o.name === 'LeftArm_Pivot') this.leftArmPivot = o;
    });

    this.group.add(modelRoot);
    this.group.position.copy(this.position);
  }

  public isAlive(): boolean {
    return this.state !== 'dead';
  }

  public getPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.position);
  }

  public getLockPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + 2.45, this.position.z);
  }

  public engage(): void {
    if (this.state === 'dormant') {
      this.engaged = true;
      this.state = 'chase';
      this.stateTimer = 0;
      this.attackCooldown = 0.9;
    }
  }

  public reset(): void {
    this.position.copy(this.spawnPos);
    this.hp = this.maxHp;
    this.phase2 = false;
    this.engaged = false;
    this.state = 'dormant';
    this.stateTimer = 0;
    this.facingYaw = 0;
    this.staggerAccum = 0;
    this.lastHitSwingId = -1;
    this.attackCooldown = 0.8;
    this.hitFlashTimer = 0;
    for (const f of this.flashMaterials) {
      f.mat.emissive.copy(f.origEmissive);
      f.mat.emissiveIntensity = f.origIntensity;
    }
    this.group.visible = true;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, 0, 0);
    for (const m of this.emberMaterials) {
      m.emissiveIntensity = 2.0;
    }
  }

  public checkPlayerHit(hitbox: PlayerAttackHitbox): { hit: boolean; dmg: number; poiseBroken: boolean; killed: boolean } {
    if (!this.isAlive() || !hitbox.active) return { hit: false, dmg: 0, poiseBroken: false, killed: false };
    if (this.lastHitSwingId === hitbox.swingId) return { hit: false, dmg: 0, poiseBroken: false, killed: false };

    const dx = this.position.x - hitbox.center.x;
    const dz = this.position.z - hitbox.center.z;
    const hitDist = this.radius + hitbox.radius;
    if (dx * dx + dz * dz <= hitDist * hitDist) {
      this.lastHitSwingId = hitbox.swingId;
      if (!this.engaged) this.engage();

      const bonusMult = this.state === 'poiseBroken' ? 1.35 : 1.0;
      const dmg = Math.round(hitbox.damage * bonusMult);
      this.hp = Math.max(0, this.hp - dmg);
      this.staggerAccum += hitbox.stagger;

      this.sound.playHitImpact(hitbox.heavy);
      const hitDir = new THREE.Vector3(dx, 0, dz);
      this.vfx.spawnMeleeImpact(this.position.clone().add(new THREE.Vector3(0, 1.95, 0)), hitDir, hitbox.heavy);
      this.hitFlashTimer = hitbox.heavy ? 0.15 : 0.11;
      for (const f of this.flashMaterials) {
        f.mat.emissive.setHex(hitbox.heavy ? 0xff9b38 : 0xffdfad);
        f.mat.emissiveIntensity = hitbox.heavy ? 1.55 : 1.05;
      }

      let poiseBroken = false;
      const killed = this.hp <= 0;

      if (killed) {
        this.state = 'dead';
        this.stateTimer = 0;
        this.sound.playCeremonyBell('victory');
        this.vfx.spawnBossDeathBurst(this.position);
        this.onShake(0.85);
        this.onDefeated(this.soulReward);
      } else if (!this.phase2 && this.hp <= this.maxHp * 0.55 && this.state !== 'phase2Roar') {
        this.phase2 = true;
        this.state = 'phase2Roar';
        this.stateTimer = 0;
        this.hitAppliedThisPhase = false;
        this.staggerAccum = 0;
        this.sound.playEmberBlast();
        this.onPhase2();
        this.onShake(0.78);
        for (const m of this.emberMaterials) {
          m.emissiveIntensity = 5.5;
        }
      } else if (this.staggerAccum >= 120 && this.state !== 'phase2Roar' && this.state !== 'poiseBroken') {
        this.staggerAccum = 0;
        this.state = 'poiseBroken';
        this.stateTimer = 0;
        poiseBroken = true;
        this.sound.playGuardClang();
        this.onShake(0.60);
      }

      return { hit: true, dmg, poiseBroken, killed };
    }
    return { hit: false, dmg: 0, poiseBroken: false, killed: false };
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
      const t = Math.min(1, this.stateTimer / 1.4);
      this.group.rotation.x = -t * (Math.PI * 0.45);
      this.group.position.y = -t * 0.55;
      if (this.stateTimer > 2.4) this.group.visible = false;
      return;
    }

    const toPlayer = new THREE.Vector3().subVectors(playerPos, this.position).setY(0);
    const dist = toPlayer.length();
    const desiredYaw = Math.atan2(toPlayer.x, toPlayer.z);

    // Ambient phase 2 embers pulsing around Gundyr
    if (this.phase2 && Math.random() < dt * 8) {
      this.vfx.spawnBonfireAmbient(this.position.clone().add(new THREE.Vector3(0, 1.8, 0)));
    }

    if (this.state === 'dormant') {
      this.animatePose(time, 0);
      return;
    }

    if (!playerAlive) {
      this.state = 'chase';
      this.animatePose(time, 0);
      return;
    }

    // --- Boss Combat State Machine ---
    if (this.state === 'phase2Roar') {
      if (!this.hitAppliedThisPhase && this.stateTimer >= 0.55) {
        this.hitAppliedThisPhase = true;
        this.vfx.spawnShockwave(this.position, 9.0, 0xe83815, 0.72);
        this.vfx.spawnBossDeathBurst(this.position);
        this.onShake(0.85);
        if (dist <= 5.5) {
          this.onHitPlayer(24, this.position, true);
        }
      }
      if (this.stateTimer >= 1.45) {
        this.state = 'chase';
        this.stateTimer = 0;
        this.attackCooldown = 0.45;
      }
    } else if (this.state === 'poiseBroken') {
      if (this.stateTimer >= 1.75) {
        this.state = 'chase';
        this.stateTimer = 0;
        this.attackCooldown = 0.5;
      }
    } else if (this.state === 'sweep1') {
      if (this.stateTimer < 0.62) {
        this.rotateToward(desiredYaw, dt * 5.2);
      } else if (this.stateTimer < 0.94) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.position.addScaledVector(fwd, 4.0 * dt);
        if (!this.hitAppliedThisPhase && this.stateTimer >= 0.68) {
          this.sound.playSwordSwing(true);
          if (dist <= 4.35) {
            this.hitAppliedThisPhase = true;
            this.onHitPlayer(26, this.position, false);
          }
        }
      } else {
        this.state = 'sweep2';
        this.stateTimer = 0;
        this.hitAppliedThisPhase = false;
      }
    } else if (this.state === 'sweep2') {
      if (this.stateTimer < 0.42) {
        this.rotateToward(desiredYaw, dt * 4.5);
      } else if (this.stateTimer < 0.76) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.position.addScaledVector(fwd, 4.8 * dt);
        if (!this.hitAppliedThisPhase && this.stateTimer >= 0.48) {
          this.sound.playSwordSwing(true);
          if (dist <= 4.55) {
            this.hitAppliedThisPhase = true;
            this.onHitPlayer(30, this.position, true);
          }
        }
      } else {
        this.enterRecover(1.05);
      }
    } else if (this.state === 'lunge') {
      if (this.stateTimer < 0.58) {
        this.rotateToward(desiredYaw, dt * 7);
      } else if (this.stateTimer < 0.98) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.position.addScaledVector(fwd, 13.5 * dt);
        if (!this.hitAppliedThisPhase && this.stateTimer >= 0.64) {
          this.sound.playSwordSwing(true);
          if (dist <= 3.9) {
            this.hitAppliedThisPhase = true;
            this.onHitPlayer(32, this.position, true);
          }
        }
      } else {
        this.enterRecover(1.15);
      }
    } else if (this.state === 'leapSlam' || this.state === 'emberSlam') {
      const isEmber = this.state === 'emberSlam';
      if (this.stateTimer < 0.70) {
        this.rotateToward(desiredYaw, dt * 5.0);
        const t = this.stateTimer / 0.70;
        this.group.position.y = Math.sin(t * Math.PI) * 2.4;
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.position.addScaledVector(fwd, 5.4 * dt);
      } else if (!this.hitAppliedThisPhase) {
        this.hitAppliedThisPhase = true;
        this.group.position.y = 0;
        this.sound.playEmberBlast();
        this.onShake(isEmber ? 0.75 : 0.55);
        const slamRadius = isEmber ? 6.4 : 4.2;
        this.vfx.spawnShockwave(this.position, slamRadius + 1.4, isEmber ? 0xff451a : 0xd69f54, 0.58);
        this.vfx.spawnHitSparks(this.position.clone().add(new THREE.Vector3(0, 0.4, 0)), true);
        if (dist <= slamRadius) {
          this.onHitPlayer(isEmber ? 38 : 34, this.position, true);
        }
      } else if (this.stateTimer >= 1.15) {
        this.enterRecover(isEmber ? 1.25 : 1.35);
      }
    } else if (this.state === 'whirlwind') {
      if (this.stateTimer < 0.55) {
        this.rotateToward(desiredYaw, dt * 6);
      } else if (this.stateTimer < 1.12) {
        this.facingYaw += dt * 11.5;
        if (!this.hitAppliedThisPhase && this.stateTimer >= 0.65) {
          this.sound.playSwordSwing(true);
          this.vfx.spawnShockwave(this.position, 5.2, 0xff5a22, 0.42);
          if (dist <= 4.9) {
            this.hitAppliedThisPhase = true;
            this.onHitPlayer(32, this.position, true);
          }
        }
      } else {
        this.enterRecover(1.1);
      }
    } else if (this.state === 'recover') {
      this.group.position.y = 0;
      if (this.stateTimer >= this.attackCooldown) {
        this.state = 'chase';
        this.stateTimer = 0;
      }
    } else {
      // Chase player & pick next Souls telegraphed attack
      this.group.position.y = 0;
      this.rotateToward(desiredYaw, dt * 5.0);
      const speed = this.phase2 ? 4.4 : 3.5;
      if (dist > 3.6) {
        this.position.addScaledVector(toPlayer.normalize(), speed * dt);
      }

      if (this.attackCooldown <= 0) {
        this.pickAttack(dist);
      }
    }

    resolveCollision(this.position, this.radius);
    this.group.position.x = this.position.x;
    this.group.position.z = this.position.z;
    this.group.rotation.y = this.facingYaw;

    this.animatePose(time, dist);
  }

  private enterRecover(duration: number): void {
    this.state = 'recover';
    this.stateTimer = 0;
    this.attackCooldown = this.phase2 ? duration * 0.84 : duration;
  }

  private pickAttack(dist: number): void {
    this.hitAppliedThisPhase = false;
    this.stateTimer = 0;
    if (dist > 7.2) {
      this.state = this.phase2 && this.attackPatternIdx % 2 === 0 ? 'emberSlam' : 'lunge';
    } else if (this.phase2) {
      const cycle: BossState[] = ['sweep1', 'whirlwind', 'emberSlam', 'lunge'];
      this.state = cycle[this.attackPatternIdx % cycle.length];
    } else {
      const cycle: BossState[] = ['sweep1', 'leapSlam', 'sweep1', 'lunge'];
      this.state = cycle[this.attackPatternIdx % cycle.length];
    }
    this.attackPatternIdx++;
  }

  private animatePose(time: number, _dist: number): void {
    const tp = this.torsoPivot;
    const ra = this.rightArmPivot;
    const la = this.leftArmPivot;
    if (!tp || !ra || !la) return;

    if (this.state === 'dormant') {
      tp.rotation.set(0.32, 0, 0);
      ra.rotation.set(0.45, 0, 0);
      la.rotation.set(0.25, 0, 0);
      return;
    }
    if (this.state === 'poiseBroken') {
      tp.rotation.set(0.55, 0, 0);
      ra.rotation.set(0.6, 0, -0.35);
      la.rotation.set(0.45, 0, 0.35);
      return;
    }
    if (this.state === 'phase2Roar') {
      const t = Math.sin(Math.min(1, this.stateTimer / 1.45) * Math.PI);
      tp.rotation.set(-0.32 * t, 0, 0);
      ra.rotation.set(-1.1 * t, 0, -0.6 * t);
      la.rotation.set(-1.0 * t, 0, 0.6 * t);
      return;
    }
    if (this.state === 'sweep1') {
      if (this.stateTimer < 0.62) {
        const w = this.stateTimer / 0.62;
        ra.rotation.set(-1.3 * w, -0.9 * w, -0.5 * w);
        tp.rotation.set(-0.14 * w, -0.45 * w, 0);
      } else {
        const s = Math.min(1, (this.stateTimer - 0.62) / 0.32);
        ra.rotation.set(THREE.MathUtils.lerp(-1.3, 1.0, s), THREE.MathUtils.lerp(-0.9, 1.35, s), 0);
        tp.rotation.set(0.18 * s, THREE.MathUtils.lerp(-0.45, 0.55, s), 0);
      }
      return;
    }
    if (this.state === 'sweep2') {
      if (this.stateTimer < 0.42) {
        const w = this.stateTimer / 0.42;
        ra.rotation.set(-0.6 * w, 1.35, 0.4 * w);
        tp.rotation.set(-0.1, 0.55, 0);
      } else {
        const s = Math.min(1, (this.stateTimer - 0.42) / 0.34);
        ra.rotation.set(THREE.MathUtils.lerp(-0.6, 1.15, s), THREE.MathUtils.lerp(1.35, -1.25, s), 0);
        tp.rotation.set(0.22 * s, THREE.MathUtils.lerp(0.55, -0.55, s), 0);
      }
      return;
    }
    if (this.state === 'lunge') {
      if (this.stateTimer < 0.58) {
        const w = this.stateTimer / 0.58;
        ra.rotation.set(-0.85 * w, 0, -0.25 * w);
        tp.rotation.set(-0.22 * w, -0.25 * w, 0);
      } else {
        const s = Math.min(1, (this.stateTimer - 0.58) / 0.35);
        ra.rotation.set(THREE.MathUtils.lerp(-0.85, 1.55, s), 0, 0);
        tp.rotation.set(0.32 * s, 0.15 * s, 0);
      }
      return;
    }
    if (this.state === 'leapSlam' || this.state === 'emberSlam') {
      if (this.stateTimer < 0.70) {
        const w = this.stateTimer / 0.70;
        ra.rotation.set(-2.35 * w, 0, 0);
        la.rotation.set(-1.3 * w, 0, 0);
        tp.rotation.set(-0.3 * w, 0, 0);
      } else {
        const s = Math.min(1, (this.stateTimer - 0.70) / 0.25);
        ra.rotation.set(THREE.MathUtils.lerp(-2.35, 1.35, s), 0, 0);
        la.rotation.set(0.25 * s, 0, 0);
        tp.rotation.set(0.38 * s, 0, 0);
      }
      return;
    }
    if (this.state === 'whirlwind') {
      ra.rotation.set(0.55, 0, -1.15);
      la.rotation.set(0.25, 0, 0.8);
      tp.rotation.set(0.2, 0, 0);
      return;
    }

    // Menacing breathing stride
    const stride = Math.sin(time * (this.phase2 ? 5.2 : 3.6));
    tp.rotation.set(0.10, stride * 0.08, 0);
    ra.rotation.set(0.15 + stride * 0.18, 0, -0.08);
    la.rotation.set(-0.1 - stride * 0.22, 0, 0.08);
  }

  private rotateToward(targetYaw: number, step: number): void {
    let diff = targetYaw - this.facingYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facingYaw += diff * Math.min(1, step);
  }
}
