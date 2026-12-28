import * as THREE from 'three';
import { InputManager } from '../engine/InputManager';
import { CameraRig, LockableTarget } from '../engine/CameraRig';
import { VfxSystem } from '../vfx/VfxSystem';
import { SoundEngine } from '../audio/SoundEngine';

export type PlayerState =
  | 'idle'
  | 'move'
  | 'roll'
  | 'light1'
  | 'light2'
  | 'light3'
  | 'heavy'
  | 'weaponArt'
  | 'drink'
  | 'hitstun'
  | 'dead';

export interface PlayerAttackHitbox {
  active: boolean;
  center: THREE.Vector3;
  radius: number;
  damage: number;
  stagger: number;
  heavy: boolean;
  swingId: number;
}

interface AttackDef {
  duration: number;
  hitStart: number;
  hitEnd: number;
  comboCancelAt: number;
  staminaCost: number;
  fpCost: number;
  damage: number;
  stagger: number;
  range: number;
  radius: number;
  lungeSpeed: number;
  heavy: boolean;
}

const ATTACK_DEFS: Record<'light1' | 'light2' | 'light3' | 'heavy' | 'weaponArt', AttackDef> = {
  light1: { duration: 0.56, hitStart: 0.18, hitEnd: 0.34, comboCancelAt: 0.38, staminaCost: 18, fpCost: 0, damage: 24, stagger: 20, range: 2.35, radius: 1.55, lungeSpeed: 3.4, heavy: false },
  light2: { duration: 0.56, hitStart: 0.16, hitEnd: 0.33, comboCancelAt: 0.38, staminaCost: 18, fpCost: 0, damage: 27, stagger: 24, range: 2.45, radius: 1.65, lungeSpeed: 3.8, heavy: false },
  light3: { duration: 0.72, hitStart: 0.24, hitEnd: 0.44, comboCancelAt: 0.54, staminaCost: 24, fpCost: 0, damage: 38, stagger: 35, range: 2.65, radius: 1.85, lungeSpeed: 5.0, heavy: true },
  heavy: { duration: 0.88, hitStart: 0.38, hitEnd: 0.56, comboCancelAt: 0.70, staminaCost: 34, fpCost: 0, damage: 56, stagger: 55, range: 2.85, radius: 2.05, lungeSpeed: 4.5, heavy: true },
  weaponArt: { duration: 0.96, hitStart: 0.42, hitEnd: 0.64, comboCancelAt: 0.78, staminaCost: 30, fpCost: 20, damage: 74, stagger: 75, range: 3.6, radius: 2.85, lungeSpeed: 7.2, heavy: true },
};

export class FatChongPlayer {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(0, 0, 10);
  public facingYaw = Math.PI; // Faces -Z down the sanctum walkway
  public radius = 0.52;

  // Vitals
  public maxHp = 100;
  public hp = 100;
  public maxFp = 60;
  public fp = 60;
  public maxStamina = 100;
  public stamina = 100;
  public maxFlasks = 5;
  public flasks = 5;
  public souls = 0;

  public state: PlayerState = 'idle';
  public stateTimer = 0;
  public isBlocking = false;
  public isInvulnerable = false;

  // Named Blender model pivots for expressive procedural animation!
  private bodyPivot: THREE.Object3D | null = null;
  private headPivot: THREE.Object3D | null = null;
  private earLPivot: THREE.Object3D | null = null;
  private earRPivot: THREE.Object3D | null = null;
  private tailPivot: THREE.Object3D | null = null;
  private weaponPivot: THREE.Object3D | null = null;
  private swordHolder: THREE.Object3D | null = null;
  private footLPivot: THREE.Object3D | null = null;
  private footRPivot: THREE.Object3D | null = null;
  private outfitPivot: THREE.Object3D | null = null;
  public outfitEnabled = true;

