import { pointInRoom } from './plan-geometry';
import { vectorizePlan } from './plan-vectorizer';

/** A tiny software canvas, so plans can be drawn without a browser. */
class Sheet {
  readonly px: Uint8ClampedArray;
  constructor(readonly w: number, readonly h: number, paper = 255) {
    this.px = new Uint8ClampedArray(w * h * 4).fill(paper);
    for (let i = 3; i < this.px.length; i += 4) this.px[i] = 255;
  }
  rect(x0: number, y0: number, x1: number, y1: number, c = 20) {
    for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) {
      const i = (y * this.w + x) * 4;
      this.px[i] = this.px[i + 1] = this.px[i + 2] = c;
    }
    return this;
  }
  /** A rectangle or disc in colour. */
  paint(x0: number, y0: number, x1: number, y1: number, [r, g, b]: number[], round = false) {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (round && ((x - cx) / (x1 - cx)) ** 2 + ((y - cy) / (y1 - cy)) ** 2 > 1) continue;
      const i = (y * this.w + x) * 4;
      this.px[i] = r; this.px[i + 1] = g; this.px[i + 2] = b;
    }
    return this;
  }
  line(x0: number, y0: number, x1: number, y1: number, t: number, c = 20) {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) * 2;
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n;
      this.rect(x - t / 2, y - t / 2, x + t / 2, y + t / 2, c);
    }
    return this;
  }
  swing(cx: number, cy: number, r: number, from: number) {
    for (let a = 0; a <= 90; a += 0.3) {
      const q = ((from + a) * Math.PI) / 180;
      this.rect(cx + Math.cos(q) * r - 1, cy + Math.sin(q) * r - 1, cx + Math.cos(q) * r + 1, cy + Math.sin(q) * r + 1, 60);
    }
    return this;
  }
  invert() { for (let i = 0; i < this.px.length; i++) if (i % 4 !== 3) this.px[i] = 255 - this.px[i]; return this; }
}

/** 600 x 400 house in a 800 x 600 sheet: two rooms on the left, one on the right. */
function solidPlan() {
  const s = new Sheet(800, 600);
  s.rect(100, 100, 300, 112).rect(400, 100, 700, 112)         // top wall with a window gap
    .rect(300, 100, 400, 102).rect(300, 105, 400, 107).rect(300, 110, 400, 112) // glass lines
    .rect(100, 488, 700, 500).rect(100, 100, 112, 500).rect(688, 100, 700, 500)
    .rect(396, 112, 404, 200).rect(396, 250, 404, 488)        // partition with a door gap
    .rect(112, 296, 220, 304).rect(270, 296, 396, 304)        // cross wall with a door gap
    .swing(400, 250, 50, 270).swing(220, 300, 50, 0);
  // lettering and a dimension line, which are not walls
  for (let i = 0; i < 6; i++) s.rect(180 + i * 18, 190, 184 + i * 18, 206).rect(180 + i * 18, 190, 192 + i * 18, 194);
  s.rect(100, 550, 700, 551);
  return s;
}

/** A furnished colour plan inside a grey site boundary, with a garden, parked cars and painted windows. */
function colourPlan() {
  const s = new Sheet(800, 800), wood = [232, 215, 186], tile = [196, 198, 200], glass = [130, 205, 210];
  s.rect(0, 0, 800, 18, 92).rect(0, 782, 800, 800, 92).rect(0, 0, 10, 800, 92).rect(790, 0, 800, 800, 92); // boundary wall
  for (let k = 40; k < 800; k += 40) s.rect(10, k, 250, k + 1, 170).rect(k, 18, k + 1, 90, 170);               // paving
  s.paint(12, 300, 250, 520, [205, 232, 180]);                                                              // lawn
  for (const x of [40, 145]) s.paint(x, 560, x + 75, 760, [30, 42, 120], true).paint(x + 15, 610, x + 60, 640, [150, 235, 245]); // cars
  s.paint(250, 100, 780, 700, wood).paint(646, 100, 780, 386, tile);
  const wall = (x0: number, y0: number, x1: number, y1: number) => s.rect(x0, y0, x1, y1, 8);
  wall(250, 100, 780, 112); wall(250, 688, 780, 700); wall(250, 100, 262, 700); wall(768, 100, 780, 700);
  wall(262, 380, 780, 392); wall(500, 392, 512, 688); wall(640, 112, 652, 380);
  s.paint(320, 100, 400, 112, glass).paint(680, 100, 740, 112, glass).paint(250, 180, 262, 300, glass).paint(768, 480, 780, 580, glass).paint(320, 688, 400, 700, glass);
  // doors: gaps in the walls, each with its swing
  s.paint(430, 380, 480, 392, wood).swing(430, 392, 50, 0).paint(640, 300, 652, 350, wood).swing(640, 300, 50, 90).paint(560, 380, 610, 392, wood).swing(560, 392, 50, 0).paint(560, 688, 610, 700, wood).swing(560, 688, 50, 270);
  // furniture: beds, a sofa, a rug and dark plants
  s.paint(290, 420, 400, 540, [150, 125, 105]).rect(290, 420, 400, 423, 60).rect(290, 537, 400, 540, 60).rect(290, 420, 293, 540, 60).rect(397, 420, 400, 540, 60);
  s.rect(560, 460, 700, 510, 150).rect(560, 460, 700, 463, 70).rect(560, 460, 563, 510, 70);
  s.paint(290, 130, 330, 170, [25, 60, 20], true).paint(700, 600, 745, 645, [30, 30, 28], true).paint(20, 320, 60, 360, [40, 45, 40], true);
  return s;
}

