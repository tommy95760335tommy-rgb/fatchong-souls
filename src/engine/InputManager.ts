export type BufferedAction =
  | 'roll'
  | 'lightAttack'
  | 'heavyAttack'
  | 'weaponArt'
  | 'estus'
  | 'useItem'
  | 'cycleItem'
  | 'lockOn'
  | 'interact';

const BUFFER_WINDOW_MS = 220;

export class InputManager {
  public readonly keys = new Set<string>();
  public mouseDeltaX = 0;
  public mouseDeltaY = 0;
  public isPointerLocked = false;
  public active = false;

  private bufferTimes = new Map<BufferedAction, number>();
  private onToggleControls?: () => void;
  private onToggleGraphics?: () => void;
  private onToggleOutfit?: () => void;
  private onOpenMenu?: () => void;
  private onPause?: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    callbacks: {
      onToggleControls?: () => void;
      onToggleGraphics?: () => void;
      onToggleOutfit?: () => void;
      onOpenMenu?: () => void;
      onPause?: () => void;
    },
  ) {
    this.onToggleControls = callbacks.onToggleControls;
    this.onToggleGraphics = callbacks.onToggleGraphics;
    this.onToggleOutfit = callbacks.onToggleOutfit;
    this.onOpenMenu = callbacks.onOpenMenu;
    this.onPause = callbacks.onPause;
    this.bindEvents();
  }

  public requestPointerLock(): void {
    if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
      try {
        const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            /* pointer lock may be declined in headless browsers */
          });
        }
      } catch {
        /* ignore */
      }
    }
  }

  private pushAction(action: BufferedAction): void {
    this.bufferTimes.set(action, performance.now());
  }

  public consumeAction(action: BufferedAction): boolean {
    const t = this.bufferTimes.get(action);
    if (t === undefined) return false;
    if (performance.now() - t <= BUFFER_WINDOW_MS) {
      this.bufferTimes.delete(action);
      return true;
    }
    this.bufferTimes.delete(action);
    return false;
  }

  public peekAction(action: BufferedAction): boolean {
    const t = this.bufferTimes.get(action);
    return t !== undefined && performance.now() - t <= BUFFER_WINDOW_MS;
  }

  public clearBuffers(): void {
    this.bufferTimes.clear();
  }

  public getMoveVector(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  public isSprinting(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  public isBlocking(): boolean {
    return this.keys.has('KeyF');
  }

  public consumeMouseDelta(): { dx: number; dy: number } {
    const dx = this.mouseDeltaX;
    const dy = this.mouseDeltaY;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    return { dx, dy };
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'KeyH' && !e.repeat) {
        this.onToggleControls?.();
        return;
      }
      if (e.code === 'KeyG' && !e.repeat) {
        this.onToggleGraphics?.();
        return;
      }
      if (e.code === 'KeyC' && !e.repeat) {
        this.onToggleOutfit?.();
        return;
      }
      if ((e.code === 'Tab' || e.code === 'KeyI') && !e.repeat) {
        e.preventDefault();
        this.onOpenMenu?.();
        return;
      }
      if (e.code === 'Escape' && !e.repeat) {
        this.onPause?.();
        return;
      }

      if (!e.repeat) {
        if (e.code === 'Space') {
          e.preventDefault();
          this.pushAction('roll');
        } else if (e.code === 'KeyR') {
          this.pushAction('estus');
        } else if (e.code === 'KeyX') {
          this.pushAction('useItem');
        } else if (e.code === 'KeyZ') {
          this.pushAction('cycleItem');
        } else if (e.code === 'KeyQ') {
          this.pushAction('lockOn');
        } else if (e.code === 'KeyE') {
          this.pushAction('interact');
        } else if (e.code === 'KeyV') {
          this.pushAction('weaponArt');
        } else if (e.code === 'KeyJ') {
          // Optional keyboard attack bindings for trackpad/keyboard players
          this.pushAction('lightAttack');
        } else if (e.code === 'KeyK') {
          this.pushAction('heavyAttack');
        }
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.canvas;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (this.isPointerLocked || e.buttons === 1) {
        this.mouseDeltaX += e.movementX;
        this.mouseDeltaY += e.movementY;
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (!this.isPointerLocked) {
        this.requestPointerLock();
      }
      if (e.button === 0) {
        this.pushAction('lightAttack');
      } else if (e.button === 2) {
        if (this.isSprinting()) {
          this.pushAction('weaponArt');
        } else {
          this.pushAction('heavyAttack');
        }
      } else if (e.button === 1) {
        e.preventDefault();
        this.pushAction('lockOn');
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
