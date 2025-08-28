import Phaser from 'phaser';
import SlotScene from '../phaser/SlotScene';

export default class SlotGame extends Phaser.Game {
  constructor() {
    super({
      type: Phaser.AUTO,
      width: 800,
      height: 600,
      scene: [SlotScene],
      parent: undefined,
      backgroundColor: '#000'
    });
  }
}
