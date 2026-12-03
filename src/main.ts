import Phaser from 'phaser';
import { ArmoryScene } from './render/scenes/ArmoryScene';
import { BootScene } from './render/scenes/BootScene';
import { LobbyScene } from './render/scenes/LobbyScene';
import { MatchHUDScene } from './render/scenes/MatchHUDScene';
import { MatchScene } from './render/scenes/MatchScene';
import { MenuScene } from './render/scenes/MenuScene';
import { UITheme } from './render/ui/Theme';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-root',
  backgroundColor: UITheme.bgVoid,
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  render: {
    antialias: true,
    roundPixels: false,
    powerPreference: 'high-performance',
  },
  scene: [BootScene, MenuScene, ArmoryScene, LobbyScene, MatchScene, MatchHUDScene],
};

// Bootstrap game instance
new Phaser.Game(config);
