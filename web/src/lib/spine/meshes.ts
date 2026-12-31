/** The pieces of the spine, in css pixels around their own centre: y goes down, z comes towards you. */

export interface Mesh {
  points: number[];
  normals: number[];
  index: number[];
}

/** A cut across a piece: where along it, centre x and z, half width, half depth, squareness (2 is round). */
type Cut = [along: number, x: number, z: number, rx: number, rz: number, square: number];
type Vec = [number, number, number];

const AROUND = 40;

const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec): Vec => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const swap = ([a, b, c]: Vec): Vec => [b, a, c];

/** A closed skin over the cuts, standing along y, or lying along x. */
function loft(cuts: Cut[], lying = false): Mesh {
  const mesh: Mesh = { points: [], normals: [], index: [] };
  const add = (p: Vec, n: Vec) => {
    mesh.points.push(...(lying ? swap(p) : p));
    mesh.normals.push(...(lying ? swap(n) : n));
  };
  const row = AROUND + 1;
  const last = cuts.length - 1;
  const grid = cuts.map(([along, x, z, rx, rz, square]) =>
    Array.from({ length: row }, (_, i): Vec => {
      const t = (i / AROUND) * Math.PI * 2;
      const bulge = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / square);
      return [x + bulge(Math.cos(t)) * rx, along, z + bulge(Math.sin(t)) * rz];
    }),
  );
  grid.forEach((ring, j) => {
    ring.forEach((p, i) => {
      const u = minus(ring[(i + 1) % AROUND], ring[(i + AROUND - 1) % AROUND]);
      const v = minus(grid[Math.min(last, j + 1)][i], grid[Math.max(0, j - 1)][i]);
      let n = cross(v, u);
      // The rims lean into their caps, so the edge looks rounded.
      if (j === 0 || j === last) n = [n[0] * 0.3, (j ? 1 : -1) * Math.hypot(...n), n[2] * 0.3];
      add(p, unit(n));
    });
    if (!j) return;
    for (let i = 0; i < AROUND; i++) {
      const a = (j - 1) * row + i;
      const b = j * row + i;
      mesh.index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  });
  for (const j of [0, last]) {
    const centre = mesh.points.length / 3;
    add([cuts[j][1], cuts[j][0], cuts[j][2]], [0, j ? 1 : -1, 0]);
    for (let i = 0; i < AROUND; i++) mesh.index.push(centre, j * row + i, j * row + i + 1);
  }
  return mesh;
}

/** Only a grid of (along, around): the vertex shader bends it to the length it needs. */
function strip(): Mesh {
  const mesh: Mesh = { points: [], normals: [], index: [] };
  const long = 36;
  const round = 18;
  for (let j = 0; j <= long; j++)
    for (let i = 0; i <= round; i++) {
      mesh.points.push(j / long, (i / round) * Math.PI * 2, 0);
      mesh.normals.push(0, 0, 1);
      if (!j || !i) continue;
      const a = (j - 1) * (round + 1) + i - 1;
      const b = j * (round + 1) + i - 1;
      mesh.index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return mesh;
}

export const MESHES = {
  body: loft([
    [-32, 0, 0, 17, 16, 3.2], [-31, 0, 0, 22, 20, 3.2], [-28, 0, 0, 25.5, 23, 3.2], [-19, 0, 0, 27, 24, 3.2],
    [-16, 0, 0, 26.5, 23.5, 3.2], [-15, 0, 0, 23.5, 21, 3.2], [-4, 0, 0, 20.5, 19, 3], [8, 0, 0, 20.5, 19, 3],
    [17, 0, 0, 23.5, 21, 3.2], [18, 0, 0, 26, 23, 3.2], [21, 0, 0, 26.5, 23.5, 3.2], [28, 0, 0, 25, 22.5, 3.2],
    [31, 0, 0, 21, 19, 3.2], [32, 0, 0, 16, 15, 3.2],
  ]),
  /** The blade down its back, which is the side you see. */
  blade: loft([
    [-26, 0, 19, 2, 4, 2.4], [-24, 0, 22, 6, 9, 2.4], [-12, 0, 26, 8, 13, 2.4], [4, 0, 31, 7, 13, 2.3],
    [20, 0, 37, 5.5, 10, 2.2], [34, 0, 42, 4, 6.5, 2.2], [39, 0, 43, 1.5, 2.5, 2.2],
  ]),
  /** Where a rib is held. */
  collar: loft(
    [
      [14, 0, 0, 8, 8, 3], [27, 0, 0, 8.5, 8.5, 3], [28, 0, 0, 11.5, 10.5, 3], [33, 0, 0, 11.5, 10.5, 3],
      [34.5, 0, 0, 9.5, 8.5, 3], [38, 0, 0, 7, 6, 2.6],
    ],
    true,
  ),
  /** One pixel long and wide: stretched into the cord and the rods beside it. */
  rod: loft([[-0.5, 0, 0, 1, 1, 2], [-0.499, 0, 0, 1, 1, 2], [0, 0, 0, 1, 1, 2], [0.499, 0, 0, 1, 1, 2], [0.5, 0, 0, 1, 1, 2]]),
  rib: strip(),
};
