import Phaser from 'phaser';
import { SlotScene } from './SlotScene';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  width: 828, // base design width
  height: 500, // base design height
  parent: 'game-container', // div ID from Svelte component
  scale: {
    mode: Phaser.Scale.FIT,       // Fits the canvas to screen while maintaining ratio
    autoCenter: Phaser.Scale.CENTER_BOTH, // Center horizontally and vertically
  },
  physics: { default: 'arcade' },
  scene: [SlotScene]
};

export default new Phaser.Game(config);
