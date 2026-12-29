import * as THREE from 'three';
import { LockableTarget } from '../engine/CameraRig';
import { DamageOutcome, PlayerAttackHitbox } from './FatChongPlayer';
import { VfxSystem } from '../vfx/VfxSystem';
import { SoundEngine } from '../audio/SoundEngine';
import { ProjectileSystem } from '../combat/ProjectileSystem';

export type BossArchetype = 'gundyr' | 'palemoon';

type BossState =
  | 'dormant'
  | 'chase'
  | 'sweep1'
  | 'sweep2'
  | 'lunge'
  | 'leapSlam'
  | 'crescentWave'
  | 'phase2Roar'
  | 'emberSlam'
  | 'whirlwind'
  | 'recover'
  | 'poiseBroken'
  | 'dead';

export interface BossHitResult {
  hit: boolean;
  dmg: number;
  poiseBroken: boolean;
  killed: boolean;
}

export class BossGundyr implements LockableTarget {
  public readonly id: string;
  public readonly isBoss = true;
  public readonly name: string;
  public readonly victoryTitle: string;
  public readonly victorySub: string;
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  public readonly spawnPos: THREE.Vector3;
  public readonly radius = 1.25;

  public maxHp: number;
  public hp: number;
  public maxStance: number;
  public stanceDamage = 0;
  public phase2 = false;
  public engaged = false;
  public readonly soulReward: number;
  public readonly bonusDropItem?: { id: string; qty: number };

  private state: BossState = 'dormant';
  private stateTimer = 0;
  private stanceDecayDelay = 0;
  private facingYaw = 0;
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
  private readonly critWeakpointMesh: THREE.Mesh;

