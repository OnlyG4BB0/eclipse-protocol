import Phaser from 'phaser';
import { ArmoryScene } from './render/scenes/ArmoryScene';
import { BootScene } from './render/scenes/BootScene';
import { LobbyScene } from './render/scenes/LobbyScene';
import { MatchHUDScene } from './render/scenes/MatchHUDScene';
import { MatchScene } from './render/scenes/MatchScene';
import { MenuScene } from './render/scenes/MenuScene';
import { OptionsScene } from './render/scenes/OptionsScene';
import { UITheme } from './render/ui/Theme';
import { computeFullHdSize, installViewportAndRotation } from './render/viewport';

const initialSize = computeFullHdSize();

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-root',
  backgroundColor: UITheme.bgVoid,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: initialSize.width,
    height: initialSize.height,
  },
  render: {
    antialias: true,
    roundPixels: false,
    pixelArt: false,
    powerPreference: 'high-performance',
  },
  input: {
    activePointers: 3,
  },
  scene: [BootScene, MenuScene, ArmoryScene, OptionsScene, LobbyScene, MatchScene, MatchHUDScene],
};

const game = new Phaser.Game(config);
installViewportAndRotation(game);
