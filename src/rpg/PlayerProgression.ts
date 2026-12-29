import {
  ARMOR_CATALOG,
  EquipLoadTier,
  getArmorById,
  getItemById,
  getShieldById,
  getTalismanById,
  getWeaponById,
  MAX_WEAPON_UPGRADE,
  PlayerStats,
  SCALING_COEFF,
  SHIELD_CATALOG,
  ShieldDef,
  StatKey,
  TALISMAN_CATALOG,
  TalismanDef,
  UPGRADE_RECIPES,
  WEAPON_CATALOG,
  WeaponDef,
} from './GameData';

const SAVE_KEY = 'fatchong_souls_phase3_save_v1';

export interface BloodstainData {
  amount: number;
  x: number;
  z: number;
}

export interface DerivedCombatStats {
  maxHp: number;
  maxFp: number;
  maxStamina: number;
  maxEquipLoad: number;
  currentEquipLoad: number;
  equipLoadRatio: number;
  loadTier: EquipLoadTier;
  damageNegation: number;
  poise: number;
  staminaRegenMult: number;
  critAndCounterMult: number;
  fpOnCritOrDeflect: number;
  weaponAR: number;
  weaponStance: number;
  weaponReqMet: boolean;
  weaponMissingReqs: string[];
  shieldReqMet: boolean;
  twoHanding: boolean;
  effectiveStr: number;
  guardNegation: number;
  guardBoost: number;
  perfectGuardWindow: number;
  perfectGuardStanceDmg: number;
}

interface SerializedSave {
  version: number;
  level: number;
  souls: number;
  stats: PlayerStats;
  maxFlasks: number;
  ownedWeapons: string[];
  ownedShields: string[];
  ownedArmors: string[];
  ownedTalismans: string[];
  weaponUpgrades: Record<string, number>;
  items: Record<string, number>;
  shopPurchasedCounts: Record<string, number>;
  equippedWeaponId: string;
  equippedShieldId: string;
  equippedArmorId: string;
  equippedTalismans: [string | null, string | null];
  quickConsumableId: string;
  litBonfires: string[];
  lastBonfireId: string;
  defeatedBosses: string[];
  bloodstain: BloodstainData | null;
}

const DEFAULT_STATS: PlayerStats = {
  vigor: 10,
  mind: 10,
  endurance: 10,
  strength: 12,
  dexterity: 10,
  intelligence: 8,
};

export class PlayerProgression {
  public level = 1;
  public souls = 0;
  public stats: PlayerStats = { ...DEFAULT_STATS };
  public maxFlasks = 5;

  public ownedWeapons = new Set<string>(['applewood_greatsword']);
  public ownedShields = new Set<string>(['none']);
  public ownedArmors = new Set<string>(['naked_fur', 'ashen_knight']);
  public ownedTalismans = new Set<string>();
  public weaponUpgrades: Record<string, number> = { applewood_greatsword: 0 };
  public items: Record<string, number> = {
    smithing_stone_1: 1,
    fire_grease: 2,
    turtle_neck: 2,
    starlight_shard: 1,
  };
  public shopPurchasedCounts: Record<string, number> = {};

  public equippedWeaponId = 'applewood_greatsword';
  public equippedShieldId = 'none';
  public equippedArmorId = 'ashen_knight';
  public equippedTalismans: [string | null, string | null] = [null, null];
  public quickConsumableId = 'fire_grease';

  public litBonfires = new Set<string>();
  public lastBonfireId = 'start';
  public defeatedBosses = new Set<string>();
  public bloodstain: BloodstainData | null = null;

  constructor() {
    this.load();
  }

  /** Elden Ring-inspired smooth rune cost curve */
  public getLevelCost(targetFromLevel = this.level): number {
    const n = Math.max(0, targetFromLevel - 1);
    return Math.round((250 + n * 145 + Math.pow(n, 1.82) * 42) / 10) * 10;
  }

