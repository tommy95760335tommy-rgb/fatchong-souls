import * as THREE from 'three';
import { InputManager } from '../engine/InputManager';
import { CameraRig, LockableTarget } from '../engine/CameraRig';
import { VfxSystem } from '../vfx/VfxSystem';
import { SoundEngine } from '../audio/SoundEngine';
import { ProjectileSystem } from '../combat/ProjectileSystem';
import { PlayerProgression, DerivedCombatStats } from '../rpg/PlayerProgression';
import { getArmorById, getShieldById, getWeaponById, WeaponDef } from '../rpg/GameData';

export type PlayerState =
  | 'idle'
  | 'move'
  | 'roll'
  | 'light1'
  | 'light2'
  | 'light3'
  | 'heavy'
  | 'guardCounter'
  | 'weaponArt'
  | 'riposte'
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

export interface DamageOutcome {
  kind: 'hit' | 'blocked' | 'perfectGuard' | 'dodged' | 'perfectDodge' | 'ignored';
  counterStanceDamage: number;
  isBucklerParry: boolean;
}

interface AttackDef {
  duration: number;
  hitStart: number;
  hitEnd: number;
  comboCancelAt: number;
  staminaCost: number;
  fpCost: number;
  damageMult: number;
  stanceMult: number;
  range: number;
  radius: number;
  lungeSpeed: number;
  heavy: boolean;
}

const BASE_ATTACK_DEFS: Record<'light1' | 'light2' | 'light3' | 'heavy' | 'guardCounter' | 'weaponArt', AttackDef> = {
  light1: { duration: 0.56, hitStart: 0.18, hitEnd: 0.34, comboCancelAt: 0.38, staminaCost: 18, fpCost: 0, damageMult: 0.90, stanceMult: 0.85, range: 2.35, radius: 1.55, lungeSpeed: 3.4, heavy: false },
  light2: { duration: 0.56, hitStart: 0.16, hitEnd: 0.33, comboCancelAt: 0.38, staminaCost: 18, fpCost: 0, damageMult: 1.00, stanceMult: 0.95, range: 2.45, radius: 1.65, lungeSpeed: 3.8, heavy: false },
  light3: { duration: 0.72, hitStart: 0.24, hitEnd: 0.44, comboCancelAt: 0.54, staminaCost: 24, fpCost: 0, damageMult: 1.32, stanceMult: 1.35, range: 2.65, radius: 1.85, lungeSpeed: 5.0, heavy: true },
  heavy: { duration: 0.86, hitStart: 0.36, hitEnd: 0.54, comboCancelAt: 0.68, staminaCost: 34, fpCost: 0, damageMult: 1.72, stanceMult: 2.05, range: 2.85, radius: 2.05, lungeSpeed: 4.5, heavy: true },
  guardCounter: { duration: 0.66, hitStart: 0.18, hitEnd: 0.38, comboCancelAt: 0.52, staminaCost: 26, fpCost: 0, damageMult: 1.68, stanceMult: 2.45, range: 3.0, radius: 2.15, lungeSpeed: 6.2, heavy: true },
  weaponArt: { duration: 0.92, hitStart: 0.38, hitEnd: 0.62, comboCancelAt: 0.74, staminaCost: 28, fpCost: 20, damageMult: 2.15, stanceMult: 2.65, range: 3.55, radius: 2.75, lungeSpeed: 7.0, heavy: true },
};

export interface PlayerCallbacks {
  onDamageFlash: () => void;
  onShake: (trauma: number) => void;
  onCombatCallout: (title: string, subtitle: string, theme: 'gold' | 'cyan' | 'crimson') => void;
  onPerfectDodgeSlowMo: () => void;
  onTryRiposte: () => boolean;
}

export class FatChongPlayer {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(0, 0, 10);
  public facingYaw = Math.PI; // Faces -Z down the sanctum walkway
  public radius = 0.52;

  // Live Vitals (synced from PlayerProgression)
  public maxHp = 100;
  public hp = 100;
  public maxFp = 60;
  public fp = 60;
  public maxStamina = 100;
  public stamina = 100;
  public maxFlasks = 5;
  public flasks = 5;
  public derived: DerivedCombatStats;

  public state: PlayerState = 'idle';
  public stateTimer = 0;
  public isBlocking = false;
  public isInvulnerable = false;

  // Advanced Combat Buffs & Windows
  public guardCounterWindow = 0;
  public perfectDodgeBuffTimer = 0;
  public fireGreaseTimer = 0;
  public turtleNeckTimer = 0;
  public starBarrierTimer = 0;

  private blockRaisedAt = -10;
  private wasBlocking = false;
  private lastPerfectDodgeTime = -10;
  private currentTime = 0;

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
  private outfitMeshes: { mesh: THREE.Mesh; origColor: THREE.Color }[] = [];

  // Procedural visual meshes for additional Phase 3 weapons & shields
  private readonly altWeaponHolder = new THREE.Group();
  private readonly katanaMesh: THREE.Group;
  private readonly staffMesh: THREE.Group;
  private readonly halberdMesh: THREE.Group;
  private readonly shieldHolder = new THREE.Group();
  private readonly bucklerMesh: THREE.Group;
  private readonly heaterShieldMesh: THREE.Group;
  private readonly starBarrierMesh: THREE.Mesh;

