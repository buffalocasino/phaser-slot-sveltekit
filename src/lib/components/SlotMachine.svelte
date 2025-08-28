<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { browser } from '$app/environment';
  import type Phaser from 'phaser';
  import './SlotMachine.css';

  // Extend the Window interface in a .d.ts file or use type assertion
  interface CustomWindow extends Window {
    unlockAudio?: () => void;
  }
  
  // Type assertion for window
  const customWindow = window as unknown as CustomWindow;

  export let initialBalance = 1000;

  let game: Phaser.Game | null = null;
  let gameContainer: HTMLElement | null = null;
  let balance = initialBalance;
  let bet = 10;
  const minBet = 1;
  const maxBet = 1000;
  let spinning = false;
  let freeSpins = 0;
  let showPaylines = false;
  let totalWin = 0;
  let lineWins: Array<{ line: number; count: number; symbol: string; payout: number }> = [];
  let winAnimationActive = false;

  const unlockAudio = () => {
    if (game?.sound?.locked) {
      game.sound.unlock();
    }
  };

  // Store the unlockAudio reference for cleanup
  const unlockAudioRef = unlockAudio;

  async function initializeGame() {
    if (!browser || game) return;

    try {
      const [Phaser, { default: SlotScene }] = await Promise.all([
        import('phaser'),
        import('$lib/phaser/SlotScene')
      ]);

      const config: Phaser.Types.Core.GameConfig = {
        type: Phaser.AUTO,
        width: 800,
        height: 600,
        parent: gameContainer,
        scene: [SlotScene],
        transparent: true,
        physics: {
          default: 'arcade',
          arcade: {
            debug: false,
            gravity: { x: 0, y: 0 }
          }
        },
        audio: {
          disableWebAudio: false,
          noAudio: false,
          context: new (window.AudioContext || (window as any).webkitAudioContext)()
        },
        callbacks: {
          postBoot: (game: Phaser.Game) => {
            if (game.sound && !game.sound.locked) {
              game.sound.unlock();
            }
          }
        }
      };

      game = new Phaser.Game(config);

      unlockAudio();

    } catch (error) {
      console.error('Failed to initialize game:', error);
    }
  }

  function cleanupGame() {
    if (game) {
      if (game.sound) {
        game.sound.stopAll();
      }

      game.destroy(true);
      game = null;
    }
  }

  onMount(() => {
    if (!browser) return;

    // Add spacebar event listener
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !spinning && balance >= bet) {
        e.preventDefault();
        spin();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('spin-complete', handleSpinComplete as EventListener);
    initializeGame();
    
    // Set up window event listeners
    customWindow.unlockAudio = unlockAudioRef;
    window.addEventListener('click', unlockAudioRef);
    window.addEventListener('touchstart', unlockAudioRef);
    window.addEventListener('keydown', unlockAudioRef);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('spin-complete', handleSpinComplete as EventListener);
      cleanupGame();
      window.removeEventListener('click', unlockAudioRef);
      window.removeEventListener('touchstart', unlockAudioRef);
      window.removeEventListener('keydown', unlockAudioRef);
      delete customWindow.unlockAudio;
    };
  });

  function spin() {
    if (spinning || balance < bet) return;

    spinning = true;
    totalWin = 0;
    lineWins = [];

    balance -= bet;

    if (game?.scene?.getScene('slot')) {
      const scene = game.scene.getScene('slot');
      scene.events.emit('spin', { bet });
    }
  }

  function handleSpinComplete(event: CustomEvent) {
    if (!event.detail) return;

    const { win, lineWins: wins = [] } = event.detail;
    totalWin = win || 0;
    balance += totalWin;
    lineWins = wins;

    const scatterWins = wins.filter((w: any) => w.symbol === 'SCATTER' && w.count >= 3);
    if (scatterWins.length > 0) {
      freeSpins += scatterWins[0].count === 3 ? 10 : 15;
    }

    setTimeout(() => {
      spinning = false;
      winAnimationActive = totalWin > 0;

      if (totalWin > 0) {
        setTimeout(() => {
          winAnimationActive = false;
        }, 3000);
      }
    }, 1000);
  }

  function togglePaylines() {
    showPaylines = !showPaylines;
    if (browser && game?.scene?.getScene('slot')) {
      const scene = game.scene.getScene('slot');
      scene.events.emit('toggle-paylines', showPaylines);
    }
  }

  function toggleFullscreen() {
    if (!game) return;
    
    const element = document.documentElement;
    
    // Check for various fullscreen APIs across different browsers
    const requestFullscreen = 
      element.requestFullscreen || 
      (element as any).webkitRequestFullscreen || 
      (element as any).msRequestFullscreen ||
      (element as any).mozRequestFullScreen;

    const exitFullscreen = 
      document.exitFullscreen || 
      (document as any).webkitExitFullscreen || 
      (document as any).msExitFullscreen ||
      (document as any).mozCancelFullScreen;

    // Check if we're in fullscreen (check all vendor prefixes)
    const isFullscreen = 
      document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).msFullscreenElement ||
      (document as any).mozFullScreenElement;

    if (!isFullscreen) {
      // Enter fullscreen
      if (requestFullscreen) {
        requestFullscreen.call(element).catch(err => {
          console.error('Error attempting to enable fullscreen:', err);
        });
      }
    } else {
      // Exit fullscreen
      if (exitFullscreen) {
        exitFullscreen.call(document);
      }
    }
  }

  function incBet() {
    bet = Math.min(maxBet, bet + 1);
  }

  function decBet() {
    bet = Math.max(minBet, bet - 1);
  }
