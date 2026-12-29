export type StatKey = 'vigor' | 'mind' | 'endurance' | 'strength' | 'dexterity' | 'intelligence';

export interface PlayerStats {
  vigor: number;
  mind: number;
  endurance: number;
  strength: number;
  dexterity: number;
  intelligence: number;
}

export type ScalingGrade = 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | '-';
export type WeaponKind = 'greatsword' | 'katana' | 'staff' | 'halberd';
export type EquipLoadTier = 'light' | 'medium' | 'heavy' | 'overloaded';

export interface StatReq {
  str: number;
  dex: number;
  int: number;
}

export interface WeaponDef {
  id: string;
  name: string;
  subtitle: string;
  kind: WeaponKind;
  description: string;
  weight: number;
  req: StatReq;
  scaling: { str: ScalingGrade; dex: ScalingGrade; int: ScalingGrade };
  baseDamage: number;
  baseStance: number;
  speedMult: number;
  rangeMult: number;
  staminaMult: number;
  guardNegation: number; // 0..1 physical mitigation when guarding with weapon
  guardBoost: number; // 0..100 stamina cost reduction while blocking
  weaponArtName: string;
  weaponArtDesc: string;
  weaponArtFp: number;
  accentColor: number;
  price: number;
  requiresBoss?: string; // boss id needed to unlock in shop
}

export interface ShieldDef {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  weight: number;
  req: StatReq;
  physicalNegation: number; // 0..1
  guardBoost: number; // 0..100
  perfectWindowBonus: number; // extra seconds for Perfect Guard / Parry
  perfectStanceDamage: number; // stance damage dealt back to attacker on Perfect Guard
  isBuckler: boolean;
  price: number;
}

export interface ArmorDef {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  weight: number;
  damageNegation: number; // 0..1
  poise: number;
  showKnightOutfit: boolean;
  tintHex: number | null;
  price: number;
  requiresBoss?: string;
}

export interface TalismanDef {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  weight: number;
  hpMult?: number;
  staminaRegenMult?: number;
  equipLoadMult?: number;
  critAndCounterMult?: number;
  fpOnCritOrDeflect?: number;
  price: number;
}

export type ItemCategory = 'material' | 'consumable' | 'key';

export interface ItemDef {
  id: string;
  name: string;
  subtitle: string;
  category: ItemCategory;
  description: string;
  price: number;
  maxStock?: number; // undefined = unlimited
}

export interface UpgradeRecipe {
  targetLevel: number;
  materialId: string;
  materialQty: number;
  soulsCost: number;
}

export const STAT_META: { key: StatKey; label: string; short: string; desc: string }[] = [
  { key: 'vigor', label: '生命力', short: 'VIG', desc: '提升最大生命值（HP），軟上限 40' },
  { key: 'mind', label: '集中力', short: 'MND', desc: '提升最大專注值（FP），可多施放戰技與法術' },
  { key: 'endurance', label: '耐力', short: 'END', desc: '提升最大耐力值與最大裝備負重上限' },
  { key: 'strength', label: '力氣', short: 'STR', desc: '滿足重武器與盾牌需求，提升力氣補正傷害（雙持享 1.5 倍力氣）' },
  { key: 'dexterity', label: '靈巧', short: 'DEX', desc: '滿足打刀與戰戟需求，提升靈巧補正與出招流暢度' },
  { key: 'intelligence', label: '智力', short: 'INT', desc: '滿足法杖與月隱打刀需求，提升魔法與餘燼法術威力' },
];

export const SCALING_COEFF: Record<ScalingGrade, number> = {
  S: 1.08,
  A: 0.85,
  B: 0.64,
  C: 0.45,
  D: 0.28,
  E: 0.14,
  '-': 0,
};

