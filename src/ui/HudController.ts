export type BannerTheme = 'died' | 'bonfire' | 'victory';

export class HudController {
  private readonly titleOverlay = document.getElementById('title-overlay')!;
  private readonly hudLayer = document.getElementById('hud')!;
  private readonly controlsPanel = document.getElementById('controls-panel')!;
  private readonly damageFlash = document.getElementById('damage-flash')!;

  private readonly hpFill = document.getElementById('hp-fill')!;
  private readonly hpTrail = document.getElementById('hp-trail')!;
  private readonly hpText = document.getElementById('hp-text')!;

  private readonly fpFill = document.getElementById('fp-fill')!;
  private readonly fpTrail = document.getElementById('fp-trail')!;
  private readonly fpText = document.getElementById('fp-text')!;

  private readonly stamFill = document.getElementById('stamina-fill')!;
  private readonly stamTrail = document.getElementById('stamina-trail')!;
  private readonly stamText = document.getElementById('stamina-text')!;

  private readonly flaskCount = document.getElementById('flask-count')!;
  private readonly flaskLiquid = document.getElementById('flask-liquid')!;
  private readonly soulsCount = document.getElementById('souls-count')!;

  private readonly lockonReticle = document.getElementById('lockon-reticle')!;
  private readonly interactPrompt = document.getElementById('interact-prompt')!;
  private readonly interactLabel = document.getElementById('interact-label')!;

  private readonly bossHud = document.getElementById('boss-hud')!;
  private readonly bossName = document.getElementById('boss-name')!;
  private readonly bossHpFill = document.getElementById('boss-hp-fill')!;
  private readonly bossHpTrail = document.getElementById('boss-hp-trail')!;
  private readonly bossDmgNum = document.getElementById('boss-dmg-num')!;

  private readonly banner = document.getElementById('ceremony-banner')!;
  private readonly bannerTitle = document.getElementById('banner-title')!;
  private readonly bannerSub = document.getElementById('banner-sub')!;

  private readonly enemyBarsLayer = document.getElementById('enemy-bars-layer')!;
  private readonly enemyBarEls = new Map<string, { root: HTMLDivElement; fill: HTMLDivElement }>();

  private displayedSouls = 0;
  private bannerTimeout: number | null = null;
  private bossRecentDmg = 0;
  private bossDmgTimer = 0;

  public showTitle(visible: boolean): void {
    this.titleOverlay.classList.toggle('is-visible', visible);
    this.hudLayer.hidden = visible;
  }

  public toggleControlsPanel(): void {
    this.controlsPanel.classList.toggle('is-hidden');
  }

  public triggerDamageFlash(): void {
    this.damageFlash.classList.add('is-hit');
    window.setTimeout(() => this.damageFlash.classList.remove('is-hit'), 170);
  }

  public showBanner(theme: BannerTheme, title: string, subtitle: string, durationMs = 2800): void {
    if (this.bannerTimeout !== null) {
      window.clearTimeout(this.bannerTimeout);
    }
    this.banner.classList.remove('theme-died', 'theme-bonfire', 'theme-victory', 'is-shown');
    this.banner.classList.add(`theme-${theme}`);
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = subtitle;
    this.banner.hidden = false;
    // Trigger CSS entry transition on next frame
    requestAnimationFrame(() => {
      this.banner.classList.add('is-shown');
    });
    this.bannerTimeout = window.setTimeout(() => {
      this.banner.classList.remove('is-shown');
      window.setTimeout(() => {
        if (!this.banner.classList.contains('is-shown')) {
          this.banner.hidden = true;
        }
      }, 680);
    }, durationMs);
  }

  public registerBossHit(dmg: number): void {
    this.bossRecentDmg += dmg;
    this.bossDmgTimer = 2.1;
    this.bossDmgNum.textContent = String(this.bossRecentDmg);
  }

  public updateVitals(
    dt: number,
    hp: number,
    maxHp: number,
    fp: number,
    maxFp: number,
    stamina: number,
    maxStamina: number,
    flasks: number,
    maxFlasks: number,
    souls: number,
  ): void {
    const hpR = Math.max(0, Math.min(1, hp / maxHp));
    const fpR = Math.max(0, Math.min(1, fp / maxFp));
    const stR = Math.max(0, Math.min(1, stamina / maxStamina));

    this.hpFill.style.transform = `scaleX(${hpR})`;
    this.hpTrail.style.transform = `scaleX(${hpR})`;
    this.hpText.textContent = `${Math.ceil(hp)} / ${maxHp}`;

    this.fpFill.style.transform = `scaleX(${fpR})`;
    this.fpTrail.style.transform = `scaleX(${fpR})`;
    this.fpText.textContent = `${Math.ceil(fp)} / ${maxFp}`;

    this.stamFill.style.transform = `scaleX(${stR})`;
    this.stamTrail.style.transform = `scaleX(${stR})`;
    this.stamText.textContent = `${Math.floor(stamina)}`;

    this.flaskCount.textContent = String(flasks);
    this.flaskLiquid.setAttribute('opacity', flasks > 0 ? String(0.35 + (flasks / maxFlasks) * 0.65) : '0.08');

    // Rolling Ember Souls counter
    if (this.displayedSouls !== souls) {
      const diff = souls - this.displayedSouls;
      const step = Math.sign(diff) * Math.max(1, Math.ceil(Math.abs(diff) * Math.min(1, dt * 8)));
      this.displayedSouls = Math.abs(diff) <= Math.abs(step) ? souls : this.displayedSouls + step;
      this.soulsCount.textContent = this.displayedSouls.toLocaleString('en-US');
    }

    if (this.bossDmgTimer > 0) {
      this.bossDmgTimer -= dt;
      if (this.bossDmgTimer <= 0) {
        this.bossRecentDmg = 0;
        this.bossDmgNum.textContent = '';
      }
    }
  }

  public updateBossBar(visible: boolean, name: string, hp: number, maxHp: number): void {
    this.bossHud.hidden = !visible;
    if (!visible) return;
    this.bossName.textContent = name;
    const r = Math.max(0, Math.min(1, hp / maxHp));
    this.bossHpFill.style.transform = `scaleX(${r})`;
    this.bossHpTrail.style.transform = `scaleX(${r})`;
  }

  public updateInteractPrompt(label: string | null): void {
    if (!label) {
      this.interactPrompt.hidden = true;
      return;
    }
    this.interactLabel.textContent = label;
    this.interactPrompt.hidden = false;
  }

  public updateLockOnReticle(screen: { x: number; y: number; visible: boolean } | null): void {
    if (!screen || !screen.visible) {
      this.lockonReticle.hidden = true;
      return;
    }
    this.lockonReticle.hidden = false;
    this.lockonReticle.style.transform = `translate3d(${screen.x}px, ${screen.y}px, 0)`;
  }

  public updateFloatingEnemyBar(
    id: string,
    visible: boolean,
    x: number,
    y: number,
    ratio: number,
  ): void {
    let entry = this.enemyBarEls.get(id);
    if (!entry) {
      const root = document.createElement('div');
      root.className = 'enemy-float-bar';
      const fill = document.createElement('div');
      fill.className = 'enemy-float-fill';
      root.appendChild(fill);
      this.enemyBarsLayer.appendChild(root);
      entry = { root, fill };
      this.enemyBarEls.set(id, entry);
    }
    entry.root.hidden = !visible;
    if (!visible) return;
    entry.root.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    entry.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, ratio))})`;
  }
}