  private readonly rollDir = new THREE.Vector3(0, 0, -1);
  private readonly moveVec = new THREE.Vector3();
  private readonly camFwd = new THREE.Vector3();
  private readonly camRight = new THREE.Vector3();
  private staminaRegenDelay = 0;
  private estusHealedThisDrink = false;
  private weaponArtWaveFired = false;
  private swingId = 0;
  private dustTick = 0;
  private runPhase = 0;

  // Glowing golden fiery slash arc mesh + dynamic ember light on greatsword
  private readonly slashArc: THREE.Mesh;
  private readonly swordEmberLight: THREE.PointLight;

  public readonly hitbox: PlayerAttackHitbox = {
    active: false,
    center: new THREE.Vector3(),
    radius: 1.5,
    damage: 24,
    stagger: 20,
    heavy: false,
    swingId: 0,
  };

  constructor(
    modelRoot: THREE.Object3D,
    private readonly vfx: VfxSystem,
    private readonly sound: SoundEngine,
    private readonly onDamageFlash: () => void,
    private readonly onShake: (trauma: number) => void,
  ) {
    modelRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
      if (obj.name === 'Body_Pivot') this.bodyPivot = obj;
      if (obj.name === 'Head_Pivot') this.headPivot = obj;
      if (obj.name === 'Ear_L_Pivot') this.earLPivot = obj;
      if (obj.name === 'Ear_R_Pivot') this.earRPivot = obj;
      if (obj.name === 'Tail_Pivot') this.tailPivot = obj;
      if (obj.name === 'Weapon_Pivot') this.weaponPivot = obj;
      if (obj.name === 'Greatsword_Holder') this.swordHolder = obj;
      if (obj.name === 'Foot_L_Pivot') this.footLPivot = obj;
      if (obj.name === 'Foot_R_Pivot') this.footRPivot = obj;
      if (obj.name === 'Outfit_Pivot') this.outfitPivot = obj;
    });

    this.group.add(modelRoot);

    // Subtle warm ember light radiating off FatChong's greatsword rune onto its fur!
    this.swordEmberLight = new THREE.PointLight(0xff8c36, 1.35, 6.5, 1.6);
    this.swordEmberLight.position.set(0.15, 1.05, 0.55);
    this.group.add(this.swordEmberLight);

    // Gradient fiery slash arc VFX attached to player
    const arcGeo = new THREE.RingGeometry(1.05, 2.45, 36, 1, -Math.PI * 0.58, Math.PI * 1.16);
    const slashCanvas = document.createElement('canvas');
    slashCanvas.width = 128;
    slashCanvas.height = 128;
    const sCtx = slashCanvas.getContext('2d')!;
    const grad = sCtx.createRadialGradient(64, 64, 24, 64, 64, 64);
    grad.addColorStop(0.0, 'rgba(255,100,20,0.0)');
    grad.addColorStop(0.55, 'rgba(255,130,36,0.55)');
    grad.addColorStop(0.84, 'rgba(255,232,165,0.98)');
    grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 128, 128);
    const slashTex = new THREE.CanvasTexture(slashCanvas);
    slashTex.colorSpace = THREE.SRGBColorSpace;

    const arcMat = new THREE.MeshBasicMaterial({
      map: slashTex,
      color: 0xffb85c,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.slashArc = new THREE.Mesh(arcGeo, arcMat);
    this.slashArc.rotation.x = -Math.PI / 2;
    this.slashArc.position.y = 0.72;
    this.group.add(this.slashArc);

    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
  }

  public respawnAt(spawnPos: THREE.Vector3): void {
    this.position.copy(spawnPos);
    this.facingYaw = Math.PI;
    this.hp = this.maxHp;
    this.fp = this.maxFp;
    this.stamina = this.maxStamina;
    this.flasks = this.maxFlasks;
    this.state = 'idle';
    this.stateTimer = 0;
    this.isInvulnerable = false;
    this.isBlocking = false;
    this.hitbox.active = false;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
  }

  public restAtBonfire(): void {
    this.hp = this.maxHp;
    this.fp = this.maxFp;
    this.stamina = this.maxStamina;
    this.flasks = this.maxFlasks;
    this.vfx.spawnEstusHeal(this.position);
  }

  public toggleOutfit(): boolean {
    this.outfitEnabled = !this.outfitEnabled;
    if (this.outfitPivot) {
      this.outfitPivot.visible = this.outfitEnabled;
    }
    return this.outfitEnabled;
  }

  public takeDamage(amount: number, attackerPos: THREE.Vector3, heavyHit = false): boolean {
    if (this.state === 'dead') return false;
    if (this.isInvulnerable) {
      // Reward perfect i-frame Dust-Bath Roll with a subtle puff!
      this.vfx.spawnDustBathRoll(this.position);
      return false;
    }

    // Check if blocking and roughly facing attacker
    let finalDmg = amount;
    if (this.isBlocking && this.stamina > 8) {
      const toAttacker = new THREE.Vector3().subVectors(attackerPos, this.position).setY(0).normalize();
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
      if (toAttacker.dot(fwd) > 0.15) {
        const stamCost = heavyHit ? 34 : 20;
        this.stamina = Math.max(0, this.stamina - stamCost);
        this.staminaRegenDelay = 0.75;
        finalDmg = Math.round(amount * 0.22);
        this.sound.playGuardClang();
        this.vfx.spawnHitSparks(this.position.clone().add(new THREE.Vector3(0, 0.75, 0)), false);
        this.onShake(0.28);
        if (this.stamina <= 0) {
          this.state = 'hitstun';
          this.stateTimer = 0.45;
        }
        this.hp = Math.max(0, this.hp - finalDmg);
        if (this.hp <= 0) this.enterDead();
        return true;
      }
    }

    this.hp = Math.max(0, this.hp - finalDmg);
    this.sound.playHitImpact(heavyHit);
    this.vfx.spawnBloodImpact(this.position.clone().add(new THREE.Vector3(0, 0.65, 0)));
    this.onDamageFlash();
    this.onShake(heavyHit ? 0.58 : 0.34);

    // Knockback away from attacker
    const kb = new THREE.Vector3().subVectors(this.position, attackerPos).setY(0);
    if (kb.lengthSq() > 0.001) {
      kb.normalize();
      this.position.addScaledVector(kb, heavyHit ? 0.85 : 0.42);
    }

    if (this.hp <= 0) {
      this.enterDead();
    } else {
      this.state = 'hitstun';
      this.stateTimer = heavyHit ? 0.44 : 0.28;
      this.hitbox.active = false;
    }
    return true;
  }

  private enterDead(): void {
    this.state = 'dead';
    this.stateTimer = 0;
    this.hitbox.active = false;
    this.isInvulnerable = false;
    this.isBlocking = false;
  }

  private startAttack(type: 'light1' | 'light2' | 'light3' | 'heavy' | 'weaponArt', lockedTarget: LockableTarget | null): boolean {
    const def = ATTACK_DEFS[type];
    if (this.stamina < 8 || this.fp < def.fpCost) return false;
    this.stamina = Math.max(0, this.stamina - def.staminaCost);
    this.fp = Math.max(0, this.fp - def.fpCost);
    this.staminaRegenDelay = 0.7;

    this.state = type;
    this.stateTimer = 0;
    this.swingId++;
    this.weaponArtWaveFired = false;
    this.hitbox.swingId = this.swingId;
    this.hitbox.damage = def.damage;
    this.hitbox.stagger = def.stagger;
    this.hitbox.radius = def.radius;
    this.hitbox.heavy = def.heavy;
    this.hitbox.active = false;

    // Face locked target on attack start
    if (lockedTarget && lockedTarget.isAlive()) {
      const tp = lockedTarget.getPosition(new THREE.Vector3());
      this.facingYaw = Math.atan2(tp.x - this.position.x, tp.z - this.position.z);
    }
    this.sound.playSwordSwing(def.heavy);
    return true;
  }

  private startRoll(moveDir: THREE.Vector3): boolean {
    if (this.stamina < 12) return false;
    this.stamina = Math.max(0, this.stamina - 22);
    this.staminaRegenDelay = 0.55;
    this.state = 'roll';
    this.stateTimer = 0;
    this.hitbox.active = false;
    this.isBlocking = false;
    if (moveDir.lengthSq() > 0.04) {
      this.rollDir.copy(moveDir).normalize();
    } else {
      this.rollDir.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    }
    this.facingYaw = Math.atan2(this.rollDir.x, this.rollDir.z);
    this.sound.playDustRoll();
    this.vfx.spawnDustBathRoll(this.position);
    this.dustTick = 0;
    return true;
  }

  public update(
    dt: number,
    time: number,
    input: InputManager,
    cameraRig: CameraRig,
    lockedTarget: LockableTarget | null,
    resolveWorldCollision: (pos: THREE.Vector3, radius: number) => void,
  ): void {
    this.stateTimer += dt;
    this.isInvulnerable = false;
    this.hitbox.active = false;

    // Compute camera-relative movement vector
    const raw = input.getMoveVector();
    cameraRig.getForwardXZ(this.camFwd);
    cameraRig.getRightXZ(this.camRight);
    this.moveVec.set(0, 0, 0).addScaledVector(this.camFwd, raw.z).addScaledVector(this.camRight, raw.x);
    const hasMove = this.moveVec.lengthSq() > 0.01;
    if (hasMove) this.moveVec.normalize();

    if (this.state === 'dead') {
      this.animateModel(dt, time, false, false);
      return;
    }

    // Stamina regeneration (slower while blocking)
    if (this.staminaRegenDelay > 0) {
      this.staminaRegenDelay -= dt;
    } else if (this.state === 'idle' || this.state === 'move') {
      const rate = this.isBlocking ? 10 : 38;
      this.stamina = Math.min(this.maxStamina, this.stamina + rate * dt);
    }

    // --- State Machine Updates ---
    if (this.state === 'hitstun') {
      this.isBlocking = false;
      if (this.stateTimer >= 0.32) {
        this.state = 'idle';
        this.stateTimer = 0;
      }
    } else if (this.state === 'roll') {
      const dur = 0.54;
      this.isInvulnerable = this.stateTimer >= 0.03 && this.stateTimer <= 0.34;
      const speedCurve = this.stateTimer < 0.36 ? 9.8 : 3.2;
      this.position.addScaledVector(this.rollDir, speedCurve * dt);
      this.dustTick += dt;
      if (this.dustTick >= 0.11 && this.stateTimer < 0.42) {
        this.dustTick = 0;
        this.vfx.spawnDustBathRoll(this.position);
      }
      if (this.stateTimer >= dur) {
        this.state = 'idle';
        this.stateTimer = 0;
      }
    } else if (this.state === 'drink') {
      this.isBlocking = false;
      if (hasMove) {
        this.position.addScaledVector(this.moveVec, 1.5 * dt);
      }
      if (!this.estusHealedThisDrink && this.stateTimer >= 0.48) {
        this.estusHealedThisDrink = true;
        this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.48));
        this.vfx.spawnEstusHeal(this.position);
      }
      if (this.stateTimer >= 1.02) {
        this.state = 'idle';
        this.stateTimer = 0;
      }
    } else if (
      this.state === 'light1' ||
      this.state === 'light2' ||
      this.state === 'light3' ||
      this.state === 'heavy' ||
      this.state === 'weaponArt'
    ) {
      this.isBlocking = false;
      const def = ATTACK_DEFS[this.state];
      // Forward lunge during early swing
      if (this.stateTimer < def.hitEnd) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        const lungeFactor = Math.max(0, 1 - this.stateTimer / def.hitEnd);
        this.position.addScaledVector(fwd, def.lungeSpeed * lungeFactor * dt);
      }
      // Active hitbox window
      if (this.stateTimer >= def.hitStart && this.stateTimer <= def.hitEnd) {
        this.hitbox.active = true;
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.hitbox.center.copy(this.position).addScaledVector(fwd, def.range * 0.62);
        this.hitbox.center.y += 0.85;

        if (this.state === 'weaponArt' && !this.weaponArtWaveFired) {
          this.weaponArtWaveFired = true;
          this.sound.playEmberBlast();
          this.vfx.spawnShockwave(this.hitbox.center, 4.6, 0xffa438, 0.55);
          this.vfx.spawnHitSparks(this.hitbox.center, true);
          this.onShake(0.45);
        }
      }
      // Combo / roll cancel window (classic DS3 responsive flow!)
      if (this.stateTimer >= def.comboCancelAt) {
        if (input.consumeAction('roll')) {
          this.startRoll(this.moveVec);
        } else if (this.state === 'light1' && input.consumeAction('lightAttack')) {
          this.startAttack('light2', lockedTarget);
        } else if (this.state === 'light2' && input.consumeAction('lightAttack')) {
          this.startAttack('light3', lockedTarget);
        } else if (input.consumeAction('heavyAttack')) {
          this.startAttack('heavy', lockedTarget);
        }
      }
      if (this.stateTimer >= def.duration) {
        this.state = 'idle';
        this.stateTimer = 0;
      }
    } else {
      // Idle or Move — accept buffered actions!
      this.isBlocking = input.isBlocking() && this.stamina > 5;

      if (input.consumeAction('roll')) {
        this.startRoll(this.moveVec);
      } else if (input.consumeAction('weaponArt')) {
        this.startAttack('weaponArt', lockedTarget);
      } else if (input.consumeAction('heavyAttack')) {
        this.startAttack('heavy', lockedTarget);
      } else if (input.consumeAction('lightAttack')) {
        this.startAttack('light1', lockedTarget);
      } else if (input.consumeAction('estus') && this.flasks > 0 && this.hp < this.maxHp) {
        this.flasks--;
        this.state = 'drink';
        this.stateTimer = 0;
        this.estusHealedThisDrink = false;
        this.sound.playEstusDrink();
      } else if (hasMove) {
        this.state = 'move';
        const sprinting = input.isSprinting() && !this.isBlocking && this.stamina > 4;
        let speed = this.isBlocking ? 2.6 : 4.8;
        if (sprinting) {
          speed = 7.4;
          this.stamina = Math.max(0, this.stamina - 18 * dt);
          this.staminaRegenDelay = 0.45;
        }
        this.position.addScaledVector(this.moveVec, speed * dt);

        // Rotate smoothly: face locked target when strafing (unless sprinting), else face movement direction
        let targetYaw = Math.atan2(this.moveVec.x, this.moveVec.z);
        if (lockedTarget && lockedTarget.isAlive() && !sprinting) {
          const tp = lockedTarget.getPosition(new THREE.Vector3());
          targetYaw = Math.atan2(tp.x - this.position.x, tp.z - this.position.z);
        }
        let diff = targetYaw - this.facingYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facingYaw += diff * Math.min(1, dt * 13);
      } else {
        this.state = 'idle';
        if (lockedTarget && lockedTarget.isAlive()) {
          const tp = lockedTarget.getPosition(new THREE.Vector3());
          const targetYaw = Math.atan2(tp.x - this.position.x, tp.z - this.position.z);
          let diff = targetYaw - this.facingYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.facingYaw += diff * Math.min(1, dt * 10);
        }
      }
    }

    resolveWorldCollision(this.position, this.radius);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;

    const sprintingNow = this.state === 'move' && input.isSprinting() && !this.isBlocking;
    this.animateModel(dt, time, this.state === 'move', sprintingNow);
  }

  private animateModel(dt: number, time: number, moving: boolean, sprinting: boolean): void {
    const bp = this.bodyPivot;
    const wp = this.weaponPivot;
    const hp = this.headPivot;
    const tp = this.tailPivot;
    const el = this.earLPivot;
    const er = this.earRPivot;
    const fl = this.footLPivot;
    const fr = this.footRPivot;

    // Reset slash arc
    const arcMat = this.slashArc.material as THREE.MeshBasicMaterial;
    arcMat.opacity = 0;

    if (!bp || !wp) return;

    // Base resting transforms (note: glTF converts Blender Z-up -> Three Y-up!)
    let bodyY = 0.04;
    let bodyRotX = 0;
    let bodyRotZ = 0;
    let bodyScaleY = 1;
    let bodyScaleXZ = 1;
    let weapRotX = 0;
    let weapRotY = 0;
    let weapRotZ = 0;

    if (this.state === 'dead') {
      const t = Math.min(1, this.stateTimer / 0.7);
      bodyRotX = -t * (Math.PI * 0.48);
      bodyY = 0.04 + t * 0.25;
      weapRotX = t * 0.8;
    } else if (this.state === 'roll') {
      // Iconic chinchilla Dust-Bath Roll — FatChong tucks into a spinning fluffy sphere!
      const t = Math.min(1, this.stateTimer / 0.54);
      bodyRotX = t * Math.PI * 2;
      bodyY = 0.36 + Math.sin(t * Math.PI) * 0.16;
      bodyScaleY = 0.84;
      bodyScaleXZ = 1.12;
      weapRotX = -0.6;
    } else if (this.state === 'light1') {
      const t = this.stateTimer / ATTACK_DEFS.light1.duration;
      if (t < 0.32) {
        const w = t / 0.32;
        weapRotY = -1.15 * w;
        weapRotX = -0.45 * w;
        bodyRotX = -0.1 * w;
      } else if (t < 0.64) {
        const s = (t - 0.32) / 0.32;
        weapRotY = THREE.MathUtils.lerp(-1.15, 1.55, s);
        weapRotX = THREE.MathUtils.lerp(-0.45, 0.85, s);
        bodyRotX = 0.22 * Math.sin(s * Math.PI);
        arcMat.opacity = Math.sin(s * Math.PI) * 0.68;
        this.slashArc.rotation.z = THREE.MathUtils.lerp(-0.9, 0.9, s);
      } else {
        const r = (t - 0.64) / 0.36;
        weapRotY = THREE.MathUtils.lerp(1.55, 0, r);
        weapRotX = THREE.MathUtils.lerp(0.85, 0, r);
      }
    } else if (this.state === 'light2') {
      const t = this.stateTimer / ATTACK_DEFS.light2.duration;
      if (t < 0.30) {
        const w = t / 0.30;
        weapRotY = 1.35 * w;
        weapRotX = 0.4 * w;
      } else if (t < 0.64) {
        const s = (t - 0.30) / 0.34;
        weapRotY = THREE.MathUtils.lerp(1.35, -1.55, s);
        weapRotX = THREE.MathUtils.lerp(0.4, 0.85, s);
        bodyRotX = 0.24 * Math.sin(s * Math.PI);
        arcMat.opacity = Math.sin(s * Math.PI) * 0.72;
        this.slashArc.rotation.z = THREE.MathUtils.lerp(1.0, -1.0, s);
      } else {
        const r = (t - 0.64) / 0.36;
        weapRotY = THREE.MathUtils.lerp(-1.55, 0, r);
        weapRotX = THREE.MathUtils.lerp(0.85, 0, r);
      }
    } else if (this.state === 'light3' || this.state === 'heavy' || this.state === 'weaponArt') {
      const def = ATTACK_DEFS[this.state];
      const t = Math.min(1, this.stateTimer / def.duration);
      const jump = this.state === 'weaponArt' ? Math.sin(Math.min(1, t * 1.65) * Math.PI) * 0.78 : 0;
      bodyY += jump;
      if (t < 0.42) {
        const w = t / 0.42;
        weapRotX = -1.35 * w;
        weapRotZ = 0.35 * w;
        bodyRotX = -0.24 * w;
      } else if (t < 0.68) {
        const s = (t - 0.42) / 0.26;
        weapRotX = THREE.MathUtils.lerp(-1.35, 1.48, s);
        weapRotZ = THREE.MathUtils.lerp(0.35, 0.0, s);
        bodyRotX = THREE.MathUtils.lerp(-0.24, 0.36, s);
        arcMat.opacity = Math.sin(s * Math.PI) * 0.9;
        this.slashArc.rotation.z = 0;
      } else {
        const r = (t - 0.68) / 0.32;
        weapRotX = THREE.MathUtils.lerp(1.48, 0, r);
        bodyRotX = THREE.MathUtils.lerp(0.36, 0, r);
      }
    } else if (this.state === 'drink') {
      const t = Math.min(1, this.stateTimer / 1.02);
      const lift = Math.sin(t * Math.PI);
      bodyRotX = -0.18 * lift;
      weapRotY = -0.55 * lift;
      weapRotX = -0.35 * lift;
    } else if (this.state === 'hitstun') {
      const t = Math.sin(Math.min(1, this.stateTimer / 0.32) * Math.PI);
      bodyRotX = -0.34 * t;
      bodyRotZ = 0.16 * t;
    } else if (this.isBlocking) {
      weapRotY = 0.75;
      weapRotZ = 0.85;
      weapRotX = 0.25;
      bodyRotX = 0.08;
    } else if (moving) {
      this.runPhase += dt * (sprinting ? 14.5 : 10.5);
      bodyY = 0.04 + Math.abs(Math.sin(this.runPhase)) * (sprinting ? 0.13 : 0.075);
      bodyRotX = sprinting ? 0.22 : 0.11;
      bodyRotZ = Math.sin(this.runPhase) * 0.08;
      if (fl && fr) {
        fl.rotation.x = Math.sin(this.runPhase) * 0.45;
        fr.rotation.x = -Math.sin(this.runPhase) * 0.45;
      }
    } else {
      // Gentle adorable chinchilla idle breathing!
      const breath = Math.sin(time * 2.4);
      bodyScaleY = 1 + breath * 0.022;
      bodyScaleXZ = 1 - breath * 0.014;
      if (fl && fr) {
        fl.rotation.x *= 0.85;
        fr.rotation.x *= 0.85;
      }
    }

    bp.position.y = bodyY;
    bp.rotation.x = bodyRotX;
    bp.rotation.z = bodyRotZ;
    bp.scale.set(bodyScaleXZ, bodyScaleY, bodyScaleXZ);

    wp.rotation.set(weapRotX, weapRotY, weapRotZ);
    if (this.swordHolder) {
      // Subtle breathing sway on the oversized greatsword
      this.swordHolder.rotation.z = Math.sin(time * 2.2) * 0.025;
    }
    const flare =
      this.state === 'weaponArt' ? 4.2 : this.state === 'heavy' || this.state === 'light3' ? 2.6 : 1.35;
    this.swordEmberLight.intensity = flare + Math.sin(time * 7.5) * 0.2;

    // Expressive ear wiggle & fluffy tail swish!
    if (el && er) {
      const twitch = Math.sin(time * 3.1) * 0.045 + (sprinting ? -0.25 : 0);
      el.rotation.x = -0.24 + twitch;
      er.rotation.x = -0.24 - twitch * 0.7;
    }
    if (tp) {
      tp.rotation.y = Math.sin(time * (moving ? 9.5 : 2.6)) * (moving ? 0.24 : 0.09);
      tp.rotation.x = moving ? -0.18 : 0.04 * Math.sin(time * 2.4);
    }
    if (hp) {
      hp.rotation.y = Math.sin(time * 1.4) * 0.04;
    }
  }
}