export const WEAPON_CATALOG: WeaponDef[] = [
  {
    id: 'applewood_greatsword',
    name: '黑鐵蘋果木巨劍',
    subtitle: '特大劍 · 餘燼戰技',
    kind: 'greatsword',
    description: '以龍貓最愛嘅焦黑蘋果木與古鐵鍛造。揮舞沉重，削韌極高，戰技可釋放熾熱餘燼裂地波。',
    weight: 11.5,
    req: { str: 12, dex: 8, int: 0 },
    scaling: { str: 'B', dex: 'D', int: '-' },
    baseDamage: 32,
    baseStance: 28,
    speedMult: 1.0,
    rangeMult: 1.0,
    staminaMult: 1.0,
    guardNegation: 0.68,
    guardBoost: 42,
    weaponArtName: '餘燼裂地斬',
    weaponArtDesc: '高躍猛劈地面，引發大範圍金色餘燼衝擊波與高削韌。',
    weaponArtFp: 20,
    accentColor: 0xff8c36,
    price: 0,
  },
  {
    id: 'ashen_uchigatana',
    name: '月隱灰燼打刀',
    subtitle: '刀 · 蒼月居合',
    kind: 'katana',
    description: '以輝石黑鐵鍛造嘅名刀，攻速迅捷。戰技「隙月居合」可揮出高削韌蒼月劍氣波！',
    weight: 6.5,
    req: { str: 10, dex: 14, int: 12 },
    scaling: { str: 'E', dex: 'B', int: 'C' },
    baseDamage: 27,
    baseStance: 20,
    speedMult: 1.24,
    rangeMult: 0.94,
    staminaMult: 0.78,
    guardNegation: 0.52,
    guardBoost: 34,
    weaponArtName: '隙月居合斬',
    weaponArtDesc: '拔刀揮出高速蒼月劍氣光波，遠近皆具極高失衡削韌。',
    weaponArtFp: 18,
    accentColor: 0x62d2ff,
    price: 900,
  },
  {
    id: 'cinder_staff',
    name: '星塵果乾法杖',
    subtitle: '輝石法杖 · 遠程魔法',
    kind: 'staff',
    description: '鑲嵌星塵果乾晶石嘅古木法杖。輕重擊改為發射自動追蹤餘燼星彈，戰技施放三星齊射並附帶微光護體。',
    weight: 3.5,
    req: { str: 6, dex: 8, int: 14 },
    scaling: { str: '-', dex: '-', int: 'A' },
    baseDamage: 26,
    baseStance: 16,
    speedMult: 1.12,
    rangeMult: 1.0,
    staminaMult: 0.72,
    guardNegation: 0.40,
    guardBoost: 24,
    weaponArtName: '星塵流星護體',
    weaponArtDesc: '發射 3 枚追蹤星塵果乾彈，並獲得 12 秒微光減傷護盾（減傷 25%）。',
    weaponArtFp: 22,
    accentColor: 0x9b7aff,
    price: 800,
  },
  {
    id: 'gundyr_halberd',
    name: '腐鎧古達戰戟',
    subtitle: '戟 · 審判者追憶武器',
    kind: 'halberd',
    description: '灰燼審判者古達所持巨型戰戟。攻擊距離極遠且削韌驚人，戰技可發動無畏突進旋風橫掃。',
    weight: 14.5,
    req: { str: 18, dex: 14, int: 0 },
    scaling: { str: 'A', dex: 'C', int: '-' },
    baseDamage: 42,
    baseStance: 36,
    speedMult: 0.92,
    rangeMult: 1.28,
    staminaMult: 1.16,
    guardNegation: 0.72,
    guardBoost: 48,
    weaponArtName: '審判者突進斬',
    weaponArtDesc: '持戟疾衝並以熾烈餘燼重擊終結，造成毀滅性削韌。',
    weaponArtFp: 24,
    accentColor: 0xff5a22,
    price: 1800,
    requiresBoss: 'boss_gundyr',
  },
];

