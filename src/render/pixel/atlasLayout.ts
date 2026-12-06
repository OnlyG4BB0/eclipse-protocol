/**
 * Pure shelf packer used by SpriteForge to lay out operative animation frames
 * inside shared atlas pages (no Phaser / DOM dependency so it is unit-testable).
 */
export type AtlasRect = { x: number; y: number; w: number; h: number };
export type AtlasSize = { readonly w: number; readonly h: number };

export class ShelfPacker {
  readonly width: number;
  readonly height: number;
  readonly gutter: number;
  private cursorX: number;
  private cursorY: number;
  private shelfH = 0;

  constructor(width: number, height: number, gutter = 2) {
    this.width = width;
    this.height = height;
    this.gutter = gutter;
    this.cursorX = gutter;
    this.cursorY = gutter;
  }

  /** Vertical space consumed so far (including the open shelf). */
  get usedHeight(): number {
    return this.cursorY + this.shelfH;
  }

  /**
   * Packs every size in order, all-or-nothing: returns one rect per size, or `null`
   * (leaving the packer untouched) when the whole group does not fit in this page.
   * Keeping a group together guarantees a look never straddles two atlas pages.
   */
  packAll(sizes: readonly AtlasSize[]): AtlasRect[] | null {
    const g = this.gutter;
    let x = this.cursorX;
    let y = this.cursorY;
    let shelfH = this.shelfH;
    const out: AtlasRect[] = [];
    for (const s of sizes) {
      if (s.w + 2 * g > this.width) return null;
      if (x + s.w + g > this.width) {
        y += shelfH + g;
        x = g;
        shelfH = 0;
      }
      if (y + s.h + g > this.height) return null;
      out.push({ x, y, w: s.w, h: s.h });
      x += s.w + g;
      if (s.h > shelfH) shelfH = s.h;
    }
    this.cursorX = x;
    this.cursorY = y;
    this.shelfH = shelfH;
    return out;
  }
}