describe('vectorizePlan', () => {
  const check = (s: Sheet) => {
    const p = vectorizePlan(s.px, s.w, s.h);
    const at = (x: number, y: number) => {
      const nx = (x / s.w - p.crop.x) / p.crop.width, nz = (y / s.h - p.crop.y) / p.crop.height;
      return p.rooms.findIndex(r => pointInRoom(r, nx, nz));
    };
    return { p, spots: [at(200, 250), at(200, 400), at(550, 300)] };
  };

  it('turns a drawing with doors, a window and lettering into separate rooms', () => {
    const { p, spots } = check(solidPlan());
    expect(p.rooms.length).toBe(3);
    expect(new Set(spots).size).toBe(3);
    expect(spots).not.toContain(-1);
    expect(p.openings.filter(o => o.kind === 'door').length).toBe(2);
    expect(p.openings.filter(o => o.kind === 'window').length).toBe(1);
    expect(p.walls.length).toBeLessThanOrEqual(9);
  });

  it('takes the scale from the door widths and crops the margins', () => {
    const { p } = check(solidPlan());
    expect(p.scaledFromDoors).toBe(true);
    expect(p.widthFt).toBeGreaterThan(32); // 600 px at 50 px per 2.9 ft door = 35 ft, plus a small margin
    expect(p.widthFt).toBeLessThan(40);
    expect(p.crop.width).toBeLessThan(0.85);
  });

  it('reads light lines on a dark sheet', () => {
    const { p } = check(solidPlan().invert());
    expect(p.rooms.length).toBe(3);
  });

  it('reads walls drawn as two parallel lines', () => {
    const s = new Sheet(800, 600);
    const hollow = (x0: number, y0: number, x1: number, y1: number) =>
      s.rect(x0, y0, x1, y0 + 2).rect(x0, y1 - 2, x1, y1).rect(x0, y0, x0 + 2, y1).rect(x1 - 2, y0, x1, y1);
    hollow(100, 100, 700, 112); hollow(100, 488, 700, 500); hollow(100, 100, 112, 500); hollow(688, 100, 700, 500);
    hollow(396, 112, 408, 250); hollow(396, 300, 408, 488);
    const { p, spots } = check(s);
    expect(p.rooms.length).toBe(2);
    expect(spots[0]).not.toBe(spots[2]);
  });

  it('follows slanted walls', () => {
    const s = new Sheet(800, 600);
    s.rect(100, 100, 500, 112).rect(100, 488, 700, 500).rect(100, 100, 112, 500).rect(688, 290, 700, 500).line(494, 106, 694, 296, 12);
    const { p } = check(s);
    expect(p.rooms.length).toBe(1);
    expect(p.walls.some(w => Math.abs(w.x2 - w.x1) > 0.15 && Math.abs(w.z2 - w.z1) > 0.15)).toBe(true);
  });

  it('reads only the house from a furnished colour plan with a garden and cars', () => {
    const s = colourPlan(), p = vectorizePlan(s.px, s.w, s.h);
    expect(p.rooms.length).toBe(4);
    expect(p.rooms.filter(r => r.kind === 'bath').length).toBe(1); // the tiled one
    expect(p.crop.x).toBeGreaterThan(0.25); // garden and cars are left out
    expect(p.crop.y).toBeGreaterThan(0.08);
    expect(p.openings.filter(o => o.kind === 'window').length).toBe(5);
    expect(p.openings.filter(o => o.kind === 'door').length).toBe(4);
    expect(p.walls.length).toBeLessThanOrEqual(22);
  });

  it('finds nothing on a blank sheet', () => {
    const s = new Sheet(300, 200);
    expect(vectorizePlan(s.px, s.w, s.h).walls).toEqual([]);
  });
});