  public getWeaponUpgradeLevel(weaponId = this.equippedWeaponId): number {
    return this.weaponUpgrades[weaponId] ?? 0;
  }

  public getWeaponDisplayName(weaponId = this.equippedWeaponId): string {
    const def = getWeaponById(weaponId);
    const lv = this.getWeaponUpgradeLevel(weaponId);
    return lv > 0 ? `${def.name} +${lv}` : def.name;
  }

  public getActiveTalismans(): TalismanDef[] {
    const list: TalismanDef[] = [];
    for (const id of this.equippedTalismans) {
      if (!id) continue;
      const t = getTalismanById(id);
      if (t) list.push(t);
    }
    return list;
  }

  public checkWeaponReqs(
    weapon: WeaponDef,
    stats: PlayerStats,
    twoHanding: boolean,
  ): { met: boolean; missing: string[] } {
    const effStr = twoHanding ? Math.floor(stats.strength * 1.5) : stats.strength;
    const missing: string[] = [];
    if (effStr < weapon.req.str) missing.push(`力氣 ${weapon.req.str}`);
    if (stats.dexterity < weapon.req.dex) missing.push(`靈巧 ${weapon.req.dex}`);
    if (stats.intelligence < weapon.req.int) missing.push(`智力 ${weapon.req.int}`);
    return { met: missing.length === 0, missing };
  }

  public checkShieldReqs(shield: ShieldDef, stats: PlayerStats): boolean {
    if (shield.id === 'none') return true;
    return (
      stats.strength >= shield.req.str &&
      stats.dexterity >= shield.req.dex &&
      stats.intelligence >= shield.req.int
    );
  }

  public computeWeaponAR(
    weapon: WeaponDef,
    upgradeLevel: number,
    stats: PlayerStats,
    twoHanding: boolean,
  ): { ar: number; stance: number; reqMet: boolean; missing: string[] } {
    const { met, missing } = this.checkWeaponReqs(weapon, stats, twoHanding);
    const upgradeBaseMult = 1 + upgradeLevel * 0.14;
    const upgradeScaleMult = 1 + upgradeLevel * 0.09;
    const base = weapon.baseDamage * upgradeBaseMult;

    const effStr = twoHanding ? Math.floor(stats.strength * 1.5) : stats.strength;
    const statFactor = (val: number): number => {
      if (val <= 10) return val * 0.015;
      if (val <= 40) return 0.15 + (val - 10) * 0.028;
      return 0.99 + (val - 40) * 0.01;
    };

    const strBonus = base * SCALING_COEFF[weapon.scaling.str] * statFactor(effStr) * upgradeScaleMult;
    const dexBonus = base * SCALING_COEFF[weapon.scaling.dex] * statFactor(stats.dexterity) * upgradeScaleMult;
    const intBonus = base * SCALING_COEFF[weapon.scaling.int] * statFactor(stats.intelligence) * upgradeScaleMult;

    let ar = base + strBonus + dexBonus + intBonus;
    let stance = weapon.baseStance * (1 + upgradeLevel * 0.05);
    if (!met) {
      ar *= 0.55; // Elden Ring insufficient stat penalty!
      stance *= 0.65;
    }
    return {
      ar: Math.max(8, Math.round(ar)),
      stance: Math.round(stance),
      reqMet: met,
      missing,
    };
  }

