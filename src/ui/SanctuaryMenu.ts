import {
  ARMOR_CATALOG,
  getArmorById,
  getItemById,
  getShieldById,
  getTalismanById,
  getWeaponById,
  ITEM_CATALOG,
  MAX_WEAPON_UPGRADE,
  PlayerStats,
  SHIELD_CATALOG,
  STAT_META,
  StatKey,
  TALISMAN_CATALOG,
  UPGRADE_RECIPES,
  WEAPON_CATALOG,
} from '../rpg/GameData';
import { PlayerProgression } from '../rpg/PlayerProgression';

export type SanctuaryTab = 'levelup' | 'equipment' | 'smithing' | 'shop' | 'bonfire';
export type SanctuaryMode = 'bonfire' | 'equipment';

export interface SanctuaryMenuHooks {
  onStateChanged: () => void;
  onRestAtBonfire: () => void;
  onFastTravel: (bonfireId: 'bonfire1' | 'bonfire2') => void;
  onPlayConfirm: () => void;
  onPlayAnvil: () => void;
  onClose: () => void;
}

const LOAD_TIER_LABEL: Record<string, { text: string; cls: string }> = {
  light: { text: '輕負重（高速長無敵幀翻滾）', cls: 'tier-light' },
  medium: { text: '中負重（標準浴沙翻滾）', cls: 'tier-medium' },
  heavy: { text: '重負重（翻滾笨重 · 減耐力回復）', cls: 'tier-heavy' },
  overloaded: { text: '超重（無法翻滾與衝刺！）', cls: 'tier-overloaded' },
};

export class SanctuaryMenu {
  private readonly dialog = document.getElementById('sanctuary-dialog') as HTMLDialogElement;
  private readonly kickerEl = document.getElementById('sanctuary-kicker')!;
  private readonly titleEl = document.getElementById('sanctuary-title')!;
  private readonly levelEl = document.getElementById('menu-level')!;
  private readonly soulsEl = document.getElementById('menu-souls')!;
  private readonly noticeEl = document.getElementById('sanctuary-notice')!;
  private readonly closeBtn = document.getElementById('sanctuary-close-btn') as HTMLButtonElement;
  private readonly tablist = document.getElementById('sanctuary-tablist')!;
  private readonly tabButtons: HTMLButtonElement[];
  private readonly panels: Record<SanctuaryTab, HTMLElement>;
  private readonly panelInners: Record<SanctuaryTab, HTMLElement>;

  private mode: SanctuaryMode = 'bonfire';
  private activeTab: SanctuaryTab = 'levelup';
  private pendingAdd: Record<StatKey, number> = {
    vigor: 0,
    mind: 0,
    endurance: 0,
    strength: 0,
    dexterity: 0,
    intelligence: 0,
  };
  private noticeTimer: number | null = null;