  constructor(
    public readonly archetype: BossArchetype,
    modelRoot: THREE.Object3D,
    spawn: THREE.Vector3,
    private readonly vfx: VfxSystem,
    private readonly sound: SoundEngine,
    private readonly projectiles: ProjectileSystem,
    private readonly onPhase2: () => void,
    private readonly onDefeated: (souls: number, bonus?: { id: string; qty: number }) => void,
    private readonly onHitPlayer: (dmg: number, fromPos: THREE.Vector3, heavy: boolean) => DamageOutcome,
    private readonly onShake: (trauma: number) => void,
    private readonly onStanceBreakCallout: (bossName: string) => void,
  ) {
    this.spawnPos = spawn.clone();
    this.position.copy(spawn);

    if (archetype === 'palemoon') {
      this.id = 'boss_palemoon';
      this.name = '蒼月薪王・深淵騎士阿爾托';
      this.victoryTitle = 'LORD OF CINDER FELLED';
      this.victorySub = '蒼月薪王已殞落 · 獲得 8,000 餘燼之魂與鍛造石【3】×2';
      this.maxHp = 920;
      this.maxStance = 155;
      this.soulReward = 8000;
      this.bonusDropItem = { id: 'smithing_stone_3', qty: 2 };
      modelRoot.scale.setScalar(1.06);
    } else {
      this.id = 'boss_gundyr';
      this.name = '灰燼審判者・腐鎧古達';
      this.victoryTitle = 'HEIR OF ASH DESTROYED';
      this.victorySub = '灰燼審判者已擊敗 · 獲得 3,000 餘燼之魂 · 通往深殿之門已開啟';
      this.maxHp = 560;
      this.maxStance = 120;
      this.soulReward = 3000;
      this.bonusDropItem = { id: 'smithing_stone_2', qty: 2 };
    }
    this.hp = this.maxHp;

    modelRoot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const origMat = mesh.material as THREE.MeshStandardMaterial;
        if (origMat) {
          const mat = origMat.clone();
          mesh.material = mat;
          if (mat.name && mat.name.includes('Boss_EmberCore')) {
            if (archetype === 'palemoon') {
              mat.color.setHex(0x6ad8ff);
              mat.emissive.setHex(0x3ba8ff);
              mat.emissiveIntensity = 3.2;
            }
            this.emberMaterials.push(mat);
          } else if (mat.emissive) {
            if (archetype === 'palemoon') {
              mat.color.multiplyScalar(0.62);
              mat.emissive.setHex(0x0c1b30);
              mat.emissiveIntensity = 0.55;
            }
            this.flashMaterials.push({
              mat,
              origEmissive: mat.emissive.clone(),
              origIntensity: mat.emissiveIntensity ?? 1,
            });
          }
        }
      }
      if (o.name === 'Torso_Pivot') this.torsoPivot = o;
      if (o.name === 'RightArm_Pivot') this.rightArmPivot = o;
      if (o.name === 'LeftArm_Pivot') this.leftArmPivot = o;
    });

    // Glowing Elden Ring Golden Riposte Weakpoint Core when Boss is Stance-Broken!
    this.critWeakpointMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffd25a,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.critWeakpointMesh.position.set(0, 1.55, 1.05);
    this.critWeakpointMesh.visible = false;
    this.group.add(this.critWeakpointMesh);

    this.group.add(modelRoot);
    this.group.position.copy(this.position);
  }

  public isAlive(): boolean {
    return this.state !== 'dead';
  }

  public isStanceBroken(): boolean {
    return this.state === 'poiseBroken';
  }

  public getStanceRatio(): number {
    return Math.min(1, this.stanceDamage / this.maxStance);
  }

  public getPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.position);
  }

  public getLockPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + 2.45, this.position.z);
  }

  public canBeRiposted(playerPos: THREE.Vector3): boolean {
    if (this.state !== 'poiseBroken') return false;
    return this.position.distanceTo(playerPos) <= 3.7;
  }

  public markAlreadyDefeated(): void {
    this.hp = 0;
    this.state = 'dead';
    this.engaged = false;
    this.group.visible = false;
    this.critWeakpointMesh.visible = false;
  }

  public engage(): void {
    if (this.state === 'dormant') {
      this.engaged = true;
      this.state = 'chase';
      this.stateTimer = 0;
      this.attackCooldown = 0.85;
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
    this.stanceDamage = 0;
    this.stanceDecayDelay = 0;
    this.lastHitSwingId = -1;
    this.attackCooldown = 0.8;
    this.hitFlashTimer = 0;
    this.critWeakpointMesh.visible = false;
    for (const f of this.flashMaterials) {
      f.mat.emissive.copy(f.origEmissive);
      f.mat.emissiveIntensity = f.origIntensity;
    }
    this.group.visible = true;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, 0, 0);
    for (const m of this.emberMaterials) {
      m.emissiveIntensity = this.archetype === 'palemoon' ? 3.2 : 2.0;
    }
  }

  public applyStanceDamage(amount: number): boolean {
    if (!this.isAlive() || this.state === 'phase2Roar' || this.state === 'poiseBroken' || amount <= 0) return false;
    this.stanceDamage += amount;
    this.stanceDecayDelay = 6.2;
    if (this.stanceDamage >= this.maxStance) {
      this.stanceDamage = this.maxStance;
      this.state = 'poiseBroken';
      this.stateTimer = 0;
      this.critWeakpointMesh.visible = true;
      this.sound.playStanceBreak();
      this.vfx.spawnStanceBreakBurst(this.position.clone().add(new THREE.Vector3(0, 1.9, 0)));
      this.onShake(0.65);
      this.onStanceBreakCallout(this.name);
      return true;
    }
    return false;
  }

  public receiveRiposte(damage: number): { killed: boolean; dmg: number } {
    if (!this.isAlive()) return { killed: false, dmg: 0 };
    this.hp = Math.max(0, this.hp - damage);
    this.stanceDamage = 0;
    this.critWeakpointMesh.visible = false;
    this.vfx.spawnRiposteExplosion(this.position.clone().add(new THREE.Vector3(0, 1.85, 0)));
    this.onShake(0.82);

    const killed = this.hp <= 0;
    if (killed) {
      this.handleDeath();
    } else if (!this.phase2 && this.hp <= this.maxHp * 0.55) {
      this.triggerPhase2();
    } else {
      this.state = 'recover';
      this.stateTimer = 0;
      this.attackCooldown = 0.7;
    }
    return { killed, dmg: damage };
  }

  private handleDeath(): void {
    this.state = 'dead';
    this.stateTimer = 0;
    this.critWeakpointMesh.visible = false;
    this.sound.playCeremonyBell('victory');
    this.vfx.spawnBossDeathBurst(this.position);
    this.onShake(0.85);
    this.onDefeated(this.soulReward, this.bonusDropItem);
  }

  private triggerPhase2(): void {
    this.phase2 = true;
    this.state = 'phase2Roar';
    this.stateTimer = 0;
    this.hitAppliedThisPhase = false;
    this.stanceDamage = 0;
    this.critWeakpointMesh.visible = false;
    this.sound.playEmberBlast();
    this.onPhase2();
    this.onShake(0.78);
    for (const m of this.emberMaterials) {
      m.emissiveIntensity = 6.2;
    }
  }

  public takeDirectHit(damage: number, stanceDmg: number, heavy: boolean, fromPos: THREE.Vector3): BossHitResult {
    if (!this.isAlive()) return { hit: false, dmg: 0, poiseBroken: false, killed: false };
    if (!this.engaged) this.engage();

    const bonusMult = this.state === 'poiseBroken' ? 1.35 : 1.0;
    const dmg = Math.round(damage * bonusMult);
    this.hp = Math.max(0, this.hp - dmg);

    this.sound.playHitImpact(heavy);
    const hitDir = new THREE.Vector3(this.position.x - fromPos.x, 0, this.position.z - fromPos.z);
    this.vfx.spawnMeleeImpact(this.position.clone().add(new THREE.Vector3(0, 1.95, 0)), hitDir, heavy);
    this.hitFlashTimer = heavy ? 0.15 : 0.11;
    for (const f of this.flashMaterials) {
      f.mat.emissive.setHex(heavy ? 0xff9b38 : 0xffdfad);
      f.mat.emissiveIntensity = heavy ? 1.55 : 1.05;
    }

    let poiseBroken = false;
    const killed = this.hp <= 0;

    if (killed) {
      this.handleDeath();
    } else if (!this.phase2 && this.hp <= this.maxHp * 0.55 && this.state !== 'phase2Roar') {
      this.triggerPhase2();
    } else {
      poiseBroken = this.applyStanceDamage(stanceDmg);
    }

    return { hit: true, dmg, poiseBroken, killed };
  }

  public checkPlayerHit(hitbox: PlayerAttackHitbox): BossHitResult {
    if (!this.isAlive() || !hitbox.active) return { hit: false, dmg: 0, poiseBroken: false, killed: false };
    if (this.lastHitSwingId === hitbox.swingId) return { hit: false, dmg: 0, poiseBroken: false, killed: false };

    const dx = this.position.x - hitbox.center.x;
    const dz = this.position.z - hitbox.center.z;
    const hitDist = this.radius + hitbox.radius;
    if (dx * dx + dz * dz <= hitDist * hitDist) {
      this.lastHitSwingId = hitbox.swingId;
      return this.takeDirectHit(hitbox.damage, hitbox.stagger, hitbox.heavy, hitbox.center);
    }
    return { hit: false, dmg: 0, poiseBroken: false, killed: false };
  }

  private strikePlayer(dmg: number, heavy: boolean): void {
    const res = this.onHitPlayer(dmg, this.position, heavy);
    if (res.kind === 'perfectGuard' && res.counterStanceDamage > 0) {
      this.applyStanceDamage(res.counterStanceDamage);
    }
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

    // Elden Ring boss stance decay after 6.2s of no pressure
    if (this.state !== 'poiseBroken' && this.stanceDamage > 0) {
      if (this.stanceDecayDelay > 0) {
        this.stanceDecayDelay -= dt;
      } else {
        this.stanceDamage = Math.max(0, this.stanceDamage - 16 * dt);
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
      const t = Math.min(1, this.stateTimer / 1.4);
      this.group.rotation.x = -t * (Math.PI * 0.45);
      this.group.position.y = -t * 0.55;
      if (this.stateTimer > 2.4) this.group.visible = false;
      return;
    }

    if (this.critWeakpointMesh.visible) {
      this.critWeakpointMesh.rotation.y = time * 4.5;
      const pulse = 0.9 + Math.sin(time * 9.5) * 0.24;
      this.critWeakpointMesh.scale.setScalar(pulse);
    }

    const toPlayer = new THREE.Vector3().subVectors(playerPos, this.position).setY(0);
    const dist = toPlayer.length();
    const desiredYaw = Math.atan2(toPlayer.x, toPlayer.z);

    if (this.phase2 && Math.random() < dt * 8) {
      this.vfx.spawnSpellTrail(
        this.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 1.8, (Math.random() - 0.5) * 1.4)),
        this.archetype === 'palemoon' ? 0x56c8ff : 0xff6e24,
      );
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

    const dmgScale = this.archetype === 'palemoon' ? 1.24 : 1.0;
    const speedScale = this.archetype === 'palemoon' ? 1.15 : 1.0;

    if (this.state === 'phase2Roar') {
      if (!this.hitAppliedThisPhase && this.stateTimer >= 0.55) {
        this.hitAppliedThisPhase = true;
        const burstCol = this.archetype === 'palemoon' ? 0x4bc8ff : 0xe83815;
        this.vfx.spawnShockwave(this.position, 9.2, burstCol, 0.72);
        this.vfx.spawnBossDeathBurst(this.position);
        this.onShake(0.85);
        if (dist <= 5.5) {
          this.strikePlayer(Math.round(24 * dmgScale), true);
        }
      }
      if (this.stateTimer >= 1.45) {
        this.state = 'chase';
        this.stateTimer = 0;
        this.attackCooldown = 0.45;
      }
    } else if (this.state === 'poiseBroken') {
      // Generous 3.6s Elden Ring window for FatChong to run in and press LMB/E for Riposte!
      if (this.stateTimer >= 3.6) {
        this.stanceDamage = 0;
        this.critWeakpointMesh.visible = false;
        this.state = 'chase';
        this.stateTimer = 0;
        this.attackCooldown = 0.5;
      }
    } else if (this.state === 'crescentWave') {
      if (this.stateTimer < 0.56) {
        this.rotateToward(desiredYaw, dt * 7);
      } else if (!this.hitAppliedThisPhase) {
        this.hitAppliedThisPhase = true;
        this.sound.playSpellCast();
        this.sound.playSwordSwing(true);
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        const angles = this.phase2 ? [-0.22, 0, 0.22] : [0];
        for (const a of angles) {
          const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
          this.projectiles.spawnProjectile({
            owner: 'enemy',
            origin: this.position.clone().add(new THREE.Vector3(0, 1.4, 0)).addScaledVector(dir, 1.4),
            direction: dir,
            speed: 17.5,
            radius: 1.3,
            damage: Math.round(30 * dmgScale),
            stanceDamage: 0,
            heavy: true,
            color: 0x5cd8ff,
            life: 2.0,
            shape: 'crescent',
          });
        }
      } else if (this.stateTimer >= 1.05) {
        this.enterRecover(0.95);
      }
    } else if (this.state === 'sweep1') {
      if (this.stateTimer < 0.60 / speedScale) {
        this.rotateToward(desiredYaw, dt * 5.4);
      } else if (this.stateTimer < 0.92 / speedScale) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.position.addScaledVector(fwd, 4.2 * dt);
        if (!this.hitAppliedThisPhase && this.stateTimer >= 0.66 / speedScale) {
          this.sound.playSwordSwing(true);
          if (dist <= 4.35) {
            this.hitAppliedThisPhase = true;
            this.strikePlayer(Math.round(26 * dmgScale), false);
          }
        }
      } else {
        this.state = 'sweep2';
        this.stateTimer = 0;
        this.hitAppliedThisPhase = false;
      }
    } else if (this.state === 'sweep2') {
      if (this.stateTimer < 0.42 / speedScale) {
        this.rotateToward(desiredYaw, dt * 4.8);
      } else if (this.stateTimer < 0.76 / speedScale) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.position.addScaledVector(fwd, 4.8 * dt);
        if (!this.hitAppliedThisPhase && this.stateTimer >= 0.48 / speedScale) {
          this.sound.playSwordSwing(true);
          if (dist <= 4.55) {
            this.hitAppliedThisPhase = true;
            this.strikePlayer(Math.round(30 * dmgScale), true);
          }
        }
      } else {
        this.enterRecover(1.0);
      }
    } else if (this.state === 'lunge') {
      if (this.stateTimer < 0.56 / speedScale) {
        this.rotateToward(desiredYaw, dt * 7);
      } else if (this.stateTimer < 0.96 / speedScale) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.position.addScaledVector(fwd, 13.8 * dt);
        if (!this.hitAppliedThisPhase && this.stateTimer >= 0.62 / speedScale) {
          this.sound.playSwordSwing(true);
          if (dist <= 3.95) {
            this.hitAppliedThisPhase = true;
            this.strikePlayer(Math.round(32 * dmgScale), true);
          }
        }
      } else {
        this.enterRecover(1.1);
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
        const slamColor = this.archetype === 'palemoon' ? 0x4cc8ff : isEmber ? 0xff451a : 0xd69f54;
        this.vfx.spawnShockwave(this.position, slamRadius + 1.4, slamColor, 0.58);
        this.vfx.spawnHitSparks(this.position.clone().add(new THREE.Vector3(0, 0.4, 0)), true);
        if (dist <= slamRadius) {
          this.strikePlayer(Math.round((isEmber ? 38 : 34) * dmgScale), true);
        }
      } else if (this.stateTimer >= 1.15) {
        this.enterRecover(isEmber ? 1.2 : 1.3);
      }
    } else if (this.state === 'whirlwind') {
      if (this.stateTimer < 0.52) {
        this.rotateToward(desiredYaw, dt * 6);
      } else if (this.stateTimer < 1.08) {
        this.facingYaw += dt * 11.8;
        if (!this.hitAppliedThisPhase && this.stateTimer >= 0.62) {
          this.sound.playSwordSwing(true);
          this.vfx.spawnShockwave(this.position, 5.2, this.archetype === 'palemoon' ? 0x4cc8ff : 0xff5a22, 0.42);
          if (dist <= 4.9) {
            this.hitAppliedThisPhase = true;
            this.strikePlayer(Math.round(32 * dmgScale), true);
          }
        }
      } else {
        this.enterRecover(1.05);
      }
    } else if (this.state === 'recover') {
      this.group.position.y = 0;
      if (this.stateTimer >= this.attackCooldown) {
        this.state = 'chase';
        this.stateTimer = 0;
      }
    } else {
      this.group.position.y = 0;
      this.rotateToward(desiredYaw, dt * 5.2);
      const speed = (this.phase2 ? 4.5 : 3.6) * speedScale;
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
    this.attackCooldown = this.phase2 ? duration * 0.82 : duration;
  }

  private pickAttack(dist: number): void {
    this.hitAppliedThisPhase = false;
    this.stateTimer = 0;

    if (this.archetype === 'palemoon') {
      if (dist > 7.5) {
        this.state = this.attackPatternIdx % 2 === 0 ? 'crescentWave' : 'lunge';
      } else if (this.phase2) {
        const cycle: BossState[] = ['sweep1', 'crescentWave', 'whirlwind', 'emberSlam', 'lunge'];
        this.state = cycle[this.attackPatternIdx % cycle.length];
      } else {
        const cycle: BossState[] = ['sweep1', 'crescentWave', 'leapSlam', 'lunge'];
        this.state = cycle[this.attackPatternIdx % cycle.length];
      }
    } else {
      if (dist > 7.2) {
        this.state = this.phase2 && this.attackPatternIdx % 2 === 0 ? 'emberSlam' : 'lunge';
      } else if (this.phase2) {
        const cycle: BossState[] = ['sweep1', 'whirlwind', 'emberSlam', 'lunge'];
        this.state = cycle[this.attackPatternIdx % cycle.length];
      } else {
        const cycle: BossState[] = ['sweep1', 'leapSlam', 'sweep1', 'lunge'];
        this.state = cycle[this.attackPatternIdx % cycle.length];
      }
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
      tp.rotation.set(0.62, 0, 0);
      ra.rotation.set(0.65, 0, -0.38);
      la.rotation.set(0.50, 0, 0.38);
      return;
    }
    if (this.state === 'phase2Roar') {
      const t = Math.sin(Math.min(1, this.stateTimer / 1.45) * Math.PI);
      tp.rotation.set(-0.32 * t, 0, 0);
      ra.rotation.set(-1.1 * t, 0, -0.6 * t);
      la.rotation.set(-1.0 * t, 0, 0.6 * t);
      return;
    }
    if (this.state === 'crescentWave') {
      if (this.stateTimer < 0.56) {
        const w = this.stateTimer / 0.56;
        ra.rotation.set(-1.55 * w, -0.8 * w, -0.4 * w);
        tp.rotation.set(-0.18 * w, -0.4 * w, 0);
      } else {
        const s = Math.min(1, (this.stateTimer - 0.56) / 0.34);
        ra.rotation.set(THREE.MathUtils.lerp(-1.55, 1.15, s), THREE.MathUtils.lerp(-0.8, 1.25, s), 0);
        tp.rotation.set(0.22 * s, THREE.MathUtils.lerp(-0.4, 0.45, s), 0);
      }
      return;
    }
    if (this.state === 'sweep1') {
      if (this.stateTimer < 0.56) {
        const w = this.stateTimer / 0.56;
        ra.rotation.set(-1.3 * w, -0.9 * w, -0.5 * w);
        tp.rotation.set(-0.14 * w, -0.45 * w, 0);
      } else {
        const s = Math.min(1, (this.stateTimer - 0.56) / 0.32);
        ra.rotation.set(THREE.MathUtils.lerp(-1.3, 1.0, s), THREE.MathUtils.lerp(-0.9, 1.35, s), 0);
        tp.rotation.set(0.18 * s, THREE.MathUtils.lerp(-0.45, 0.55, s), 0);
      }
      return;
    }
    if (this.state === 'sweep2') {
      if (this.stateTimer < 0.40) {
        const w = this.stateTimer / 0.40;
        ra.rotation.set(-0.6 * w, 1.35, 0.4 * w);
        tp.rotation.set(-0.1, 0.55, 0);
      } else {
        const s = Math.min(1, (this.stateTimer - 0.40) / 0.34);
        ra.rotation.set(THREE.MathUtils.lerp(-0.6, 1.15, s), THREE.MathUtils.lerp(1.35, -1.25, s), 0);
        tp.rotation.set(0.22 * s, THREE.MathUtils.lerp(0.55, -0.55, s), 0);
      }
      return;
    }
    if (this.state === 'lunge') {
      if (this.stateTimer < 0.54) {
        const w = this.stateTimer / 0.54;
        ra.rotation.set(-0.85 * w, 0, -0.25 * w);
        tp.rotation.set(-0.22 * w, -0.25 * w, 0);
      } else {
        const s = Math.min(1, (this.stateTimer - 0.54) / 0.35);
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