  public computeDerived(overrideStats?: PlayerStats): DerivedCombatStats {
    const s = overrideStats ?? this.stats;
    const weapon = getWeaponById(this.equippedWeaponId);
    const shield = getShieldById(this.equippedShieldId);
    const armor = getArmorById(this.equippedArmorId);
    const talismans = this.getActiveTalismans();

    let hpMult = 1;
    let staminaRegenMult = 1;
    let equipLoadMult = 1;
    let critAndCounterMult = 1;
    let fpOnCritOrDeflect = 0;

    let talismanWeight = 0;
    for (const t of talismans) {
      talismanWeight += t.weight;
      if (t.hpMult) hpMult *= t.hpMult;
      if (t.staminaRegenMult) staminaRegenMult *= t.staminaRegenMult;
      if (t.equipLoadMult) equipLoadMult *= t.equipLoadMult;
      if (t.critAndCounterMult) critAndCounterMult *= t.critAndCounterMult;
      if (t.fpOnCritOrDeflect) fpOnCritOrDeflect += t.fpOnCritOrDeflect;
    }

    // Elden Ring-style diminishing softcaps
    const vigHp =
      s.vigor <= 40
        ? 100 + (s.vigor - 10) * 11.5
        : 445 + (s.vigor - 40) * 4.5;
    const mndFp =
      s.mind <= 35
        ? 60 + (s.mind - 10) * 5.2
        : 190 + (s.mind - 35) * 2.5;
    const endStam =
      s.endurance <= 35
        ? 100 + (s.endurance - 10) * 3.2
        : 180 + (s.endurance - 35) * 1.4;
    const baseMaxLoad = 32.0 + (s.endurance - 10) * 1.65;

    const maxHp = Math.round(Math.max(80, vigHp) * hpMult);
    const maxFp = Math.round(Math.max(40, mndFp));
    const maxStamina = Math.round(Math.max(80, endStam));
    const maxEquipLoad = Number((Math.max(24, baseMaxLoad) * equipLoadMult).toFixed(1));
    const currentEquipLoad = Number((weapon.weight + shield.weight + armor.weight + talismanWeight).toFixed(1));
    const equipLoadRatio = maxEquipLoad > 0 ? currentEquipLoad / maxEquipLoad : 1;

    let loadTier: EquipLoadTier = 'medium';
    if (equipLoadRatio > 1.0) loadTier = 'overloaded';
    else if (equipLoadRatio >= 0.7) loadTier = 'heavy';
    else if (equipLoadRatio < 0.3) loadTier = 'light';

    if (loadTier === 'heavy') staminaRegenMult *= 0.85;
    if (loadTier === 'overloaded') staminaRegenMult *= 0.65;

    const twoHanding = shield.id === 'none';
    const effectiveStr = twoHanding ? Math.floor(s.strength * 1.5) : s.strength;
    const weaponRes = this.computeWeaponAR(weapon, this.getWeaponUpgradeLevel(weapon.id), s, twoHanding);
    const shieldReqMet = this.checkShieldReqs(shield, s);

    const guardNegation = twoHanding
      ? weapon.guardNegation
      : shieldReqMet
        ? shield.physicalNegation
        : shield.physicalNegation * 0.65;
    const guardBoost = twoHanding
      ? weapon.guardBoost
      : shieldReqMet
        ? shield.guardBoost
        : Math.round(shield.guardBoost * 0.6);

    const perfectGuardWindow =
      0.21 + (!twoHanding && shieldReqMet ? shield.perfectWindowBonus : 0);
    const perfectGuardStanceDmg = twoHanding
      ? 44
      : shieldReqMet
        ? shield.perfectStanceDamage
        : 24;

    return {
      maxHp,
      maxFp,
      maxStamina,
      maxEquipLoad,
      currentEquipLoad,
      equipLoadRatio,
      loadTier,
      damageNegation: armor.damageNegation,
      poise: armor.poise,
      staminaRegenMult,
      critAndCounterMult,
      fpOnCritOrDeflect,
      weaponAR: weaponRes.ar,
      weaponStance: weaponRes.stance,
      weaponReqMet: weaponRes.reqMet,
      weaponMissingReqs: weaponRes.missing,
      shieldReqMet,
      twoHanding,
      effectiveStr,
      guardNegation,
      guardBoost,
      perfectGuardWindow,
      perfectGuardStanceDmg,
    };
  }

