import { extractWallsFromGrid } from './floor-plan-parser';

describe('extractWallsFromGrid', () => {
  it('extracts horizontal and vertical walls from a grid and merges adjacent bands', () => {
    const cols = 30;
    const rows = 30;
    const grid = new Uint8Array(cols * rows);

    // Horizontal top wall (rows 2..3, cols 2..27)
    for (let r = 2; r <= 3; r++) {
      for (let c = 2; c <= 27; c++) grid[r * cols + c] = 1;
    }

    // Vertical left wall (rows 4..26, cols 2..3)
    for (let r = 4; r <= 26; r++) {
      for (let c = 2; c <= 3; c++) grid[r * cols + c] = 1;
    }

    const walls = extractWallsFromGrid(grid, cols, rows);
    expect(walls.length).toBe(2);
    const horiz = walls.find(w => Math.abs(w.z1 - w.z2) < 0.01);
    const vert = walls.find(w => Math.abs(w.x1 - w.x2) < 0.01);
    expect(horiz).toBeDefined();
    expect(vert).toBeDefined();
    expect(horiz!.x2 - horiz!.x1).toBeGreaterThan(0.8);
    expect(vert!.z2 - vert!.z1).toBeGreaterThan(0.7);
  });

  it('ignores tiny specks below minimum wall length', () => {
    const cols = 40;
    const rows = 40;
    const grid = new Uint8Array(cols * rows);
    grid[5 * cols + 5] = 1;
    grid[5 * cols + 6] = 1;
    expect(extractWallsFromGrid(grid, cols, rows).length).toBe(0);
  });
});