  constructor(
    private readonly progression: PlayerProgression,
    private readonly hooks: SanctuaryMenuHooks,
  ) {
    this.tabButtons = Array.from(this.tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    this.panels = {
      levelup: document.getElementById('panel-levelup')!,
      equipment: document.getElementById('panel-equipment')!,
      smithing: document.getElementById('panel-smithing')!,
      shop: document.getElementById('panel-shop')!,
      bonfire: document.getElementById('panel-bonfire')!,
    };
    this.panelInners = {
      levelup: document.getElementById('panel-levelup-inner')!,
      equipment: document.getElementById('panel-equipment-inner')!,
      smithing: document.getElementById('panel-smithing-inner')!,
      shop: document.getElementById('panel-shop-inner')!,
      bonfire: document.getElementById('panel-bonfire-inner')!,
    };

    this.closeBtn.addEventListener('click', () => this.close());
    this.dialog.addEventListener('close', () => {
      this.dialog.returnValue = '';
      this.resetPendingStats();
      this.hooks.onClose();
    });

    // Accessible tab switching + ArrowLeft/ArrowRight keyboard navigation
    this.tabButtons.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as SanctuaryTab;
        if (tab) this.selectTab(tab);
      });
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const dir = e.key === 'ArrowRight' ? 1 : -1;
          const next = this.tabButtons[(idx + dir + this.tabButtons.length) % this.tabButtons.length];
          next.focus();
          const tab = next.dataset.tab as SanctuaryTab;
          if (tab) this.selectTab(tab);
        }
      });
    });
  }

  public isOpen(): boolean {
    return this.dialog.open;
  }

  public open(mode: SanctuaryMode, initialTab?: SanctuaryTab): void {
    this.mode = mode;
    this.resetPendingStats();
    this.setNotice('');

    if (mode === 'bonfire') {
      this.kickerEl.textContent = 'SITE OF GRACE · 灰燼沙浴篝火';
      this.titleEl.textContent = '篝火賜福 · 成長與整備';
    } else {
      this.kickerEl.textContent = 'TARNISHED CHINCHILLA · 隨身整備';
      this.titleEl.textContent = '裝備與角色狀態';
    }

    const startTab: SanctuaryTab = initialTab ?? (mode === 'bonfire' ? 'levelup' : 'equipment');
    this.selectTab(startTab);

    if (!this.dialog.open) {
      this.dialog.showModal();
    }
    this.closeBtn.focus();
  }

  public close(): void {
    if (this.dialog.open) {
      this.dialog.close();
    }
  }

  private resetPendingStats(): void {
    this.pendingAdd = {
      vigor: 0,
      mind: 0,
      endurance: 0,
      strength: 0,
      dexterity: 0,
      intelligence: 0,
    };
  }

  private setNotice(text: string, isError = false): void {
    if (this.noticeTimer !== null) {
      window.clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    this.noticeEl.textContent = text;
    this.noticeEl.classList.toggle('is-error', isError);
    if (text) {
      this.noticeTimer = window.setTimeout(() => {
        this.noticeEl.textContent = '';
      }, 3200);
    }
  }

  public selectTab(tab: SanctuaryTab): void {
    this.activeTab = tab;
    for (const btn of this.tabButtons) {
      const selected = btn.dataset.tab === tab;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.tabIndex = selected ? 0 : -1;
    }
    (Object.keys(this.panels) as SanctuaryTab[]).forEach((k) => {
      this.panels[k].hidden = k !== tab;
    });
    this.render();
  }

  public render(): void {
    this.levelEl.textContent = String(this.progression.level);
    this.soulsEl.textContent = this.progression.souls.toLocaleString('en-US');

    if (this.activeTab === 'levelup') this.renderLevelUp();
    else if (this.activeTab === 'equipment') this.renderEquipment();
    else if (this.activeTab === 'smithing') this.renderSmithing();
    else if (this.activeTab === 'shop') this.renderShop();
    else this.renderBonfireStatus();
  }

  private renderLevelUp(): void {
    const el = this.panelInners.levelup;
    const atBonfire = this.mode === 'bonfire';
    const curDerived = this.progression.computeDerived();

    const previewStats: PlayerStats = { ...this.progression.stats };
    let addCount = 0;
    for (const k of Object.keys(this.pendingAdd) as StatKey[]) {
      previewStats[k] += this.pendingAdd[k];
      addCount += this.pendingAdd[k];
    }
    const nextDerived = this.progression.computeDerived(previewStats);

    let totalCost = 0;
    for (let i = 0; i < addCount; i++) {
      totalCost += this.progression.getLevelCost(this.progression.level + i);
    }
    const nextSingleCost = this.progression.getLevelCost(this.progression.level + addCount);
    const canAffordMore = atBonfire && this.progression.souls >= totalCost + nextSingleCost;
    const canConfirm = atBonfire && addCount > 0 && this.progression.souls >= totalCost;

    const rowsHtml = STAT_META.map((m) => {
      const baseVal = this.progression.stats[m.key];
      const delta = this.pendingAdd[m.key];
      const nextVal = baseVal + delta;
      return `
        <div class="stat-row">
          <div class="stat-info">
            <span class="stat-name">${m.label} <small>${m.short}</small></span>
            <span class="stat-desc">${m.desc}</span>
          </div>
          <div class="stat-controls">
            <button type="button" class="mini-btn" data-stat-dec="${m.key}" ${delta <= 0 ? 'disabled' : ''}>−</button>
            <span class="stat-val ${delta > 0 ? 'is-boosted' : ''}">${baseVal}${delta > 0 ? ` → ${nextVal}` : ''}</span>
            <button type="button" class="mini-btn" data-stat-inc="${m.key}" ${!canAffordMore ? 'disabled' : ''}>+</button>
          </div>
        </div>
      `;
    }).join('');

    const fmtDelta = (cur: number, next: number, suffix = '') =>
      next !== cur ? `${cur}${suffix} → <strong class="delta-up">${next}${suffix}</strong>` : `${cur}${suffix}`;

    el.innerHTML = `
      ${!atBonfire ? `<p class="mode-lock-banner">提示：升級屬性需於「灰燼沙浴篝火」休息時進行（目前為隨身檢視模式）。</p>` : ''}
      <div class="two-col-grid">
        <div class="card-block">
          <h2 class="block-title">能力值分配（參照艾爾登法環軟上限）</h2>
          <div class="stat-list">${rowsHtml}</div>
          <div class="level-summary">
            <div>等級：<strong>LV.${this.progression.level}${addCount > 0 ? ` → LV.${this.progression.level + addCount}` : ''}</strong></div>
            <div>消耗餘燼之魂：<strong class="${this.progression.souls < totalCost ? 'text-danger' : 'text-gold'}">${totalCost.toLocaleString('en-US')}</strong></div>
            <div>下級所需：<span>${nextSingleCost.toLocaleString('en-US')}</span></div>
          </div>
          <div class="action-row">
            <button type="button" id="btn-confirm-level" class="souls-btn" ${!canConfirm ? 'disabled' : ''}>確認升級</button>
            <button type="button" id="btn-reset-level" class="souls-btn souls-btn-ghost" ${addCount <= 0 ? 'disabled' : ''}>重設點數</button>
          </div>
        </div>

        <div class="card-block">
          <h2 class="block-title">戰鬥數值預覽</h2>
          <dl class="preview-dl">
            <div><dt>最大生命值 (HP)</dt><dd>${fmtDelta(curDerived.maxHp, nextDerived.maxHp)}</dd></div>
            <div><dt>最大專注值 (FP)</dt><dd>${fmtDelta(curDerived.maxFp, nextDerived.maxFp)}</dd></div>
            <div><dt>最大耐力 (Stamina)</dt><dd>${fmtDelta(curDerived.maxStamina, nextDerived.maxStamina)}</dd></div>
            <div><dt>裝備負重上限</dt><dd>${fmtDelta(curDerived.maxEquipLoad, nextDerived.maxEquipLoad)}</dd></div>
            <div><dt>主武器攻擊力 (AR)</dt><dd>${fmtDelta(curDerived.weaponAR, nextDerived.weaponAR)}</dd></div>
            <div><dt>有效力氣 (STR${nextDerived.twoHanding ? ' · 雙持×1.5' : ''})</dt><dd>${fmtDelta(curDerived.effectiveStr, nextDerived.effectiveStr)}</dd></div>
            <div><dt>防具減傷 / 強韌度</dt><dd>${Math.round(nextDerived.damageNegation * 100)}% / ${nextDerived.poise}</dd></div>
          </dl>
          ${
            !nextDerived.weaponReqMet
              ? `<p class="req-warning">⚠ 當前主武器能力不足（缺少 ${nextDerived.weaponMissingReqs.join('、')}），攻擊力下降 45% 且無法施展戰技。</p>`
              : `<p class="req-ok">✓ 已滿足當前主武器所有能力需求，發揮 100% 武器威力與戰技！</p>`
          }
        </div>
      </div>
    `;

    el.querySelectorAll<HTMLButtonElement>('[data-stat-inc]').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.statInc as StatKey;
        this.pendingAdd[key]++;
        this.renderLevelUp();
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-stat-dec]').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.statDec as StatKey;
        if (this.pendingAdd[key] > 0) this.pendingAdd[key]--;
        this.renderLevelUp();
      });
    });
    el.querySelector('#btn-reset-level')?.addEventListener('click', () => {
      this.resetPendingStats();
      this.renderLevelUp();
    });
    el.querySelector('#btn-confirm-level')?.addEventListener('click', () => {
      if (this.progression.applyLevelUp(this.pendingAdd)) {
        this.resetPendingStats();
        this.hooks.onPlayConfirm();
        this.hooks.onStateChanged();
        this.setNotice(`升級成功！FatChong 已提升至等級 ${this.progression.level}！`);
        this.render();
      }
    });
  }

  private renderEquipment(): void {
    const el = this.panelInners.equipment;
    const d = this.progression.computeDerived();
    const tierInfo = LOAD_TIER_LABEL[d.loadTier];
    const pct = Math.min(100, Math.round(d.equipLoadRatio * 100));

    const weaponCards = WEAPON_CATALOG.filter((w) => this.progression.ownedWeapons.has(w.id))
      .map((w) => {
        const equipped = this.progression.equippedWeaponId === w.id;
        const lv = this.progression.getWeaponUpgradeLevel(w.id);
        const calc = this.progression.computeWeaponAR(w, lv, this.progression.stats, d.twoHanding);
        return `
          <button type="button" class="gear-card ${equipped ? 'is-equipped' : ''} ${!calc.reqMet ? 'is-unmet' : ''}" data-equip-weapon="${w.id}">
            <div class="gear-head">
              <strong>${w.name}${lv > 0 ? ` +${lv}` : ''}</strong>
              <span class="gear-tag">${equipped ? '已裝備' : `重 ${w.weight}`}</span>
            </div>
            <p class="gear-sub">${w.subtitle} · 戰技：${w.weaponArtName} (${w.weaponArtFp} FP)</p>
            <div class="gear-stats">
              <span>攻擊 <b>${calc.ar}</b></span>
              <span>削韌 <b>${calc.stance}</b></span>
              <span>補正 力${w.scaling.str}/靈${w.scaling.dex}/智${w.scaling.int}</span>
            </div>
            <div class="gear-req ${calc.reqMet ? '' : 'text-danger'}">
              需求：力 ${w.req.str} / 靈 ${w.req.dex} / 智 ${w.req.int} ${calc.reqMet ? '' : '（能力不足！）'}
            </div>
          </button>
        `;
      })
      .join('');

    const shieldCards = SHIELD_CATALOG.filter((s) => this.progression.ownedShields.has(s.id))
      .map((s) => {
        const equipped = this.progression.equippedShieldId === s.id;
        const met = this.progression.checkShieldReqs(s, this.progression.stats);
        return `
          <button type="button" class="gear-card ${equipped ? 'is-equipped' : ''} ${!met ? 'is-unmet' : ''}" data-equip-shield="${s.id}">
            <div class="gear-head">
              <strong>${s.name}</strong>
              <span class="gear-tag">${equipped ? '已裝備' : `重 ${s.weight}`}</span>
            </div>
            <p class="gear-sub">${s.subtitle}</p>
            <div class="gear-stats">
              ${
                s.id === 'none'
                  ? `<span>雙持有效力氣 <b>×1.5</b></span><span>使用主武器格擋</span>`
                  : `<span>物防 <b>${Math.round(s.physicalNegation * 100)}%</b></span><span>格擋強度 <b>${s.guardBoost}</b></span><span>彈反削韌 <b>${s.perfectStanceDamage}</b></span>`
              }
            </div>
            ${s.id !== 'none' ? `<div class="gear-req ${met ? '' : 'text-danger'}">需求：力 ${s.req.str} / 靈 ${s.req.dex}${met ? '' : '（能力不足！）'}</div>` : ''}
          </button>
        `;
      })
      .join('');

    const armorCards = ARMOR_CATALOG.filter((a) => this.progression.ownedArmors.has(a.id))
      .map((a) => {
        const equipped = this.progression.equippedArmorId === a.id;
        return `
          <button type="button" class="gear-card ${equipped ? 'is-equipped' : ''}" data-equip-armor="${a.id}">
            <div class="gear-head">
              <strong>${a.name}</strong>
              <span class="gear-tag">${equipped ? '已裝備' : `重 ${a.weight}`}</span>
            </div>
            <div class="gear-stats">
              <span>減傷 <b>${Math.round(a.damageNegation * 100)}%</b></span>
              <span>強韌度 <b>${a.poise}</b></span>
            </div>
          </button>
        `;
      })
      .join('');

    const renderTalismanSlot = (slotIdx: 0 | 1) => {
      const currentId = this.progression.equippedTalismans[slotIdx];
      const owned = TALISMAN_CATALOG.filter((t) => this.progression.ownedTalismans.has(t.id));
      const options = [
        `<option value="">— 空置 —</option>`,
        ...owned.map(
          (t) =>
            `<option value="${t.id}" ${currentId === t.id ? 'selected' : ''}>${t.name}（重 ${t.weight}）— ${t.subtitle}</option>`,
        ),
      ].join('');
      const currentDef = currentId ? getTalismanById(currentId) : null;
      return `
        <div class="talisman-slot-row">
          <label for="talisman-select-${slotIdx}">護符欄位 ${slotIdx + 1}</label>
          <select id="talisman-select-${slotIdx}" class="souls-select" data-talisman-slot="${slotIdx}">
            ${options}
          </select>
          <p class="gear-sub">${currentDef ? currentDef.description : owned.length === 0 ? '可於「餘燼商店」購買護符裝備' : '選擇一枚護符以獲得被動增益'}</p>
        </div>
      `;
    };

    const usableItems = ['fire_grease', 'turtle_neck', 'starlight_shard']
      .map((id) => {
        const def = getItemById(id)!;
        const count = this.progression.getItemCount(id);
        const sel = this.progression.quickConsumableId === id;
        return `
          <button type="button" class="mini-chip ${sel ? 'is-selected' : ''}" data-quick-item="${id}">
            ${def.name} (${count})
          </button>
        `;
      })
      .join('');

    el.innerHTML = `
      <div class="equip-load-banner">
        <div class="load-top">
          <span>裝備負重：<strong>${d.currentEquipLoad} / ${d.maxEquipLoad}</strong>（${pct}%）</span>
          <span class="load-badge ${tierInfo.cls}">${tierInfo.text}</span>
        </div>
        <div class="load-track">
          <div class="load-fill ${tierInfo.cls}" style="width: ${pct}%"></div>
          <span class="load-mark" style="left: 30%" title="輕負重上限 30%"></span>
          <span class="load-mark" style="left: 70%" title="中負重上限 70%"></span>
        </div>
      </div>

      <div class="two-col-grid">
        <div class="card-block">
          <h2 class="block-title">右手主武器</h2>
          <div class="gear-grid">${weaponCards}</div>
          <h2 class="block-title" style="margin-top: 14px">左手盾牌／雙持</h2>
          <div class="gear-grid">${shieldCards}</div>
        </div>

        <div class="card-block">
          <h2 class="block-title">防具服裝</h2>
          <div class="gear-grid">${armorCards}</div>
          <h2 class="block-title" style="margin-top: 14px">護符配置（最多 2 枚）</h2>
          ${renderTalismanSlot(0)}
          ${renderTalismanSlot(1)}
          <h2 class="block-title" style="margin-top: 14px">快捷消耗品（按 X 使用 / Z 切換）</h2>
          <div class="chip-row">${usableItems}</div>
        </div>
      </div>
    `;

    el.querySelectorAll<HTMLButtonElement>('[data-equip-weapon]').forEach((b) => {
      b.addEventListener('click', () => {
        this.progression.equippedWeaponId = b.dataset.equipWeapon!;
        this.progression.save();
        this.hooks.onPlayConfirm();
        this.hooks.onStateChanged();
        this.renderEquipment();
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-equip-shield]').forEach((b) => {
      b.addEventListener('click', () => {
        this.progression.equippedShieldId = b.dataset.equipShield!;
        this.progression.save();
        this.hooks.onPlayConfirm();
        this.hooks.onStateChanged();
        this.renderEquipment();
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-equip-armor]').forEach((b) => {
      b.addEventListener('click', () => {
        this.progression.equippedArmorId = b.dataset.equipArmor!;
        this.progression.save();
        this.hooks.onPlayConfirm();
        this.hooks.onStateChanged();
        this.renderEquipment();
      });
    });
    el.querySelectorAll<HTMLSelectElement>('[data-talisman-slot]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const slot = Number(sel.dataset.talismanSlot) as 0 | 1;
        this.progression.equipTalisman(slot, sel.value || null);
        this.hooks.onPlayConfirm();
        this.hooks.onStateChanged();
        this.renderEquipment();
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-quick-item]').forEach((b) => {
      b.addEventListener('click', () => {
        this.progression.quickConsumableId = b.dataset.quickItem!;
        this.progression.save();
        this.hooks.onStateChanged();
        this.renderEquipment();
      });
    });
  }

  private renderSmithing(): void {
    const el = this.panelInners.smithing;
    const atBonfire = this.mode === 'bonfire';
    const d = this.progression.computeDerived();

    const s1 = this.progression.getItemCount('smithing_stone_1');
    const s2 = this.progression.getItemCount('smithing_stone_2');
    const s3 = this.progression.getItemCount('smithing_stone_3');

    const rows = WEAPON_CATALOG.filter((w) => this.progression.ownedWeapons.has(w.id))
      .map((w) => {
        const lv = this.progression.getWeaponUpgradeLevel(w.id);
        const cur = this.progression.computeWeaponAR(w, lv, this.progression.stats, d.twoHanding);
        const isMax = lv >= MAX_WEAPON_UPGRADE;
        const recipe = !isMax ? UPGRADE_RECIPES.find((r) => r.targetLevel === lv + 1) : null;
        const next = !isMax ? this.progression.computeWeaponAR(w, lv + 1, this.progression.stats, d.twoHanding) : cur;
        const matDef = recipe ? getItemById(recipe.materialId) : null;
        const matHave = recipe ? this.progression.getItemCount(recipe.materialId) : 0;
        const canForge =
          atBonfire &&
          !!recipe &&
          this.progression.souls >= recipe.soulsCost &&
          matHave >= recipe.materialQty;

        return `
          <div class="smith-row">
            <div class="smith-info">
              <div class="gear-head">
                <strong>${w.name}${lv > 0 ? ` +${lv}` : ''}</strong>
                <span class="gear-tag">${isMax ? '已達上限' : `→ +${lv + 1}`}</span>
              </div>
              <p class="gear-sub">
                攻擊力：${cur.ar}${!isMax ? ` → <strong class="delta-up">${next.ar}</strong>` : ''} &nbsp;·&nbsp;
                削韌：${cur.stance}${!isMax ? ` → <strong class="delta-up">${next.stance}</strong>` : ''}
              </p>
              ${
                recipe && matDef
                  ? `<p class="gear-req">素材：<span class="${matHave >= recipe.materialQty ? '' : 'text-danger'}">${matDef.name} ${matHave}/${recipe.materialQty}</span> &nbsp;·&nbsp; 費用：<span class="${this.progression.souls >= recipe.soulsCost ? 'text-gold' : 'text-danger'}">${recipe.soulsCost} 魂</span></p>`
                  : `<p class="req-ok">已完成最終古龍鍛造！</p>`
              }
            </div>
            <button type="button" class="souls-btn mini-action-btn" data-upgrade-weapon="${w.id}" ${!canForge ? 'disabled' : ''}>
              ${isMax ? '已滿級' : '鍛造強化'}
            </button>
          </div>
        `;
      })
      .join('');

    el.innerHTML = `
      ${!atBonfire ? `<p class="mode-lock-banner">提示：鍛造武器需於篝火鐵砧進行（目前為檢視模式）。</p>` : ''}
      <div class="material-strip">
        <span>鍛造石【1】：<strong>${s1}</strong></span>
        <span>鍛造石【2】：<strong>${s2}</strong></span>
        <span>鍛造石【3】：<strong>${s3}</strong></span>
      </div>
      <div class="smith-list">${rows}</div>
    `;

    el.querySelectorAll<HTMLButtonElement>('[data-upgrade-weapon]').forEach((b) => {
      b.addEventListener('click', () => {
        const res = this.progression.upgradeWeapon(b.dataset.upgradeWeapon!);
        this.setNotice(res.msg, !res.ok);
        if (res.ok) {
          this.hooks.onPlayAnvil();
          this.hooks.onStateChanged();
          this.render();
        }
      });
    });
  }

  private renderShop(): void {
    const el = this.panelInners.shop;
    const atBonfire = this.mode === 'bonfire';

    const renderEntry = (
      kind: 'weapon' | 'shield' | 'armor' | 'talisman' | 'item',
      id: string,
      name: string,
      sub: string,
      desc: string,
      price: number,
      ownedOrSoldOut: boolean,
      lockedMsg: string | null,
      stockText = '',
    ) => {
      const canBuy = atBonfire && !ownedOrSoldOut && !lockedMsg && this.progression.souls >= price;
      return `
        <div class="shop-row ${ownedOrSoldOut ? 'is-owned' : ''}">
          <div class="shop-info">
            <div class="gear-head">
              <strong>${name}</strong>
              <span class="shop-price ${this.progression.souls < price && !ownedOrSoldOut ? 'text-danger' : 'text-gold'}">
                ${ownedOrSoldOut ? '已持有／售罄' : lockedMsg ? lockedMsg : `${price.toLocaleString('en-US')} 魂`}
              </span>
            </div>
            <p class="gear-sub">${sub}${stockText ? ` · ${stockText}` : ''}</p>
            <p class="shop-desc">${desc}</p>
          </div>
          <button type="button" class="souls-btn mini-action-btn" data-buy-kind="${kind}" data-buy-id="${id}" ${!canBuy ? 'disabled' : ''}>
            ${ownedOrSoldOut ? '已購入' : lockedMsg ? '未解鎖' : '購買'}
          </button>
        </div>
      `;
    };

    const gearHtml = [
      ...WEAPON_CATALOG.filter((w) => w.price > 0).map((w) =>
        renderEntry(
          'weapon',
          w.id,
          w.name,
          `${w.subtitle} · 重 ${w.weight} · 需求 力${w.req.str}/靈${w.req.dex}/智${w.req.int}`,
          w.description,
          w.price,
          this.progression.ownedWeapons.has(w.id),
          w.requiresBoss && !this.progression.defeatedBosses.has(w.requiresBoss) ? '擊敗腐鎧古達解鎖' : null,
        ),
      ),
      ...SHIELD_CATALOG.filter((s) => s.price > 0).map((s) =>
        renderEntry(
          'shield',
          s.id,
          s.name,
          `${s.subtitle} · 重 ${s.weight} · 需求 力${s.req.str}/靈${s.req.dex}`,
          s.description,
          s.price,
          this.progression.ownedShields.has(s.id),
          null,
        ),
      ),
      ...ARMOR_CATALOG.filter((a) => a.price > 0).map((a) =>
        renderEntry(
          'armor',
          a.id,
          a.name,
          `${a.subtitle} · 重 ${a.weight} · 減傷 ${Math.round(a.damageNegation * 100)}%`,
          a.description,
          a.price,
          this.progression.ownedArmors.has(a.id),
          a.requiresBoss && !this.progression.defeatedBosses.has(a.requiresBoss) ? '擊敗腐鎧古達解鎖' : null,
        ),
      ),
      ...TALISMAN_CATALOG.map((t) =>
        renderEntry(
          'talisman',
          t.id,
          t.name,
          `${t.subtitle} · 重 ${t.weight}`,
          t.description,
          t.price,
          this.progression.ownedTalismans.has(t.id),
          null,
        ),
      ),
    ].join('');

    const itemHtml = ITEM_CATALOG.map((item) => {
      const bought = this.progression.shopPurchasedCounts[item.id] ?? 0;
      const soldOut = item.maxStock !== undefined && bought >= item.maxStock;
      const have = item.id === 'golden_seed' ? this.progression.maxFlasks - 5 : this.progression.getItemCount(item.id);
      const stockText =
        item.maxStock !== undefined
          ? `剩餘庫存 ${Math.max(0, item.maxStock - bought)}/${item.maxStock}`
          : `持有 ${have}`;
      return renderEntry('item', item.id, item.name, item.subtitle, item.description, item.price, soldOut, null, stockText);
    }).join('');

    el.innerHTML = `
      ${!atBonfire ? `<p class="mode-lock-banner">提示：向聖殿餘燼商人購物需於篝火進行（目前為檢視模式）。</p>` : ''}
      <div class="two-col-grid">
        <div class="card-block">
          <h2 class="block-title">武器 · 盾牌 · 防具 · 護符</h2>
          <div class="shop-list">${gearHtml}</div>
        </div>
        <div class="card-block">
          <h2 class="block-title">鍛造石 · 黃金種子 · 消耗品</h2>
          <div class="shop-list">${itemHtml}</div>
        </div>
      </div>
    `;

    el.querySelectorAll<HTMLButtonElement>('[data-buy-id]').forEach((b) => {
      b.addEventListener('click', () => {
        const kind = b.dataset.buyKind as 'weapon' | 'shield' | 'armor' | 'talisman' | 'item';
        const id = b.dataset.buyId!;
        const res = this.progression.buyShopEntry(kind, id);
        this.setNotice(res.msg, !res.ok);
        if (res.ok) {
          this.hooks.onPlayConfirm();
          this.hooks.onStateChanged();
          this.render();
        }
      });
    });
  }

  private renderBonfireStatus(): void {
    const el = this.panelInners.bonfire;
    const d = this.progression.computeDerived();
    const weapon = getWeaponById(this.progression.equippedWeaponId);
    const shield = getShieldById(this.progression.equippedShieldId);
    const armor = getArmorById(this.progression.equippedArmorId);
    const b1Lit = this.progression.litBonfires.has('bonfire1');
    const b2Lit = this.progression.litBonfires.has('bonfire2');
    const gundyrDead = this.progression.defeatedBosses.has('boss_gundyr');
    const paleMoonDead = this.progression.defeatedBosses.has('boss_palemoon');

    el.innerHTML = `
      <div class="two-col-grid">
        <div class="card-block">
          <h2 class="block-title">篝火賜福與傳送</h2>
          ${
            this.mode === 'bonfire'
              ? `<button type="button" id="btn-bonfire-rest" class="souls-btn" style="width:100%;margin-bottom:14px">於篝火休息（補滿生命、專注與原素瓶）</button>`
              : `<p class="mode-lock-banner">需靠近並點燃篝火才可休息與傳送。</p>`
          }
          <div class="travel-list">
            <div class="travel-row">
              <div>
                <strong>灰燼林間墓地・沙浴篝火</strong>
                <p class="gear-sub">第一關卡起點與前導古道</p>
              </div>
              <button type="button" class="souls-btn mini-action-btn" data-travel="bonfire1" ${!(this.mode === 'bonfire' && b1Lit) ? 'disabled' : ''}>
                ${b1Lit ? '傳送' : '未點燃'}
              </button>
            </div>
            <div class="travel-row">
              <div>
                <strong>深淵古王廳・深殿前廳篝火</strong>
                <p class="gear-sub">第二關卡區域（擊敗腐鎧古達後開放）</p>
              </div>
              <button type="button" class="souls-btn mini-action-btn" data-travel="bonfire2" ${!(this.mode === 'bonfire' && b2Lit) ? 'disabled' : ''}>
                ${b2Lit ? '傳送' : '未點燃'}
              </button>
            </div>
          </div>

          <h2 class="block-title" style="margin-top:16px">討伐薪王紀錄</h2>
          <dl class="preview-dl">
            <div><dt>灰燼審判者・腐鎧古達</dt><dd>${gundyrDead ? '<strong class="delta-up">已擊敗</strong>' : '尚未討伐'}</dd></div>
            <div><dt>蒼月薪王・深淵騎士阿爾托</dt><dd>${paleMoonDead ? '<strong class="delta-up">已擊敗</strong>' : '尚未討伐'}</dd></div>
          </dl>
        </div>

        <div class="card-block">
          <h2 class="block-title">FatChong 完整戰鬥面板</h2>
          <dl class="preview-dl">
            <div><dt>當前主武器</dt><dd>${this.progression.getWeaponDisplayName(weapon.id)}（AR ${d.weaponAR}）</dd></div>
            <div><dt>左手裝備</dt><dd>${shield.name}</dd></div>
            <div><dt>當前防具</dt><dd>${armor.name}</dd></div>
            <div><dt>防禦物防 / 格擋強度</dt><dd>${Math.round(d.guardNegation * 100)}% / ${d.guardBoost}</dd></div>
            <div><dt>精準格擋窗口 / 反震削韌</dt><dd>${Math.round(d.perfectGuardWindow * 1000)}ms / ${d.perfectGuardStanceDmg}</dd></div>
            <div><dt>處決與防禦反擊倍率</dt><dd>${Math.round(d.critAndCounterMult * 100)}%</dd></div>
            <div><dt>黃金提摩西原素瓶上限</dt><dd>${this.progression.maxFlasks} 瓶</dd></div>
            <div><dt>地面失落之魂</dt><dd>${this.progression.bloodstain ? `${this.progression.bloodstain.amount.toLocaleString('en-US')} 魂` : '無'}</dd></div>
          </dl>
        </div>
      </div>
    `;

    el.querySelector('#btn-bonfire-rest')?.addEventListener('click', () => {
      this.hooks.onRestAtBonfire();
      this.setNotice('已於灰燼沙浴篝火休息，生命值、FP 與原素瓶已完全回復！');
      this.render();
    });

    el.querySelectorAll<HTMLButtonElement>('[data-travel]').forEach((b) => {
      b.addEventListener('click', () => {
        const dest = b.dataset.travel as 'bonfire1' | 'bonfire2';
        this.close();
        this.hooks.onFastTravel(dest);
      });
    });
  }
}