  public applyLevelUp(additions: Record<StatKey, number>): boolean {
    const totalLevels = Object.values(additions).reduce((a, b) => a + b, 0);
    if (totalLevels <= 0) return false;
    let totalCost = 0;
    for (let i = 0; i < totalLevels; i++) {
      totalCost += this.getLevelCost(this.level + i);
    }
    if (this.souls < totalCost) return false;
    this.souls -= totalCost;
    this.level += totalLevels;
    for (const key of Object.keys(additions) as StatKey[]) {
      this.stats[key] += additions[key];
    }
    this.save();
    return true;
  }

  public getItemCount(itemId: string): number {
    return this.items[itemId] ?? 0;
  }

  public addItem(itemId: string, qty = 1): void {
    this.items[itemId] = (this.items[itemId] ?? 0) + qty;
    this.save();
  }

  public consumeQuickItem(): string | null {
    const id = this.quickConsumableId;
    const count = this.getItemCount(id);
    if (count <= 0) return null;
    this.items[id] = count - 1;
    this.save();
    return id;
  }

  public cycleQuickConsumable(): string {
    const usable = ['fire_grease', 'turtle_neck', 'starlight_shard'];
    const idx = usable.indexOf(this.quickConsumableId);
    for (let step = 1; step <= usable.length; step++) {
      const next = usable[(idx + step) % usable.length];
      if (this.getItemCount(next) > 0 || step === usable.length) {
        this.quickConsumableId = next;
        this.save();
        return next;
      }
    }
    return this.quickConsumableId;
  }

  public upgradeWeapon(weaponId: string): { ok: boolean; msg: string } {
    if (!this.ownedWeapons.has(weaponId)) return { ok: false, msg: '尚未擁有此武器' };
    const cur = this.getWeaponUpgradeLevel(weaponId);
    if (cur >= MAX_WEAPON_UPGRADE) return { ok: false, msg: '武器已強化至最高等級' };
    const recipe = UPGRADE_RECIPES.find((r) => r.targetLevel === cur + 1);
    if (!recipe) return { ok: false, msg: '找不到強化配方' };
    if (this.souls < recipe.soulsCost) return { ok: false, msg: '餘燼之魂不足' };
    if (this.getItemCount(recipe.materialId) < recipe.materialQty) {
      const mat = getItemById(recipe.materialId);
      return { ok: false, msg: `缺少 ${mat?.name ?? '鍛造石'}` };
    }
    this.souls -= recipe.soulsCost;
    this.items[recipe.materialId] -= recipe.materialQty;
    this.weaponUpgrades[weaponId] = cur + 1;
    this.save();
    return { ok: true, msg: `${getWeaponById(weaponId).name} 強化至 +${cur + 1}！` };
  }

