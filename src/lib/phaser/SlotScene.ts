import Phaser from 'phaser';

const COLS = 5;
const ROWS = 3;
const CELL_W = 99;
const CELL_H = 99;
const PADDING_X = 40;
const PADDING_Y = 40;
const REEL_SPACING = 4;

const VISIBLE_BUFFER = ROWS + 8; // symbols per reel (visible + buffer)
const SPIN_SPEED = 1600; // px per second
const SPIN_TIME_BASE = 900; // ms
const SPIN_TIME_STEP = 350; // ms per subsequent reel

const SYMBOLS = ['00','01','02','03','04','05','06','07','08','09'];
// PAYTABLE: [pay for 3, pay for 4, pay for 5] of a kind
// 00 lowest → 09 highest
export const PAYTABLE: Record<string,[number,number,number]> = {
  '00': [5, 10, 50],
  '01': [5, 10, 50],
  '02': [10, 25, 150],
  '03': [10, 25, 150],
  '04': [20, 50, 200],
  '05': [20, 50, 200],
  '06': [25, 50, 250],
  '07': [40, 100, 500],
  '08': [40, 100, 1000],
  '09': [40, 100, 5000]
};

// 20 common paylines for 5x3 grid (rows: 0=top,1=mid,2=bot)
const PAYLINES: number[][] = [
  // 1–3: straight lines
  [1,1,1,1,1], // middle
  [0,0,0,0,0], // top
  [2,2,2,2,2], // bottom
  // 4–5: large V/
  [0,1,2,1,0],
  [2,1,0,1,2],
  // 6–7: near straights (slight up/down at center)
  [0,0,1,0,0],
  [2,2,1,2,2],
  // 8–11: in-out patterns
  [1,0,0,0,1],
  [1,2,2,2,1],
  [0,1,1,1,0],
  [2,1,1,1,2],
  // 12–13: top/bottom bounce
  [0,0,2,0,0],
  [2,2,0,2,2],
  // 14–15: mid with single dip/rise
  [1,1,0,1,1],
  [1,1,2,1,1],
  // 16–17: outer wraps
  [0,2,2,2,0],
  [2,0,0,0,2],
  // 18–20: zigzags
  [0,2,1,2,0],
  [2,0,1,0,2],
  [1,0,1,2,1]
];

export type LineWin = {
  line: number; // 1-based index
  count: number; // symbols matched from left
  symbol: string;
  payout: number;
};

export type SpinResult = {
  matrix: string[][]; // [row][col]
  win: number; // total win
  lineWins: LineWin[];
};

const OPTIMIZATION = {
  FPS: 60,
  MAX_PARTICLES: 20,
  TWEEN_DURATION: 200,
  SYMBOL_CACHE: true
};

export default class SlotScene extends Phaser.Scene {
  private reels: Phaser.GameObjects.Container[] = [];
  private reelMasks: Phaser.Display.Masks.GeometryMask[] = [];
  private spinning = false;
  private target: string[][] | null = null;
  private onWindowSpin?: (e: Event) => void;
  private onTogglePaylines?: (e: Event) => void;

  // spin state
  private reelOffsets: number[] = []; // partial pixel offset since last full step
  private reelStopTimes: number[] = []; // legacy timing (unused with delayedCall)
  private reelActive: boolean[] = []; // per-reel spinning flag
  private reelStartY: number = 0; // base Y for smooth scrolling
  private reelSpeedScale: number[] = []; // 1 -> 0 during deceleration
  private reelSpeedObj: { v: number }[] = []; // tween targets for speed scale

  // UI overlay & helpers
  private frameRect?: Phaser.GameObjects.Rectangle;
  private paylineGfx?: Phaser.GameObjects.Graphics;
  private showPaylines: boolean = false;
  private dimOverlay?: Phaser.GameObjects.Graphics;
  private dimMaskShape?: Phaser.GameObjects.Graphics;
  private dimMask?: Phaser.Display.Masks.GeometryMask;

  private unlockAudio = () => {
    if (this.sound.locked) {
      const unlock = this.sound.add('unlock-audio', { volume: 0 });
      unlock.on('complete', () => {
        unlock.destroy();
      });
      unlock.play();
    }
  };

  constructor(){ super('slot'); }

  preload(){
    // background
    this.load.image('bg', '/background/background.png');
    // symbols atlas (Phaser array format from packer)
    this.load.atlas('symbols', '/symbols/spritesheet.png', '/symbols/spritesheet_atlas.json');
  }