</script>

<div class="game-container">
  <div id="phaser-container" bind:this={gameContainer}></div>
  
  <div class="controls-bar">
    <div class="control-group">
      <button class="control-btn bet-btn" on:click={decBet} disabled={bet <= minBet}>-</button>
      <span class="bet-amount">${bet}</span>
      <button class="control-btn bet-btn" on:click={incBet} disabled={bet >= maxBet}>+</button>
    </div>
    
    <button 
      class="control-btn spin-btn" 
      on:click={spin} 
      disabled={spinning || balance < bet}
    >
      {spinning ? 'SPINNING' : 'SPIN'}
    </button>
    
    <button class="control-btn paylines-btn" on:click={togglePaylines}>
      PAYLINES {showPaylines ? 'ON' : 'OFF'}
    </button>
    
    <div class="control-group">
      <button class="btn btn-control" on:click={toggleFullscreen} title="Toggle Fullscreen">
        <span class="icon">⛶</span>
      </button>
    </div>
    
    <div class="balance">
      <span class="balance-label">Balance:</span>
      <span class="balance-amount">${balance}</span>
    </div>
  </div>
</div>

<style>
  .game-container {
    position: relative;
    width: 800px;
    height: 600px;
    margin: 0 auto;
    background: #000;
  }
  
  #phaser-container {
    width: 100%;
    height: 100%;
  }
  
  .controls-bar {
    position: absolute;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    height: 60px;
    background: rgba(20, 20, 30, 0.95);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 20px;
    padding: 0 25px;
    border-radius: 10px;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
    border: 2px solid rgba(255, 255, 255, 0.1);
    z-index: 10;
  }
  
  .control-group {
    display: flex;
    align-items: center;
    gap: 5px;
    background: rgba(0, 0, 0, 0.4);
    padding: 5px 12px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.1);
  }
  
  .control-btn {
    height: 40px;
    min-width: 40px;
    border: none;
    border-radius: 8px;
    font-weight: bold;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s;
  }
  
  .bet-btn {
    background: #444;
    color: white;
    font-size: 1.2em;
  }
  
  .bet-btn:not(:disabled):hover {
    background: #555;
  }
  
  .bet-btn:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }
  
  .bet-amount {
    color: #fff;
    font-weight: bold;
    font-size: 1.2em;
    min-width: 40px;
    text-align: center;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
  }
  
  .spin-btn {
    background: #e74c3c;
    color: white;
    font-size: 1.1em;
    padding: 0 30px;
    text-transform: uppercase;
    letter-spacing: 1px;
    box-shadow: 0 4px 0 #c0392b, 0 4px 10px rgba(231, 76, 60, 0.3);
  }
  
  .spin-btn:not(:disabled):hover {
    background: #ff5c4d;
    transform: translateY(-2px);
    box-shadow: 0 6px 0 #c0392b, 0 6px 15px rgba(231, 76, 60, 0.4);
  }
  
  .spin-btn:active:not(:disabled) {
    transform: translateY(2px);
    box-shadow: 0 2px 0 #c0392b;
  }
  
  .spin-btn:disabled {
    background: #666;
    box-shadow: none;
    cursor: not-allowed;
    transform: none !important;
  }
  
  .paylines-btn {
    background: #3498db;
    color: white;
    font-size: 0.9em;
    padding: 0 20px;
    box-shadow: 0 4px 0 #2980b9;
  }
  
  .paylines-btn:not(:disabled):hover {
    background: #3aa0f0;
    transform: translateY(-2px);
    box-shadow: 0 6px 0 #2980b9;
  }
  
  .paylines-btn:active:not(:disabled) {
    transform: translateY(2px);
    box-shadow: 0 2px 0 #2980b9;
  }
  
  .balance {
    margin-left: 10px;
    text-align: right;
    padding: 5px 12px;
    background: rgba(0, 0, 0, 0.4);
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.1);
  }
  
  .balance-label {
    color: #aaa;
    font-size: 0.8em;
    margin-bottom: 2px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  
  .balance-amount {
    color: #fff;
    font-weight: bold;
    font-size: 1.2em;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
  }
  
  .btn-control {
    background: #444;
    color: white;
    font-size: 1.2em;
    padding: 0 10px;
  }
  
  .btn-control:hover {
    background: #555;
  }
  
  .icon {
    font-size: 1.5em;
  }
</style>