  public buyShopEntry(
    kind: 'weapon' | 'shield' | 'armor' | 'talisman' | 'item',
    id: string,
  ): { ok: boolean; msg: string } {
    if (kind === 'weapon') {
      const w = WEAPON_CATALOG.find((x) => x.id === id);
      if (!w) return { ok: false, msg: '無效武器' };
      if (this.ownedWeapons.has(id)) return { ok: false, msg: '已擁有此武器' };
      if (w.requiresBoss && !this.defeatedBosses.has(w.requiresBoss)) return { ok: false, msg: '尚未解鎖此追憶武器' };
      if (this.souls < w.price) return { ok: false, msg: '餘燼之魂不足' };
      this.souls -= w.price;
      this.ownedWeapons.add(id);
      this.weaponUpgrades[id] = 0;
      this.save();
      return { ok: true, msg: `已購入 ${w.name}` };
    }
    if (kind === 'shield') {
      const s = SHIELD_CATALOG.find((x) => x.id === id);
      if (!s) return { ok: false, msg: '無效盾牌' };
      if (this.ownedShields.has(id)) return { ok: false, msg: '已擁有此盾牌' };
      if (this.souls < s.price) return { ok: false, msg: '餘燼之魂不足' };
      this.souls -= s.price;
      this.ownedShields.add(id);
      this.save();
      return { ok: true, msg: `已購入 ${s.name}` };
    }
    if (kind === 'armor') {
      const a = ARMOR_CATALOG.find((x) => x.id === id);
      if (!a) return { ok: false, msg: '無效防具' };
      if (this.ownedArmors.has(id)) return { ok: false, msg: '已擁有此防具' };
      if (a.requiresBoss && !this.defeatedBosses.has(a.requiresBoss)) return { ok: false, msg: '尚未解鎖此防具' };
      if (this.souls < a.price) return { ok: false, msg: '餘燼之魂不足' };
      this.souls -= a.price;
      this.ownedArmors.add(id);
      this.save();
      return { ok: true, msg: `已購入 ${a.name}` };
    }
    if (kind === 'talisman') {
      const t = TALISMAN_CATALOG.find((x) => x.id === id);
      if (!t) return { ok: false, msg: '無效護符' };
      if (this.ownedTalismans.has(id)) return { ok: false, msg: '已擁有此護符' };
      if (this.souls < t.price) return { ok: false, msg: '餘燼之魂不足' };
      this.souls -= t.price;
      this.ownedTalismans.add(id);
      this.save();
      return { ok: true, msg: `已購入 ${t.name}` };
    }
    const item = getItemById(id);
    if (!item) return { ok: false, msg: '無效道具' };
    const bought = this.shopPurchasedCounts[id] ?? 0;
    if (item.maxStock !== undefined && bought >= item.maxStock) {
      return { ok: false, msg: '已售罄' };
    }
    if (this.souls < item.price) return { ok: false, msg: '餘燼之魂不足' };
    this.souls -= item.price;
    this.shopPurchasedCounts[id] = bought + 1;
    if (id === 'golden_seed') {
      this.maxFlasks += 1;
      this.save();
      return { ok: true, msg: `使用黃金種子：原素瓶上限提升至 ${this.maxFlasks} 瓶！` };
    }
    this.items[id] = (this.items[id] ?? 0) + 1;
    this.save();
    return { ok: true, msg: `已購入 ${item.name}` };
  }

  public equipTalisman(slot: 0 | 1, talismanId: string | null): void {
    const other: 0 | 1 = slot === 0 ? 1 : 0;
    if (talismanId && this.equippedTalismans[other] === talismanId) {
      this.equippedTalismans[other] = null;
    }
    this.equippedTalismans[slot] = talismanId;
    this.save();
  }

  public dropBloodstain(x: number, z: number): BloodstainData | null {
    if (this.souls <= 0) {
      this.bloodstain = null;
      this.save();
      return null;
    }
    this.bloodstain = { amount: this.souls, x, z };
    this.souls = 0;
    this.save();
    return this.bloodstain;
  }

  public retrieveBloodstain(): number {
    if (!this.bloodstain) return 0;
    const amt = this.bloodstain.amount;
    this.souls += amt;
    this.bloodstain = null;
    this.save();
    return amt;
  }

  public save(): void {
    try {
      const payload: SerializedSave = {
        version: 1,
        level: this.level,
        souls: this.souls,
        stats: { ...this.stats },
        maxFlasks: this.maxFlasks,
        ownedWeapons: Array.from(this.ownedWeapons),
        ownedShields: Array.from(this.ownedShields),
        ownedArmors: Array.from(this.ownedArmors),
        ownedTalismans: Array.from(this.ownedTalismans),
        weaponUpgrades: { ...this.weaponUpgrades },
        items: { ...this.items },
        shopPurchasedCounts: { ...this.shopPurchasedCounts },
        equippedWeaponId: this.equippedWeaponId,
        equippedShieldId: this.equippedShieldId,
        equippedArmorId: this.equippedArmorId,
        equippedTalismans: [...this.equippedTalismans] as [string | null, string | null],
        quickConsumableId: this.quickConsumableId,
        litBonfires: Array.from(this.litBonfires),
        lastBonfireId: this.lastBonfireId,
        defeatedBosses: Array.from(this.defeatedBosses),
        bloodstain: this.bloodstain ? { ...this.bloodstain } : null,
      };
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    } catch {
      /* ignore storage errors */
    }
  }