  create(){
    const totalW = COLS*CELL_W+(COLS-1)*REEL_SPACING+PADDING_X*2;
    const totalH = ROWS*CELL_H+PADDING_Y*2;
    const cx=this.cameras.main.centerX, cy=this.cameras.main.centerY;

    // full-canvas background behind everything
    const { width, height } = this.scale;
    this.add.image(width/2, height/2, 'bg')
      .setDisplaySize(width, height)
      .setDepth(-100);

    // frame used for positioning, but invisible
    this.frameRect = this.add.rectangle(cx, cy, totalW, totalH)
      .setFillStyle(0x000000, 0)
      .setStrokeStyle(4, 0x2b2f4a, 0);

    // Darken everything outside the inner reel window using an inverted mask
    const gridW = COLS*CELL_W + (COLS-1)*REEL_SPACING;
    const gridH = ROWS*CELL_H;
    const innerX = this.frameRect.getTopLeft().x + PADDING_X;
    const innerY = this.frameRect.getTopLeft().y + PADDING_Y;

    // Full-screen dark overlay
    this.dimOverlay = this.add.graphics().setDepth(-10);
    this.dimOverlay.fillStyle(0x000000, 0.45);
    this.dimOverlay.fillRect(0, 0, width, height);

    // Mask shape (the bright window). Hidden; used only for mask.
    this.dimMaskShape = this.add.graphics();
    this.dimMaskShape.setVisible(false);
    this.dimMaskShape.fillStyle(0xffffff, 1);
    this.dimMaskShape.fillRect(innerX, innerY, gridW, gridH);

    this.dimMask = this.dimMaskShape.createGeometryMask();
    this.dimMask.invertAlpha = true; // show overlay only OUTSIDE the window
    this.dimOverlay.setMask(this.dimMask);

    const startX=this.frameRect.getTopLeft().x+PADDING_X+CELL_W/2;
    const startY=this.frameRect.getTopLeft().y+PADDING_Y+CELL_H/2;
    this.reelStartY = startY;
    for(let c=0;c<COLS;c++){
      const reel=this.add.container(startX+c*(CELL_W+REEL_SPACING),startY);
      for(let r=0;r<VISIBLE_BUFFER;r++){
        const sym=this.randomSymbol();
        const sprite=this.add.image(0, r*CELL_H, 'symbols', this.symToFrame(sym));
        sprite.setDisplaySize(CELL_W*0.9,CELL_H*0.9);
        reel.add(sprite);
      }
      this.reels.push(reel);
      const g=this.add.graphics();
      g.fillStyle(0xffffff,1).fillRoundedRect(
        reel.x-CELL_W/2,startY-CELL_H/2,CELL_W,ROWS*CELL_H,12);
      g.visible=false;
      this.reelMasks.push(g.createGeometryMask());
      reel.setMask(this.reelMasks[c]);

      this.reelOffsets[c] = 0;
      this.reelActive[c] = false;
      this.reelStopTimes[c] = 0;
    }

    // payline overlay gfx
    this.paylineGfx = this.add.graphics();
    this.redrawPaylines();

    // external spin trigger (Svelte button)
    this.onWindowSpin = () => {
      if (this.spinning) return;
      this.beginSpin(null);
    };
    window.addEventListener('slot-spin', this.onWindowSpin);

    // toggle paylines
    this.onTogglePaylines = () => {
      this.showPaylines = !this.showPaylines;
      this.redrawPaylines();
    };
    window.addEventListener('toggle-paylines', this.onTogglePaylines);

    // Cleanup on shutdown
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.onWindowSpin) {
        window.removeEventListener('slot-spin', this.onWindowSpin);
      }
      if (this.onTogglePaylines) {
        window.removeEventListener('toggle-paylines', this.onTogglePaylines);
      }
    });

    // Also allow internal event trigger if needed
    this.events.on('spin',(opts:{result?:string[][]})=>{
      if(this.spinning) return;
      this.beginSpin(opts?.result||null);
    });

    // Initialize audio context safely
    this.sound.pauseOnBlur = false;
    
    // Try to unlock audio on user interaction
    this.input.on('pointerdown', this.unlockAudio, this);
    this.events.on('wake', this.unlockAudio, this);

    // Set up game loop optimizations
    this.game.loop.targetFps = OPTIMIZATION.FPS;
    
    // Optimize renderer settings
    const renderer = this.game.renderer;
    if (renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) {
      // @ts-ignore - These properties exist at runtime but aren't in the type definitions
      renderer.config.antialias = false;
      // @ts-ignore
      renderer.config.roundPixels = true;
    }

    // Optimize physics
    const world = this.physics.world as Phaser.Physics.Arcade.World & { autoStep?: boolean };
    world.setFPS(60);
    
    // @ts-ignore - autoStep exists at runtime but isn't in the type definitions
    if (world.autoStep !== undefined) {
      // @ts-ignore
      world.autoStep = true;
    }
  
    // Disable anti-aliasing for better performance
    // const renderer = this.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    // if (renderer) {
    //   renderer.antialias = false;
    //   renderer.roundPixels = true;
    // }

    // Optimize physics
    // this.physics.world.setFPS(60);
    // this.physics.world.autoStep = true;
  }

  destroy(fromScene?: boolean): void {
    // Clean up event listeners
    if (this.input) this.input.off('pointerdown', this.unlockAudio, this);
    if (this.events) this.events.off('wake', this.unlockAudio, this);
    
    // Stop all sounds
    if (this.sound) this.sound.stopAll();
    
    // Call parent destroy method
    super.destroy(fromScene);
  }

  update(time: number, delta: number){
    if (!this.spinning) return;
  
    // Use delta time for smooth animation
    const dt = Math.min(delta, 1000 / 30) / 1000; // Cap at 30fps for physics
  
    let allStopped = true;
    for (let c=0;c<COLS;c++){
      if (!this.reelActive[c]) continue;
      allStopped = false;

      // Apply delta time for frame-rate independent movement
      this.reelOffsets[c] += SPIN_SPEED * (this.reelSpeedScale[c] || 1) * 60 * dt;
      
      while (this.reelOffsets[c] >= CELL_H){
        this.reelOffsets[c] -= CELL_H;
        this.stepReel(c);
      }

      this.reels[c].y = this.reelStartY - this.reelOffsets[c];
    }

    if (allStopped){
      this.finishSpin();
    }
  }

  private randomSymbol(){ return SYMBOLS[(Math.random()*SYMBOLS.length)|0]; }

  private beginSpin(target:string[][]|null){
    this.spinning=true;
    this.target = target; // if null, random outcome

    for (let c=0;c<COLS;c++){
      this.reelActive[c] = true;
      this.reelOffsets[c] = 0;
      this.reelSpeedScale[c] = 1;
      this.reelSpeedObj[c] = { v: 1 };
      // schedule eased deceleration using delayedCall at 500ms increments
      this.time.delayedCall(500 + c*500, () => this.startReelDecel(c));
    }
  }

  private startReelDecel(col: number){
    if (!this.reelActive[col]) return;
    const obj = this.reelSpeedObj[col] || (this.reelSpeedObj[col] = { v: 1 });
    // tween speed scale from current to 0 with Cubic.Out
    this.tweens.add({
      targets: obj,
      v: 0,
      duration: 20,
      ease: 'Cubic.Out',
      onUpdate: () => {
        this.reelSpeedScale[col] = obj.v;
      },
      onComplete: () => {
        // capture current container Y to allow a smooth settle
        const startY = this.reels[col].y;
        // finalize stop on a clean symbol boundary
        this.snapReelToStop(col);
        this.reelActive[col] = false;
        const reel = this.reels[col];
        // restore start and ease into base Y (no overshoot)
        reel.y = startY;
        this.tweens.add({
          targets: reel,
          y: this.reelStartY,
          duration: 90,
          ease: 'Quad.Out'
        });
      }
    });
  }

  // Move all symbols down by one cell; wrap the bottom to the top with a new random symbol
  private stepReel(col: number){
    const reel = this.reels[col];
    const totalHeight = VISIBLE_BUFFER * CELL_H;

    // move each child down by one cell
    for (const child of reel.list as Phaser.GameObjects.Image[]){
      child.y += CELL_H;
      if (child.y >= totalHeight){
        child.y -= totalHeight;
        // while spinning, refill with random symbols
        const sym = this.randomSymbol();
        if (child.texture.key !== 'symbols') child.setTexture('symbols', this.symToFrame(sym));
        else child.setFrame(this.symToFrame(sym));
      }
    }

    // ensure ordering by y for consistency (optional)
    reel.sort('y');
  }

  // Stop a reel and set the final symbols for visible rows
  private snapReelToStop(col: number){
    const reel = this.reels[col];

    // Determine final symbols for visible rows
    const finalCol: string[] = [];
    for (let r=0;r<ROWS;r++){
      finalCol[r] = this.target ? this.target[r][col] : this.randomSymbol();
    }

    // Reset positions to exact grid and assign textures for visible rows
    for (let i=0;i<reel.length;i++){
      const child = reel.list[i] as Phaser.GameObjects.Image;
      child.y = (i % VISIBLE_BUFFER) * CELL_H;
      if (i < ROWS){
        child.setTexture('symbols', this.symToFrame(finalCol[i]));
      } else {
        const sym = this.randomSymbol();
        child.setTexture('symbols', this.symToFrame(sym));
      }
    }

    // sort and clear residual offset
    reel.sort('y');
    this.reelOffsets[col] = 0;
    // reset container to base Y
    reel.y = this.reelStartY;
  }

  private evaluateLines(matrix: string[][]): { total: number; lineWins: LineWin[] }{
    const wins: LineWin[] = [];
    let total = 0;

    PAYLINES.forEach((rowsForCols, idx) => {
      const lineIndex = idx + 1;
      // compute matches from left
      const firstRow = rowsForCols?.[0];
      if (firstRow == null || !matrix[firstRow] || matrix[firstRow][0] == null) return; // guard
      const sym = matrix[firstRow][0];
      let count = 1;
      for (let c=1;c<COLS;c++){
        const r = rowsForCols?.[c];
        if (r == null || !matrix[r] || matrix[r][c] == null) break;
        if (matrix[r][c] === sym){ count++; } else { break; }
      }
      if (count >= 3){
        const payout = PAYTABLE[sym][count-3]; // 3->index0, 4->index1, 5->index2
        total += payout;
        wins.push({ line: lineIndex, count, symbol: sym, payout });
      }
    });

    return { total, lineWins: wins };
  }

  private finishSpin() {
    // Build result matrix from visible rows (top to bottom)
    const matrix: string[][] = [];
    for (let r = 0; r < ROWS; r++) {
      matrix[r] = [];
      for (let c = 0; c < COLS; c++) {
        const reel = this.reels[c];
        const symbolIndex = r; // Top visible symbol
        const symbol = reel.list[symbolIndex] as Phaser.GameObjects.Image;
        matrix[r][c] = this.frameToSym(symbol.frame.name);
      }
    }

    // Evaluate wins
    const { total, lineWins } = this.evaluateLines(matrix);
    
    // Show win effects if there are any wins
    if (total > 0) {
      this.flashWinningLines(lineWins);
      this.pulseWinningSymbols(lineWins);
      this.showWinPopup(total, lineWins);
    }

    // Reset spinning state and re-enable spin button
    this.spinning = false;
    
    // Dispatch spin-complete event (must match the event name in Svelte component)
    window.dispatchEvent(new CustomEvent('spin-complete', {
      detail: {
        win: total,
        lineWins,
        matrix
      }
    }));
  }

  private showWinPopup(total: number, lineWins: LineWin[]) {
    const { width, height } = this.scale;
    const container = this.add.container(width/2, height/2).setDepth(2000).setAlpha(0);

    const panelW = Math.min(700, Math.floor(width * 0.85));
    const panelH = 140;
    const panel = this.add.rectangle(0, 0, panelW, panelH, 0x000000, 0.75)
      .setStrokeStyle(3, 0xffd54f, 1);

    const title = this.add.text(0, -22, `WIN +${total}`, {
      fontFamily: 'sans-serif',
      fontSize: '42px',
      color: '#ffd54f'
    }).setOrigin(0.5);

    const sub = this.add.text(0, 30, this.formatLineWins(lineWins), {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      color: '#ffffff'
    }).setOrigin(0.5);

    container.add([panel, title, sub]);

    this.tweens.add({
      targets: container,
      alpha: 1,
      duration: 200,
      ease: 'Quad.Out',
      yoyo: false,
      onComplete: () => {
        this.time.delayedCall(1000, () => {
          this.tweens.add({
            targets: container,
            alpha: 0,
            duration: 250,
            ease: 'Quad.In',
            onComplete: () => container.destroy(true)
          });
        });
      }
    });
  }

  private formatLineWins(lineWins: LineWin[]): string {
    if (!lineWins?.length) return '';
    const lines = lineWins.map(l => l.line).slice(0, 6).join(', ');
    const more = lineWins.length > 6 ? '…' : '';
    return `Lines: ${lines}${more}`;
  }

  private redrawPaylines(){
    if (!this.paylineGfx || !this.frameRect) return;
    const g = this.paylineGfx;
    g.clear();
    if (!this.showPaylines) return;

    const startX=this.frameRect.getTopLeft().x+PADDING_X;
    const startY=this.frameRect.getTopLeft().y+PADDING_Y;

    g.lineStyle(2, 0xffd54f, 0.9);
    PAYLINES.forEach((rowsForCols, i) => {
      const color = [0xffd54f, 0x4fc3f7, 0xa5d6a7, 0xff8a65, 0xce93d8, 0xfff176, 0x80cbc4, 0x90caf9, 0xf48fb1][i % 9];
      g.lineStyle(2, color, 0.85);
      g.beginPath();
      for (let c=0;c<COLS;c++){
        const x = startX + c*(CELL_W+REEL_SPACING) + CELL_W/2;
        const y = startY + rowsForCols[c]*CELL_H + CELL_H/2;
        if (c===0) g.moveTo(x,y); else g.lineTo(x,y);
      }
      g.strokePath();
    });
  }

  // Draw temporary flashing graphics for winning lines
  private flashWinningLines(lineWins: LineWin[]) {
    if (!this.frameRect || !lineWins.length) return;
  
    const startX = this.frameRect.getTopLeft().x + PADDING_X;
    const startY = this.frameRect.getTopLeft().y + PADDING_Y;
    const palette = [0xffd54f, 0x4fc3f7, 0xa5d6a7, 0xff8a65, 0xce93d8];
  
    // Limit the number of concurrent line animations
    const maxSimultaneousLines = 3;
    const chunkSize = Math.ceil(lineWins.length / maxSimultaneousLines);
  
    for (let i = 0; i < lineWins.length; i += chunkSize) {
      const chunk = lineWins.slice(i, i + chunkSize);
      this.time.delayedCall(i * 200, () => {
        chunk.forEach((w, idx) => {
          const rowsForCols = PAYLINES[w.line - 1];
          if (!rowsForCols) return;
        
          const g = this.add.graphics().setDepth(1500);
          const color = palette[idx % palette.length];
        
          g.lineStyle(4, color, 0.9);
          g.beginPath();
        
          for (let c = 0; c < COLS; c++) {
            const x = startX + c * (CELL_W + REEL_SPACING) + CELL_W / 2;
            const y = startY + rowsForCols[c] * CELL_H + CELL_H / 2;
            if (c === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
        
          g.strokePath();
        
          // Clean up after animation
          this.tweens.add({
            targets: g,
            alpha: 0,
            duration: 500,
            delay: 1000,
            onComplete: () => g.destroy()
          });
        });
      });
    }
  }

  // Briefly scale and tint the symbols that are part of each winning line (leftmost 'count' columns)
  private pulseWinningSymbols(lineWins: LineWin[]) {
    if (!lineWins.length) return;
  
    // Get unique winning positions to avoid duplicate animations
    const winningPositions = new Set<string>();
  
    lineWins.forEach(win => {
      const line = PAYLINES[win.line - 1];
      if (!line) return;
    
      for (let c = 0; c < COLS && c < win.count; c++) {
        const r = line[c];
        if (r >= 0 && r < ROWS) {
          winningPositions.add(`${r},${c}`);
        }
      }
    });
  
    // Animate each winning symbol
    winningPositions.forEach(pos => {
      const [r, c] = pos.split(',').map(Number);
      if (r >= 0 && r < ROWS && c >= 0 && c < COLS) {
        const symbol = this.reels[c].list[r] as Phaser.GameObjects.Image;
        if (!symbol) return;
      
        // Stop any existing tweens on this symbol
        this.tweens.killTweensOf(symbol);
      
        // Create a pulsing effect
        this.tweens.chain({
          targets: symbol,
          tweens: [
            { scaleX: 1.2, scaleY: 1.2, duration: 150, ease: 'Cubic.easeOut' },
            { scaleX: 1, scaleY: 1, duration: 150, ease: 'Cubic.easeIn' },
            { scaleX: 1.1, scaleY: 1.1, duration: 100, ease: 'Cubic.easeOut' },
            { scaleX: 1, scaleY: 1, duration: 100, ease: 'Cubic.easeIn' }
          ]
        });
      }
    });
  }

  private symToFrame(sym: string): string {
    // support atlas keys like './00', '00.png', or '00'
    const tex = this.textures.get('symbols');
    const candidates = [`./${sym}`, `${sym}.png`, sym];
    for (const key of candidates) {
      if (tex && tex.has(key)) return key;
    }
    return sym; // fallback
  }

  private frameToSym(frameName: string): string {
    // strip leading './' and any extension like '.png'
    let name = frameName.startsWith('./') ? frameName.slice(2) : frameName;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(0, dot) : name;
  }
}