import Phaser from 'phaser';
import { GameSession } from '../../net/session';
import { ensureSharedWorldTextures } from '../pixel/SpriteForge';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  create(): void {
    ensureSharedWorldTextures(this);

    // Auto-join room if opened via shareable ?room=XXXXX URL!
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam && roomParam.trim().length >= 4) {
      // Clean URL query without reloading so refreshes don't re-trigger stale codes
      window.history.replaceState({}, '', window.location.pathname);
      GameSession.joinOnlineRoom(roomParam)
        .then(() => {
          this.scene.start('LobbyScene');
        })
        .catch(() => {
          this.scene.start('MenuScene', { joinError: `Impossibile entrare nella stanza ${roomParam.toUpperCase()}.` });
        });
      return;
    }

    this.scene.start('MenuScene');
  }
}