  public load(): void {
    try {
      const raw = window.localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Partial<SerializedSave>;
      if (d.version !== 1) return;
      if (typeof d.level === 'number') this.level = Math.max(1, d.level);
      if (typeof d.souls === 'number') this.souls = Math.max(0, d.souls);
      if (d.stats) this.stats = { ...DEFAULT_STATS, ...d.stats };
      if (typeof d.maxFlasks === 'number') this.maxFlasks = Math.max(5, d.maxFlasks);
      if (Array.isArray(d.ownedWeapons)) this.ownedWeapons = new Set(['applewood_greatsword', ...d.ownedWeapons]);
      if (Array.isArray(d.ownedShields)) this.ownedShields = new Set(['none', ...d.ownedShields]);
      if (Array.isArray(d.ownedArmors)) this.ownedArmors = new Set(['naked_fur', 'ashen_knight', ...d.ownedArmors]);
      if (Array.isArray(d.ownedTalismans)) this.ownedTalismans = new Set(d.ownedTalismans);
      if (d.weaponUpgrades) this.weaponUpgrades = { applewood_greatsword: 0, ...d.weaponUpgrades };
      if (d.items) this.items = { ...d.items };
      if (d.shopPurchasedCounts) this.shopPurchasedCounts = { ...d.shopPurchasedCounts };
      if (d.equippedWeaponId && this.ownedWeapons.has(d.equippedWeaponId)) this.equippedWeaponId = d.equippedWeaponId;
      if (d.equippedShieldId && this.ownedShields.has(d.equippedShieldId)) this.equippedShieldId = d.equippedShieldId;
      if (d.equippedArmorId && this.ownedArmors.has(d.equippedArmorId)) this.equippedArmorId = d.equippedArmorId;
      if (Array.isArray(d.equippedTalismans) && d.equippedTalismans.length === 2) {
        this.equippedTalismans = [d.equippedTalismans[0], d.equippedTalismans[1]];
      }
      if (d.quickConsumableId) this.quickConsumableId = d.quickConsumableId;
      if (Array.isArray(d.litBonfires)) this.litBonfires = new Set(d.litBonfires);
      if (d.lastBonfireId) this.lastBonfireId = d.lastBonfireId;
      if (Array.isArray(d.defeatedBosses)) this.defeatedBosses = new Set(d.defeatedBosses);
      if (d.bloodstain && typeof d.bloodstain.amount === 'number' && d.bloodstain.amount > 0) {
        this.bloodstain = d.bloodstain;
      }
    } catch {
      /* ignore corrupt storage */
    }
  }

  public resetSave(): void {
    try {
      window.localStorage.removeItem(SAVE_KEY);
    } catch {
      /* ignore */
    }
    this.level = 1;
    this.souls = 0;
    this.stats = { ...DEFAULT_STATS };
    this.maxFlasks = 5;
    this.ownedWeapons = new Set(['applewood_greatsword']);
    this.ownedShields = new Set(['none']);
    this.ownedArmors = new Set(['naked_fur', 'ashen_knight']);
    this.ownedTalismans = new Set();
    this.weaponUpgrades = { applewood_greatsword: 0 };
    this.items = {
      smithing_stone_1: 1,
      fire_grease: 2,
      turtle_neck: 2,
      starlight_shard: 1,
    };
    this.shopPurchasedCounts = {};
    this.equippedWeaponId = 'applewood_greatsword';
    this.equippedShieldId = 'none';
    this.equippedArmorId = 'ashen_knight';
    this.equippedTalismans = [null, null];
    this.quickConsumableId = 'fire_grease';
    this.litBonfires = new Set();
    this.lastBonfireId = 'start';
    this.defeatedBosses = new Set();
    this.bloodstain = null;
  }
}