export const SHIELD_CATALOG: ShieldDef[] = [
  {
    id: 'none',
    name: '雙手持握（無盾）',
    subtitle: '主手雙持姿態',
    description: '卸下左手盾牌改為雙手握持主武器，獲得 1.5 倍有效力氣（STR）加成，減輕裝備負重。',
    weight: 0,
    req: { str: 0, dex: 0, int: 0 },
    physicalNegation: 0,
    guardBoost: 0,
    perfectWindowBonus: 0,
    perfectStanceDamage: 42,
    isBuckler: false,
    price: 0,
  },
  {
    id: 'volcanic_buckler',
    name: '火山浴沙圓盾',
    subtitle: '小圓盾 · 精準格擋特化',
    description: '表面覆滿緻密火山浴沙嘅小圓盾。大幅延長精準格擋（彈反）判定窗口，成功彈反時爆出火山浴沙震開敵人，造成巨額失衡！',
    weight: 3.0,
    req: { str: 8, dex: 10, int: 0 },
    physicalNegation: 0.84,
    guardBoost: 52,
    perfectWindowBonus: 0.08,
    perfectStanceDamage: 72,
    isBuckler: true,
    price: 650,
  },
  {
    id: 'lothric_heater_shield',
    name: '灰燼騎士鳶盾',
    subtitle: '中盾 · 100% 物理防禦',
    description: '洛斯里克風格古銅鐵盾，提供 100% 物理減傷與極高格擋強度，最適合穩健舉盾並銜接「防禦反擊」。',
    weight: 6.5,
    req: { str: 14, dex: 8, int: 0 },
    physicalNegation: 1.0,
    guardBoost: 70,
    perfectWindowBonus: 0.02,
    perfectStanceDamage: 54,
    isBuckler: false,
    price: 1100,
  },
];

export const ARMOR_CATALOG: ArmorDef[] = [
  {
    id: 'naked_fur',
    name: '原裝裸毛 FatChong',
    subtitle: '無甲 · 零負重',
    description: '純天然蓬鬆炭灰銀毛，毫無負重壓力，輕鬆達成「輕負重」超長無敵幀浴沙翻滾。',
    weight: 0.0,
    damageNegation: 0.0,
    poise: 0,
    showKnightOutfit: false,
    tintHex: null,
    price: 0,
  },
  {
    id: 'ashen_knight',
    name: '灰燼騎士披風甲',
    subtitle: '中甲 · 均衡防護',
    description: '暗紅殘破披風配古鐵肩甲，兼顧外觀、減傷與中量負重。',
    weight: 8.5,
    damageNegation: 0.18,
    poise: 24,
    showKnightOutfit: true,
    tintHex: null,
    price: 0,
  },
  {
    id: 'hollow_rag',
    name: '流浪古森布衣',
    subtitle: '輕甲 · 靈巧探索',
    description: '輕便嘅風化亞麻與皮帶，提供基礎減傷且幾乎不拖慢翻滾負重。',
    weight: 4.0,
    damageNegation: 0.10,
    poise: 10,
    showKnightOutfit: true,
    tintHex: 0x6b6458,
    price: 450,
  },
  {
    id: 'gundyr_plate',
    name: '腐鎧審判者重甲',
    subtitle: '重甲 · 極致減傷與強韌',
    description: '仿照古達重鎧鍛造嘅厚重鐵甲，減傷高達 34% 且具 52 強韌度，但極為沉重，需高耐力（END）支撐！',
    weight: 16.5,
    damageNegation: 0.34,
    poise: 52,
    showKnightOutfit: true,
    tintHex: 0x3b3f44,
    price: 1600,
    requiresBoss: 'boss_gundyr',
  },
];

export const TALISMAN_CATALOG: TalismanDef[] = [
  {
    id: 'crimson_amber',
    name: '紅琥珀鏈墜',
    subtitle: '生命護符',
    description: '鑲嵌深紅琥珀嘅古舊鏈墜，提升最大生命值（HP）18%。',
    weight: 0.5,
    hpMult: 1.18,
    price: 700,
  },
  {
    id: 'green_turtle',
    name: '綠龜護符',
    subtitle: '耐力護符',
    description: '刻有青龜紋章嘅護符，提升耐力回復速度 32%。',
    weight: 0.8,
    staminaRegenMult: 1.32,
    price: 750,
  },
  {
    id: 'great_jar',
    name: '大壺武具庫',
    subtitle: '負重護符',
    description: '大幅提升最大裝備負重上限 25%，方便重甲與特大武器搭配。',
    weight: 1.2,
    equipLoadMult: 1.25,
    price: 900,
  },
  {
    id: 'dagger_talisman',
    name: '短劍護符',
    subtitle: '處決特化護符',
    description: '強化致命一擊（失衡處決）與防禦反擊傷害 +35%。',
    weight: 0.6,
    critAndCounterMult: 1.35,
    price: 850,
  },
  {
    id: 'assassin_cerulean',
    name: '藍色凶刃',
    subtitle: '專注回復護符',
    description: '成功觸發「致命一擊」或「精準格擋」時，立即回復 18 點 FP。',
    weight: 0.6,
    fpOnCritOrDeflect: 18,
    price: 800,
  },
];

