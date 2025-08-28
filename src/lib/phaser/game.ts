import Phaser from 'phaser';
import SlotScene from './SlotScene';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.CANVAS,
  width: 828,
  height: 500,
  parent: 'phaser-container',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: '100%',
    height: '100%',
    fullscreenTarget: 'phaser-container',
    expandParent: false
  },
  physics: { default: 'arcade' },
  scene: [SlotScene],
  dom: {
    createContainer: true
  }
};

export default new Phaser.Game(config);