  private readonly rollDir = new THREE.Vector3(0, 0, -1);
  private readonly moveVec = new THREE.Vector3();
  private readonly camFwd = new THREE.Vector3();
  private readonly camRight = new THREE.Vector3();
  private staminaRegenDelay = 0;
  private estusHealedThisDrink = false;
  private actionEffectFired = false;
  private swingId = 0;
  private dustTick = 0;
  private runPhase = 0;
  private activeAttackDur = 0.56;
  private activeHitStart = 0.18;
  private activeHitEnd = 0.34;
  private activeComboCancel = 0.38;
  private activeLunge = 3.4;
  private activeRange = 2.35;
  private activeLockedTarget: LockableTarget | null = null;

  // Glowing golden fiery slash arc mesh + dynamic ember light on weapon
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
    public readonly progression: PlayerProgression,
    private readonly vfx: VfxSystem,
    private readonly sound: SoundEngine,
    private readonly projectiles: ProjectileSystem,
    private readonly callbacks: PlayerCallbacks,
  ) {
    this.derived = this.progression.computeDerived();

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

    if (this.outfitPivot) {
      this.outfitPivot.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat && mat.color) {
            const cloned = mat.clone();
            m.material = cloned;
            this.outfitMeshes.push({ mesh: m, origColor: cloned.color.clone() });
          }
        }
      });
    }

    this.group.add(modelRoot);

    // Build procedural alternate weapon & shield meshes so equipment switches are immediately visible!
    this.katanaMesh = this.buildKatanaMesh();
    this.staffMesh = this.buildStaffMesh();
    this.halberdMesh = this.buildHalberdMesh();
    this.altWeaponHolder.add(this.katanaMesh, this.staffMesh, this.halberdMesh);
    if (this.weaponPivot) {
      this.weaponPivot.add(this.altWeaponHolder);
    } else {
      this.group.add(this.altWeaponHolder);
    }

    this.bucklerMesh = this.buildBucklerMesh();
    this.heaterShieldMesh = this.buildHeaterShieldMesh();
    this.shieldHolder.add(this.bucklerMesh, this.heaterShieldMesh);
    this.shieldHolder.position.set(-0.56, 0.72, 0.28);
    if (this.bodyPivot) {
      this.bodyPivot.add(this.shieldHolder);
    } else {
      this.group.add(this.shieldHolder);
    }

    // Translucent starlight barrier shell for Cinder Staff Weapon Art
    this.starBarrierMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.92, 18, 14),
      new THREE.MeshBasicMaterial({
        color: 0x8a7bff,
        transparent: true,
        opacity: 0.16,
        wireframe: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.starBarrierMesh.position.y = 0.72;
    this.starBarrierMesh.visible = false;
    this.group.add(this.starBarrierMesh);

    // Warm ember/magic light radiating off weapon onto FatChong's fur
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

    this.syncFromProgression(true);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
  }

  private buildKatanaMesh(): THREE.Group {
    const g = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xb8cad8, metalness: 0.9, roughness: 0.22 });
    const glowMat = new THREE.MeshStandardMaterial({ color: 0x5cd2ff, emissive: 0x3eb8ff, emissiveIntensity: 2.2, roughness: 0.25 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x201c28, roughness: 0.85 });
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.85, 0.08), steelMat);
    blade.position.set(0.32, 1.32, 0.34);
    blade.rotation.x = 0.32;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 1.72, 0.03), glowMat);
    edge.position.set(0.32, 1.32, 0.39);
    edge.rotation.x = 0.32;
    const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.035, 12), new THREE.MeshStandardMaterial({ color: 0xc9a66b, metalness: 0.8, roughness: 0.35 }));
    guard.position.set(0.32, 0.44, 0.06);
    guard.rotation.x = 0.32;
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.44, 8), gripMat);
    hilt.position.set(0.32, 0.22, -0.02);
    hilt.rotation.x = 0.32;
    g.add(blade, edge, guard, hilt);
    return g;
  }

  private buildStaffMesh(): THREE.Group {
    const g = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x453124, roughness: 0.88 });
    const crystalMat = new THREE.MeshStandardMaterial({ color: 0xb496ff, emissive: 0x825cff, emissiveIntensity: 2.6, roughness: 0.18, metalness: 0.2 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 2.05, 8), woodMat);
    shaft.position.set(0.34, 1.05, 0.24);
    shaft.rotation.x = 0.22;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.032, 8, 16), new THREE.MeshStandardMaterial({ color: 0xc9a66b, metalness: 0.82, roughness: 0.3 }));
    ring.position.set(0.34, 2.12, 0.48);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), crystalMat);
    gem.position.set(0.34, 2.12, 0.48);
    g.add(shaft, ring, gem);
    return g;
  }

  private buildHalberdMesh(): THREE.Group {
    const g = new THREE.Group();
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.72, metalness: 0.35 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x4b4e54, metalness: 0.88, roughness: 0.32 });
    const emberMat = new THREE.MeshStandardMaterial({ color: 0xff6e28, emissive: 0xff4d14, emissiveIntensity: 2.1, roughness: 0.3 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 2.55, 8), shaftMat);
    shaft.position.set(0.36, 1.32, 0.35);
    shaft.rotation.x = 0.35;
    const axe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.65, 0.46), ironMat);
    axe.position.set(0.36, 2.18, 0.82);
    axe.rotation.x = 0.35;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.62, 6), ironMat);
    spike.position.set(0.36, 2.66, 0.90);
    spike.rotation.x = 0.35;
    const rune = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.42, 0.1), emberMat);
    rune.position.set(0.36, 2.18, 0.84);
    rune.rotation.x = 0.35;
    g.add(shaft, axe, spike, rune);
    return g;
  }

  private buildBucklerMesh(): THREE.Group {
    const g = new THREE.Group();
    const ashMetal = new THREE.MeshStandardMaterial({ color: 0x9b968d, metalness: 0.65, roughness: 0.52 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, metalness: 0.82, roughness: 0.34 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.07, 20), ashMetal);
    disc.rotation.x = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.035, 8, 24), rimMat);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), rimMat);
    boss.position.z = 0.04;
    g.add(disc, rim, boss);
    return g;
  }

  private buildHeaterShieldMesh(): THREE.Group {
    const g = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x363b42, metalness: 0.82, roughness: 0.34 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, metalness: 0.85, roughness: 0.28 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.72, 0.07), steelMat);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.64, 0.09), trimMat);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.09), trimMat);
    crossH.position.y = 0.1;
    g.add(plate, crossV, crossH);
    return g;
  }

  /** Re-sync vitals, derived RPG stats, and visible weapon/shield/armor meshes */
  public syncFromProgression(refillVitals = false): void {
    const prevMaxHp = this.maxHp;
    const prevMaxFp = this.maxFp;
    const prevMaxStam = this.maxStamina;

    this.derived = this.progression.computeDerived();
    this.maxHp = this.derived.maxHp;
    this.maxFp = this.derived.maxFp;
    this.maxStamina = this.derived.maxStamina;
    this.maxFlasks = this.progression.maxFlasks;

    if (refillVitals) {
      this.hp = this.maxHp;
      this.fp = this.maxFp;
      this.stamina = this.maxStamina;
      this.flasks = this.maxFlasks;
    } else {
      // Preserve ratio or add delta on level up / talisman equip
      if (this.maxHp > prevMaxHp) this.hp += this.maxHp - prevMaxHp;
      if (this.maxFp > prevMaxFp) this.fp += this.maxFp - prevMaxFp;
      if (this.maxStamina > prevMaxStam) this.stamina += this.maxStamina - prevMaxStam;
      this.hp = Math.min(this.hp, this.maxHp);
      this.fp = Math.min(this.fp, this.maxFp);
      this.stamina = Math.min(this.stamina, this.maxStamina);
      this.flasks = Math.min(this.flasks, this.maxFlasks);
    }

    // Visual weapon swap
    const weapon = getWeaponById(this.progression.equippedWeaponId);
    if (this.swordHolder) this.swordHolder.visible = weapon.kind === 'greatsword';
    this.katanaMesh.visible = weapon.kind === 'katana';
    this.staffMesh.visible = weapon.kind === 'staff';
    this.halberdMesh.visible = weapon.kind === 'halberd';

    // Visual shield swap
    const shield = getShieldById(this.progression.equippedShieldId);
    this.bucklerMesh.visible = shield.id === 'volcanic_buckler';
    this.heaterShieldMesh.visible = shield.id === 'lothric_heater_shield';

    // Visual armor & outfit tint
    const armor = getArmorById(this.progression.equippedArmorId);
    if (this.outfitPivot) {
      this.outfitPivot.visible = armor.showKnightOutfit;
    }
    for (const entry of this.outfitMeshes) {
      const mat = entry.mesh.material as THREE.MeshStandardMaterial;
      if (armor.tintHex !== null) {
        mat.color.setHex(armor.tintHex);
      } else {
        mat.color.copy(entry.origColor);
      }
    }

    // Update slash arc & weapon light color to match equipped weapon
    const arcMat = this.slashArc.material as THREE.MeshBasicMaterial;
    arcMat.color.setHex(weapon.accentColor);
    this.swordEmberLight.color.setHex(weapon.accentColor);
  }

  public getWeaponDef(): WeaponDef {
    return getWeaponById(this.progression.equippedWeaponId);
  }

  public respawnAt(spawnPos: THREE.Vector3): void {
    this.syncFromProgression(true);
    this.position.copy(spawnPos);
    this.facingYaw = Math.PI;
    this.state = 'idle';
    this.stateTimer = 0;
    this.isInvulnerable = false;
    this.isBlocking = false;
    this.wasBlocking = false;
    this.guardCounterWindow = 0;
    this.perfectDodgeBuffTimer = 0;
    this.fireGreaseTimer = 0;
    this.turtleNeckTimer = 0;
    this.starBarrierTimer = 0;
    this.hitbox.active = false;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;
  }

  public restAtBonfire(): void {
    this.syncFromProgression(true);
    this.vfx.spawnEstusHeal(this.position);
  }

  public toggleOutfit(): boolean {
    // Quick toggle between naked_fur and best/default knight armor
    const nextId = this.progression.equippedArmorId === 'naked_fur' ? 'ashen_knight' : 'naked_fur';
    this.progression.equippedArmorId = nextId;
    this.progression.save();
    this.syncFromProgression(false);
    return nextId !== 'naked_fur';
  }

  public startRiposte(targetPos: THREE.Vector3): number {
    this.state = 'riposte';
    this.stateTimer = 0;
    this.isBlocking = false;
    this.isInvulnerable = true;
    this.hitbox.active = false;
    this.guardCounterWindow = 0;

    // Face enemy closely
    this.facingYaw = Math.atan2(targetPos.x - this.position.x, targetPos.z - this.position.z);
    this.sound.playRiposteImpact();

    const greaseMult = this.fireGreaseTimer > 0 ? 1.22 : 1.0;
    const dodgeMult = this.perfectDodgeBuffTimer > 0 ? 1.25 : 1.0;
    this.perfectDodgeBuffTimer = 0;

    const critDamage = Math.round(
      this.derived.weaponAR * 2.85 * this.derived.critAndCounterMult * greaseMult * dodgeMult,
    );

    if (this.derived.fpOnCritOrDeflect > 0) {
      this.fp = Math.min(this.maxFp, this.fp + this.derived.fpOnCritOrDeflect);
    }

    return critDamage;
  }

  public takeDamage(amount: number, attackerPos: THREE.Vector3, heavyHit = false): DamageOutcome {
    if (this.state === 'dead' || this.state === 'riposte') {
      return { kind: 'ignored', counterStanceDamage: 0, isBucklerParry: false };
    }

    // 1. Roll i-frames -> Check for PERFECT DODGE (精準迴避)!
    if (this.isInvulnerable) {
      const perfectWindow = this.derived.loadTier === 'light' ? 0.25 : 0.20;
      if (this.state === 'roll' && this.stateTimer <= perfectWindow && this.currentTime - this.lastPerfectDodgeTime > 0.35) {
        this.lastPerfectDodgeTime = this.currentTime;
        this.stamina = Math.min(this.maxStamina, this.stamina + 28);
        this.perfectDodgeBuffTimer = 3.2;
        this.sound.playPerfectDodge();
        this.vfx.spawnPerfectDodgeFlash(this.position);
        this.callbacks.onPerfectDodgeSlowMo();
        this.callbacks.onCombatCallout('精準迴避', 'PERFECT DODGE · 耐力回復＋反擊增傷', 'cyan');
        return { kind: 'perfectDodge', counterStanceDamage: 0, isBucklerParry: false };
      }
      this.vfx.spawnDustBathRoll(this.position);
      return { kind: 'dodged', counterStanceDamage: 0, isBucklerParry: false };
    }

    // 2. Guard / Perfect Guard (格擋 & 精準格擋 / 彈反)!
    if (this.isBlocking && this.stamina > 4) {
      const toAttacker = new THREE.Vector3().subVectors(attackerPos, this.position).setY(0);
      if (toAttacker.lengthSq() > 0.0001) toAttacker.normalize();
      const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
      if (toAttacker.dot(fwd) > 0.1) {
        const shield = getShieldById(this.progression.equippedShieldId);
        const timeSinceRaise = this.currentTime - this.blockRaisedAt;

        // PERFECT GUARD / PARRY!
        if (timeSinceRaise <= this.derived.perfectGuardWindow) {
          this.stamina = Math.max(4, this.stamina - (heavyHit ? 6 : 2));
          this.staminaRegenDelay = 0.2;
          this.guardCounterWindow = 1.25;
          if (this.derived.fpOnCritOrDeflect > 0) {
            this.fp = Math.min(this.maxFp, this.fp + this.derived.fpOnCritOrDeflect);
          }
          const isBuckler = shield.isBuckler && this.derived.shieldReqMet;
          this.sound.playPerfectGuard(isBuckler);
          this.vfx.spawnPerfectGuardBurst(this.position.clone().add(new THREE.Vector3(0, 0.85, 0)), isBuckler);
          this.callbacks.onShake(0.42);
          this.callbacks.onCombatCallout(
            isBuckler ? '浴沙彈反' : '精準格擋',
            isBuckler ? 'VOLCANIC PARRY · 重創敵人架勢！按右鍵防禦反擊' : 'PERFECT GUARD · 0 傷害！按右鍵發動防禦反擊',
            'gold',
          );
          return {
            kind: 'perfectGuard',
            counterStanceDamage: this.derived.perfectGuardStanceDmg,
            isBucklerParry: isBuckler,
          };
        }

        // STANDARD GUARD
        const guardBoostFactor = Math.max(0.25, 1 - this.derived.guardBoost / 115);
        const stamCost = Math.round((heavyHit ? 42 : 24) * guardBoostFactor);
        this.stamina = Math.max(0, this.stamina - stamCost);
        this.staminaRegenDelay = 0.72;
        const mitigated = amount * (1 - this.derived.guardNegation);
        const finalDmg = Math.round(mitigated * (1 - this.derived.damageNegation * 0.5));
        this.sound.playGuardClang();
        this.vfx.spawnHitSparks(this.position.clone().add(new THREE.Vector3(0, 0.78, 0)), false);
        this.callbacks.onShake(0.26);

        if (this.stamina <= 0) {
          // Guard Break!
          this.state = 'hitstun';
          this.stateTimer = 0;
          this.isBlocking = false;
          this.guardCounterWindow = 0;
          this.callbacks.onCombatCallout('防禦崩潰', 'GUARD BROKEN · 耐力耗盡', 'crimson');
        } else {
          this.guardCounterWindow = 1.0;
        }

        if (finalDmg > 0) {
          this.hp = Math.max(0, this.hp - finalDmg);
          if (this.hp <= 0) this.enterDead();
        }
        return { kind: 'blocked', counterStanceDamage: 0, isBucklerParry: false };
      }
    }

    // 3. Direct Hit (Apply Armor Negation + Star Barrier)
    let dmgMult = 1 - this.derived.damageNegation;
    if (this.starBarrierTimer > 0) dmgMult *= 0.75;
    const finalDmg = Math.max(1, Math.round(amount * dmgMult));

    this.hp = Math.max(0, this.hp - finalDmg);
    this.sound.playHitImpact(heavyHit);
    this.vfx.spawnBloodImpact(this.position.clone().add(new THREE.Vector3(0, 0.65, 0)));
    this.callbacks.onDamageFlash();
    this.callbacks.onShake(heavyHit ? 0.58 : 0.34);

    // Knockback away from attacker
    const kb = new THREE.Vector3().subVectors(this.position, attackerPos).setY(0);
    if (kb.lengthSq() > 0.001) {
      kb.normalize();
      this.position.addScaledVector(kb, heavyHit ? 0.82 : 0.40);
    }

    if (this.hp <= 0) {
      this.enterDead();
    } else {
      // High Poise armor can poise through light attacks during swings!
      const canHyperArmor = !heavyHit && this.derived.poise >= 40 && (this.state === 'heavy' || this.state === 'weaponArt' || this.state === 'guardCounter');
      if (!canHyperArmor) {
        this.state = 'hitstun';
        this.stateTimer = heavyHit ? 0.44 : 0.28;
        this.hitbox.active = false;
      }
    }
    return { kind: 'hit', counterStanceDamage: 0, isBucklerParry: false };
  }

  private enterDead(): void {
    this.state = 'dead';
    this.stateTimer = 0;
    this.hitbox.active = false;
    this.isInvulnerable = false;
    this.isBlocking = false;
    this.guardCounterWindow = 0;
  }

  private startAttack(
    type: 'light1' | 'light2' | 'light3' | 'heavy' | 'guardCounter' | 'weaponArt',
    lockedTarget: LockableTarget | null,
  ): boolean {
    const weapon = this.getWeaponDef();
    const base = BASE_ATTACK_DEFS[type];

    // Enforce Stat Requirements on Weapon Art (just like Elden Ring!)
    if (type === 'weaponArt' && !this.derived.weaponReqMet) {
      this.callbacks.onCombatCallout('能力不足', `無法施展戰技 · 缺少 ${this.derived.weaponMissingReqs.join(' / ')}`, 'crimson');
      return false;
    }

    const reqStamPenalty = this.derived.weaponReqMet ? 1.0 : 1.3;
    const staminaCost = Math.round(base.staminaCost * weapon.staminaMult * reqStamPenalty);
    const fpCost =
      type === 'weaponArt'
        ? weapon.weaponArtFp
        : weapon.kind === 'staff'
          ? type === 'heavy'
            ? 10
            : 5
          : 0;

    if (this.stamina < 6) return false;
    if (fpCost > 0 && this.fp < fpCost) {
      this.callbacks.onCombatCallout('專注值不足', `需要 ${fpCost} FP`, 'crimson');
      return false;
    }

    this.stamina = Math.max(0, this.stamina - staminaCost);
    this.fp = Math.max(0, this.fp - fpCost);
    this.staminaRegenDelay = 0.68;

    this.state = type;
    this.stateTimer = 0;
    this.swingId++;
    this.actionEffectFired = false;
    this.activeLockedTarget = lockedTarget;
    this.guardCounterWindow = 0;

    const spd = weapon.speedMult;
    this.activeAttackDur = base.duration / spd;
    this.activeHitStart = base.hitStart / spd;
    this.activeHitEnd = base.hitEnd / spd;
    this.activeComboCancel = base.comboCancelAt / spd;
    this.activeLunge = base.lungeSpeed;
    this.activeRange = base.range * weapon.rangeMult;

    const greaseMult = this.fireGreaseTimer > 0 ? 1.22 : 1.0;
    const dodgeMult = this.perfectDodgeBuffTimer > 0 ? 1.25 : 1.0;
    const counterMult = type === 'guardCounter' ? this.derived.critAndCounterMult : 1.0;
    if (this.perfectDodgeBuffTimer > 0) this.perfectDodgeBuffTimer = 0;

    this.hitbox.swingId = this.swingId;
    this.hitbox.damage = Math.max(6, Math.round(this.derived.weaponAR * base.damageMult * greaseMult * dodgeMult * counterMult));
    this.hitbox.stagger = Math.round(this.derived.weaponStance * base.stanceMult * dodgeMult);
    this.hitbox.radius = base.radius * Math.min(1.22, weapon.rangeMult);
    this.hitbox.heavy = base.heavy;
    this.hitbox.active = false;

    if (lockedTarget && lockedTarget.isAlive()) {
      const tp = lockedTarget.getPosition(new THREE.Vector3());
      this.facingYaw = Math.atan2(tp.x - this.position.x, tp.z - this.position.z);
    }

    if (type === 'guardCounter') {
      this.sound.playGuardCounterChime();
      this.callbacks.onCombatCallout('防禦反擊', 'GUARD COUNTER · 高額失衡削韌！', 'gold');
    } else if (weapon.kind === 'staff') {
      this.sound.playSpellCast();
    } else {
      this.sound.playSwordSwing(base.heavy);
    }
    return true;
  }

  private startRoll(moveDir: THREE.Vector3): boolean {
    if (this.derived.loadTier === 'overloaded') {
      this.callbacks.onCombatCallout('裝備超重', '負重超過 100% 無法翻滾！請按 Tab 調整裝備', 'crimson');
      return false;
    }
    const rollCost = this.derived.loadTier === 'light' ? 18 : this.derived.loadTier === 'heavy' ? 28 : 22;
    if (this.stamina < 10) return false;
    this.stamina = Math.max(0, this.stamina - rollCost);
    this.staminaRegenDelay = this.derived.loadTier === 'heavy' ? 0.72 : 0.52;
    this.state = 'roll';
    this.stateTimer = 0;
    this.hitbox.active = false;
    this.isBlocking = false;
    this.guardCounterWindow = 0;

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

  private fireSpecialEffect(weapon: WeaponDef): void {
    const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    const spawnOrigin = this.position.clone().addScaledVector(fwd, 1.05).add(new THREE.Vector3(0, 0.95, 0));
    const target = this.activeLockedTarget && this.activeLockedTarget.isAlive() ? this.activeLockedTarget : null;

    if (weapon.kind === 'staff') {
      if (this.state === 'weaponArt') {
        // Triple Homing Starlight Orbs + 12s Damage Reduction Barrier!
        this.starBarrierTimer = 12.0;
        this.sound.playSpellCast();
        this.vfx.spawnShockwave(this.position, 4.2, 0x9b7aff, 0.5);
        for (const angleOffset of [-0.32, 0, 0.32]) {
          const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angleOffset);
          this.projectiles.spawnProjectile({
            owner: 'player',
            origin: spawnOrigin.clone().add(new THREE.Vector3(0, 0.25, 0)),
            direction: dir,
            speed: 15.5,
            radius: 0.42,
            damage: Math.round(this.hitbox.damage * 0.42),
            stanceDamage: Math.round(this.hitbox.stagger * 0.4),
            heavy: true,
            color: 0x9f7fff,
            life: 2.8,
            shape: 'orb',
            homingTarget: target ? { ...target, radius: target.isBoss ? 1.25 : 0.65 } : null,
            homingTurnRate: 4.5,
          });
        }
        this.callbacks.onCombatCallout('星塵微光護體', '3 枚追蹤星彈發射 · 12 秒減傷 25%', 'cyan');
      } else {
        // Light/Heavy Glintstone Cinder Orb!
        const isHeavy = this.state === 'heavy' || this.state === 'light3' || this.state === 'guardCounter';
        this.projectiles.spawnProjectile({
          owner: 'player',
          origin: spawnOrigin,
          direction: fwd,
          speed: isHeavy ? 18.0 : 16.0,
          radius: isHeavy ? 0.52 : 0.34,
          damage: this.hitbox.damage,
          stanceDamage: this.hitbox.stagger,
          heavy: isHeavy,
          color: isHeavy ? 0xc08aff : 0x80b8ff,
          life: 2.4,
          shape: 'orb',
          homingTarget: target ? { ...target, radius: target.isBoss ? 1.25 : 0.65 } : null,
          homingTurnRate: 3.8,
        });
      }
      return;
    }

    if (this.state === 'weaponArt') {
      if (weapon.kind === 'katana') {
        // Transient Moonlight Crescent Wave (隙月居合斬)!
        this.sound.playSpellCast();
        this.sound.playSwordSwing(true);
        this.vfx.spawnShockwave(this.hitbox.center, 4.0, 0x5cd2ff, 0.45);
        this.projectiles.spawnProjectile({
          owner: 'player',
          origin: spawnOrigin,
          direction: fwd,
          speed: 21.0,
          radius: 1.1,
          damage: Math.round(this.hitbox.damage * 0.88),
          stanceDamage: Math.round(this.hitbox.stagger * 0.95),
          heavy: true,
          color: 0x5ed8ff,
          life: 1.35,
          shape: 'crescent',
        });
        this.callbacks.onShake(0.38);
      } else {
        // Greatsword Ember Groundslam / Halberd Judge's Charge Blast
        this.sound.playEmberBlast();
        this.vfx.spawnShockwave(this.hitbox.center, weapon.kind === 'halberd' ? 5.2 : 4.6, weapon.accentColor, 0.55);
        this.vfx.spawnHitSparks(this.hitbox.center, true);
        this.callbacks.onShake(0.48);
      }
    }
  }

  private useQuickConsumable(): void {
    const usedId = this.progression.consumeQuickItem();
    if (!usedId) {
      this.callbacks.onCombatCallout('道具已耗盡', '請於篝火「餘燼商店」補充消耗品', 'crimson');
      return;
    }
    this.sound.playEstusDrink();
    if (usedId === 'fire_grease') {
      this.fireGreaseTimer = 30.0;
      this.vfx.spawnBonfireBurst(this.position);
      this.callbacks.onCombatCallout('餘燼松脂', '30 秒內武器附加火焰餘燼傷害 +22%', 'gold');
    } else if (usedId === 'turtle_neck') {
      this.turtleNeckTimer = 30.0;
      this.vfx.spawnEstusHeal(this.position);
      this.callbacks.onCombatCallout('提摩西綠花草', '30 秒內耐力回復速度 +40%', 'gold');
    } else if (usedId === 'starlight_shard') {
      this.fp = Math.min(this.maxFp, this.fp + 45);
      this.vfx.spawnPerfectDodgeFlash(this.position);
      this.callbacks.onCombatCallout('星光碎片', '回復 45 點 FP（專注值）', 'cyan');
    }
  }

  public update(
    dt: number,
    time: number,
    input: InputManager,
    cameraRig: CameraRig,
    lockedTarget: LockableTarget | null,
    resolveWorldCollision: (pos: THREE.Vector3, radius: number) => void,
  ): void {
    this.currentTime = time;
    this.stateTimer += dt;
    this.isInvulnerable = false;
    this.hitbox.active = false;

    if (this.guardCounterWindow > 0) this.guardCounterWindow = Math.max(0, this.guardCounterWindow - dt);
    if (this.perfectDodgeBuffTimer > 0) this.perfectDodgeBuffTimer = Math.max(0, this.perfectDodgeBuffTimer - dt);
    if (this.fireGreaseTimer > 0) this.fireGreaseTimer = Math.max(0, this.fireGreaseTimer - dt);
    if (this.turtleNeckTimer > 0) this.turtleNeckTimer = Math.max(0, this.turtleNeckTimer - dt);
    if (this.starBarrierTimer > 0) this.starBarrierTimer = Math.max(0, this.starBarrierTimer - dt);
    this.starBarrierMesh.visible = this.starBarrierTimer > 0;
    if (this.starBarrierMesh.visible) {
      this.starBarrierMesh.rotation.y = time * 1.4;
    }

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

    // Cycle consumable anytime
    if (input.consumeAction('cycleItem')) {
      this.progression.cycleQuickConsumable();
    }

    // Stamina regeneration (affected by blocking, Equip Load, Green Turtle Talisman & Turtle Neck)
    if (this.staminaRegenDelay > 0) {
      this.staminaRegenDelay -= dt;
    } else if (this.state === 'idle' || this.state === 'move') {
      const baseRate = this.isBlocking ? 10 : 38;
      const consumableMult = this.turtleNeckTimer > 0 ? 1.4 : 1.0;
      const rate = baseRate * this.derived.staminaRegenMult * consumableMult;
      this.stamina = Math.min(this.maxStamina, this.stamina + rate * dt);
    }

    // --- State Machine Updates ---
    if (this.state === 'riposte') {
      this.isInvulnerable = true;
      this.isBlocking = false;
      if (this.stateTimer >= 0.78) {
        this.state = 'idle';
        this.stateTimer = 0;
      }
    } else if (this.state === 'hitstun') {
      this.isBlocking = false;
      if (this.stateTimer >= 0.32) {
        this.state = 'idle';
        this.stateTimer = 0;
      }
    } else if (this.state === 'roll') {
      const tier = this.derived.loadTier;
      const dur = tier === 'light' ? 0.48 : tier === 'heavy' ? 0.68 : 0.54;
      const iStart = tier === 'light' ? 0.02 : tier === 'heavy' ? 0.05 : 0.03;
      const iEnd = tier === 'light' ? 0.36 : tier === 'heavy' ? 0.24 : 0.33;
      const rollSpd = tier === 'light' ? 11.0 : tier === 'heavy' ? 7.2 : 9.8;

      this.isInvulnerable = this.stateTimer >= iStart && this.stateTimer <= iEnd;
      const speedCurve = this.stateTimer < dur * 0.66 ? rollSpd : 3.0;
      this.position.addScaledVector(this.rollDir, speedCurve * dt);
      this.dustTick += dt;
      if (this.dustTick >= 0.11 && this.stateTimer < dur * 0.78) {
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
      this.state === 'guardCounter' ||
      this.state === 'weaponArt'
    ) {
      this.isBlocking = false;
      const weapon = this.getWeaponDef();

      if (this.stateTimer < this.activeHitEnd) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        const lungeFactor = Math.max(0, 1 - this.stateTimer / this.activeHitEnd);
        const lungeScale = weapon.kind === 'staff' ? 0.22 : 1.0;
        this.position.addScaledVector(fwd, this.activeLunge * lungeFactor * lungeScale * dt);
      }

      if (this.stateTimer >= this.activeHitStart && this.stateTimer <= this.activeHitEnd) {
        const fwd = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
        this.hitbox.center.copy(this.position).addScaledVector(fwd, this.activeRange * 0.62);
        this.hitbox.center.y += 0.85;

        // Staff uses ranged projectiles instead of melee hitbox (still allows short poke on light1)
        if (weapon.kind !== 'staff') {
          this.hitbox.active = true;
        }

        if (!this.actionEffectFired && (weapon.kind === 'staff' || this.state === 'weaponArt')) {
          this.actionEffectFired = true;
          this.fireSpecialEffect(weapon);
        }
      }

      if (this.stateTimer >= this.activeComboCancel) {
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

      if (this.stateTimer >= this.activeAttackDur) {
        this.state = 'idle';
        this.stateTimer = 0;
      }
    } else {
      // Idle or Move
      const wantsBlock = input.isBlocking() && this.stamina > 5;
      if (wantsBlock && !this.wasBlocking) {
        this.blockRaisedAt = time;
      }
      this.wasBlocking = wantsBlock;
      this.isBlocking = wantsBlock;

      if (input.consumeAction('roll')) {
        this.startRoll(this.moveVec);
      } else if (input.consumeAction('weaponArt')) {
        this.startAttack('weaponArt', lockedTarget);
      } else if (input.consumeAction('heavyAttack')) {
        if (this.guardCounterWindow > 0) {
          this.startAttack('guardCounter', lockedTarget);
        } else {
          this.startAttack('heavy', lockedTarget);
        }
      } else if (input.consumeAction('lightAttack')) {
        // Attempt Critical Riposte if standing right in front of a Stance-Broken enemy!
        if (!this.callbacks.onTryRiposte()) {
          this.startAttack('light1', lockedTarget);
        }
      } else if (input.consumeAction('estus') && this.flasks > 0 && this.hp < this.maxHp) {
        this.flasks--;
        this.state = 'drink';
        this.stateTimer = 0;
        this.estusHealedThisDrink = false;
        this.sound.playEstusDrink();
      } else if (input.consumeAction('useItem')) {
        this.useQuickConsumable();
      } else if (hasMove) {
        this.state = 'move';
        const canSprint = this.derived.loadTier !== 'overloaded';
        const sprinting = canSprint && input.isSprinting() && !this.isBlocking && this.stamina > 4;
        let speed = this.isBlocking ? 2.6 : this.derived.loadTier === 'overloaded' ? 2.4 : 4.9;
        if (sprinting) {
          speed = this.derived.loadTier === 'light' ? 7.9 : 7.4;
          this.stamina = Math.max(0, this.stamina - 18 * dt);
          this.staminaRegenDelay = 0.45;
        }
        this.position.addScaledVector(this.moveVec, speed * dt);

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

    if (this.state !== 'idle' && this.state !== 'move') {
      this.wasBlocking = false;
    }

    resolveWorldCollision(this.position, this.radius);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingYaw;

    const sprintingNow = this.state === 'move' && input.isSprinting() && !this.isBlocking && this.derived.loadTier !== 'overloaded';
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

    const arcMat = this.slashArc.material as THREE.MeshBasicMaterial;
    arcMat.opacity = 0;

    if (!bp || !wp) return;

    let bodyY = 0.04;
    let bodyRotX = 0;
    let bodyRotZ = 0;
    let bodyScaleY = 1;
    let bodyScaleXZ = 1;
    let weapRotX = 0;
    let weapRotY = 0;
    let weapRotZ = 0;

    // Position left-hand shield cleanly (raised in front when blocking)
    if (this.isBlocking) {
      this.shieldHolder.position.set(-0.22, 0.84, 0.62);
      this.shieldHolder.rotation.set(0, 0.25, 0);
    } else {
      this.shieldHolder.position.set(-0.56, 0.68, 0.22);
      this.shieldHolder.rotation.set(0, -0.75, 0);
    }

    if (this.state === 'dead') {
      const t = Math.min(1, this.stateTimer / 0.7);
      bodyRotX = -t * (Math.PI * 0.48);
      bodyY = 0.04 + t * 0.25;
      weapRotX = t * 0.8;
    } else if (this.state === 'riposte') {
      const t = Math.min(1, this.stateTimer / 0.78);
      if (t < 0.35) {
        const w = t / 0.35;
        weapRotX = -1.45 * w;
        bodyRotX = -0.25 * w;
      } else if (t < 0.7) {
        const s = (t - 0.35) / 0.35;
        weapRotX = THREE.MathUtils.lerp(-1.45, 1.55, s);
        bodyRotX = 0.38 * Math.sin(s * Math.PI);
        arcMat.opacity = Math.sin(s * Math.PI) * 1.0;
      } else {
        const r = (t - 0.7) / 0.3;
        weapRotX = THREE.MathUtils.lerp(1.55, 0, r);
      }
    } else if (this.state === 'roll') {
      const dur = this.derived.loadTier === 'light' ? 0.48 : this.derived.loadTier === 'heavy' ? 0.68 : 0.54;
      const t = Math.min(1, this.stateTimer / dur);
      bodyRotX = t * Math.PI * 2;
      bodyY = 0.36 + Math.sin(t * Math.PI) * (this.derived.loadTier === 'heavy' ? 0.08 : 0.16);
      bodyScaleY = 0.84;
      bodyScaleXZ = 1.12;
      weapRotX = -0.6;
    } else if (this.state === 'light1') {
      const t = Math.min(1, this.stateTimer / this.activeAttackDur);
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
        if (this.getWeaponDef().kind !== 'staff') {
          arcMat.opacity = Math.sin(s * Math.PI) * 0.68;
          this.slashArc.rotation.z = THREE.MathUtils.lerp(-0.9, 0.9, s);
        }
      } else {
        const r = (t - 0.64) / 0.36;
        weapRotY = THREE.MathUtils.lerp(1.55, 0, r);
        weapRotX = THREE.MathUtils.lerp(0.85, 0, r);
      }
    } else if (this.state === 'light2') {
      const t = Math.min(1, this.stateTimer / this.activeAttackDur);
      if (t < 0.30) {
        const w = t / 0.30;
        weapRotY = 1.35 * w;
        weapRotX = 0.4 * w;
      } else if (t < 0.64) {
        const s = (t - 0.30) / 0.34;
        weapRotY = THREE.MathUtils.lerp(1.35, -1.55, s);
        weapRotX = THREE.MathUtils.lerp(0.4, 0.85, s);
        bodyRotX = 0.24 * Math.sin(s * Math.PI);
        if (this.getWeaponDef().kind !== 'staff') {
          arcMat.opacity = Math.sin(s * Math.PI) * 0.72;
          this.slashArc.rotation.z = THREE.MathUtils.lerp(1.0, -1.0, s);
        }
      } else {
        const r = (t - 0.64) / 0.36;
        weapRotY = THREE.MathUtils.lerp(-1.55, 0, r);
        weapRotX = THREE.MathUtils.lerp(0.85, 0, r);
      }
    } else if (this.state === 'light3' || this.state === 'heavy' || this.state === 'guardCounter' || this.state === 'weaponArt') {
      const t = Math.min(1, this.stateTimer / this.activeAttackDur);
      const jump = this.state === 'weaponArt' && this.getWeaponDef().kind !== 'staff' ? Math.sin(Math.min(1, t * 1.65) * Math.PI) * 0.78 : 0;
      bodyY += jump;
      if (t < 0.38) {
        const w = t / 0.38;
        weapRotX = -1.35 * w;
        weapRotZ = 0.35 * w;
        bodyRotX = -0.24 * w;
      } else if (t < 0.68) {
        const s = (t - 0.38) / 0.30;
        weapRotX = THREE.MathUtils.lerp(-1.35, 1.48, s);
        weapRotZ = THREE.MathUtils.lerp(0.35, 0.0, s);
        bodyRotX = THREE.MathUtils.lerp(-0.24, 0.36, s);
        if (this.getWeaponDef().kind !== 'staff') {
          arcMat.opacity = Math.sin(s * Math.PI) * 0.92;
          this.slashArc.rotation.z = 0;
        }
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
      if (this.derived.twoHanding) {
        weapRotY = 0.75;
        weapRotZ = 0.85;
        weapRotX = 0.25;
      } else {
        weapRotY = -0.25;
        weapRotX = -0.2;
      }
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
      this.swordHolder.rotation.z = Math.sin(time * 2.2) * 0.025;
    }

    const flare =
      this.state === 'weaponArt' || this.state === 'guardCounter' || this.state === 'riposte'
        ? 4.4
        : this.fireGreaseTimer > 0
          ? 3.1
          : this.state === 'heavy' || this.state === 'light3'
            ? 2.6
            : 1.35;
    this.swordEmberLight.intensity = flare + Math.sin(time * 7.5) * 0.25;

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