export const ITEM_CATALOG: ItemDef[] = [
  {
    id: 'smithing_stone_1',
    name: '鍛造石【1】',
    subtitle: '強化素材',
    category: 'material',
    description: '用於喺篝火將武器強化至 +1 與 +2。',
    price: 200,
  },
  {
    id: 'smithing_stone_2',
    name: '鍛造石【2】',
    subtitle: '強化素材',
    category: 'material',
    description: '用於喺篝火將武器強化至 +3 與 +4。',
    price: 480,
  },
  {
    id: 'smithing_stone_3',
    name: '鍛造石【3】',
    subtitle: '高階素材',
    category: 'material',
    description: '蘊含古龍餘燼嘅鍛造石，用於將武器強化至 +5 與 +6。',
    price: 950,
  },
  {
    id: 'fire_grease',
    name: '餘燼松脂',
    subtitle: '戰鬥消耗品（按 X 使用）',
    category: 'consumable',
    description: '塗抹於武器刃身，30 秒內所有攻擊附加 +22% 火焰餘燼傷害。',
    price: 250,
  },
  {
    id: 'turtle_neck',
    name: '提摩西綠花草',
    subtitle: '戰鬥消耗品（按 X 使用）',
    category: 'consumable',
    description: '嚼食芬芳提摩西草嫩葉，30 秒內耐力回復速度提升 40%。',
    price: 200,
  },
  {
    id: 'starlight_shard',
    name: '星光碎片',
    subtitle: '戰鬥消耗品（按 X 使用）',
    category: 'consumable',
    description: '捏碎散發星輝嘅結晶碎片，立即回復 45 點 FP（專注值）。',
    price: 300,
  },
  {
    id: 'golden_seed',
    name: '黃金種子',
    subtitle: '珍貴道具（限購 3 顆）',
    category: 'key',
    description: '交予篝火後永久增加「黃金提摩西原素瓶」最大攜帶次數 +1！',
    price: 650,
    maxStock: 3,
  },
];

export const MAX_WEAPON_UPGRADE = 6;

export const UPGRADE_RECIPES: UpgradeRecipe[] = [
  { targetLevel: 1, materialId: 'smithing_stone_1', materialQty: 1, soulsCost: 200 },
  { targetLevel: 2, materialId: 'smithing_stone_1', materialQty: 2, soulsCost: 350 },
  { targetLevel: 3, materialId: 'smithing_stone_2', materialQty: 1, soulsCost: 550 },
  { targetLevel: 4, materialId: 'smithing_stone_2', materialQty: 2, soulsCost: 800 },
  { targetLevel: 5, materialId: 'smithing_stone_3', materialQty: 1, soulsCost: 1200 },
  { targetLevel: 6, materialId: 'smithing_stone_3', materialQty: 2, soulsCost: 1650 },
];

export function getWeaponById(id: string): WeaponDef {
  return WEAPON_CATALOG.find((w) => w.id === id) ?? WEAPON_CATALOG[0];
}

export function getShieldById(id: string): ShieldDef {
  return SHIELD_CATALOG.find((s) => s.id === id) ?? SHIELD_CATALOG[0];
}

export function getArmorById(id: string): ArmorDef {
  return ARMOR_CATALOG.find((a) => a.id === id) ?? ARMOR_CATALOG[1];
}

export function getTalismanById(id: string): TalismanDef | null {
  return TALISMAN_CATALOG.find((t) => t.id === id) ?? null;
}

export function getItemById(id: string): ItemDef | null {
  return ITEM_CATALOG.find((i) => i.id === id) ?? null;
}
