import { BufferGeometry, Float32BufferAttribute } from "three";

/** A point in a sign's own plane: x to the viewer's right, y up, in metres. */
export type Point = readonly [number, number];

/** Points along an ellipse, from one angle to another, in degrees anticlockwise from the right. */
function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from: number,
  to: number,
): Point[] {
  const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 22.5));
  return Array.from({ length: steps + 1 }, (_, i): Point => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
}

/** A round bowl on a stem, between two heights, reaching `right`. */
function bowl(top: number, bottom: number, right: number): Point[] {
  const ry = (top - bottom) / 2;
  const rx = Math.min(0.45, right);
  return [
    [0, top],
    ...arc(right - rx, bottom + ry, rx, ry, 90, -90),
    [0, bottom],
  ];
}

const oval = (cy: number, ry: number): Point[] => arc(0.5, cy, 0.5, ry, 0, 360);

/** Neon strokes of each character, traced from photos, in a box one wide and one high. */
const GLYPHS: Record<string, Point[][]> = {
  A: [
    [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ],
    [
      [0.18, 0.3],
      [0.82, 0.3],
    ],
  ],
  B: [
    [
      [0, 0],
      [0, 1],
    ],
    bowl(1, 0.52, 0.86),
    bowl(0.52, 0, 1),
  ],
  C: [arc(0.55, 0.5, 0.55, 0.5, 42, 318)],
  E: [
    [
      [1, 1],
      [0, 1],
      [0, 0],
      [1, 0],
    ],
    [
      [0, 0.52],
      [0.85, 0.52],
    ],
  ],
  F: [
    [
      [0, 0],
      [0, 1],
      [1, 1],
    ],
    [
      [0, 0.52],
      [0.82, 0.52],
    ],
  ],
  I: [
    [
      [0.5, 0],
      [0.5, 1],
    ],
  ],
  K: [
    [
      [0, 0],
      [0, 1],
    ],
    [
      [1, 1],
      [0, 0.4],
    ],
    [
      [0.34, 0.6],
      [1, 0],
    ],
  ],
  L: [
    [
      [0, 1],
      [0, 0],
      [1, 0],
    ],
  ],
  // Separate strokes, because a mitre pinches corners as sharp as these.
  M: [
    [
      [0, 0],
      [0.14, 1],
    ],
    [
      [0.14, 1],
      [0.5, 0.28],
    ],
    [
      [0.5, 0.28],
      [0.86, 1],
    ],
    [
      [0.86, 1],
      [1, 0],
    ],
  ],
  N: [
    [
      [0, 0],
      [0, 1],
    ],
    [
      [0, 1],
      [1, 0],
    ],
    [
      [1, 0],
      [1, 1],
    ],
  ],
  P: [
    [
      [0, 0],
      [0, 1],
    ],
    bowl(1, 0.46, 1),
  ],
  R: [
    [
      [0, 0],
      [0, 1],
    ],
    bowl(1, 0.48, 0.95),
    [
      [0.45, 0.48],
      [1, 0],
    ],
  ],
  S: [
    [
      ...arc(0.5, 0.75, 0.5, 0.25, 30, 270),
      ...arc(0.5, 0.25, 0.5, 0.25, 90, -150),
    ],
  ],
  T: [
    [
      [0, 1],
      [1, 1],
    ],
    [
      [0.5, 1],
      [0.5, 0],
    ],
  ],
  U: [[[0, 1], ...arc(0.5, 0.34, 0.5, 0.34, 180, 360), [1, 1]]],
  "0": [oval(0.5, 0.5)],
  "1": [
    [
      [0.5, 0],
      [0.5, 1],
      [0.15, 0.78],
    ],
  ],
  "2": [[...arc(0.5, 0.72, 0.5, 0.28, 180, -30), [0, 0], [1, 0]]],
  "3": [
    arc(0.48, 0.74, 0.48, 0.26, 150, -90),
    arc(0.48, 0.25, 0.52, 0.25, 90, -150),
  ],
  "4": [
    [
      [0.75, 0],
      [0.75, 1],
      [0, 0.3],
      [1, 0.3],
    ],
  ],
  "5": [
    [
      [0.95, 1],
      [0.1, 1],
      [0.05, 0.55],
      ...arc(0.48, 0.32, 0.52, 0.32, 130, -150),
    ],
  ],
  "6": [[[0.8, 1], [0.15, 0.55], ...arc(0.5, 0.3, 0.5, 0.3, 160, -200)]],
  "7": [
    [
      [0, 1],
      [1, 1],
      [0.35, 0],
    ],
  ],
  "8": [oval(0.75, 0.25), oval(0.25, 0.25)],
  "9": [[[0.2, 0], [0.85, 0.45], ...arc(0.5, 0.7, 0.5, 0.3, -20, 340)]],
};

/** The box a character fills, edge to edge, in the sign's plane. */
export interface LetterBox {
  char: string;
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** The centre lines of a character drawn with strokes of the given width, kept inside its box. */
export function glyphPaths(box: LetterBox, width: number): Point[][] {
  const glyph = GLYPHS[box.char];
  if (!glyph) throw new Error(`no strokes for "${box.char}"`);
  const half = width / 2;
  const w = Math.max(box.right - box.left - width, 0);
  const h = box.top - box.bottom - width;
  return glyph.map((path) =>
    path.map(
      ([x, y]): Point => [box.left + half + x * w, box.bottom + half + y * h],
    ),
  );
}

type Vertex = [number, number, number];

/** A solid bar with a rectangular section that follows a line. Its front faces +z. */
export function strokeGeometry(
  path: Point[],
  width: number,
  back: number,
  front: number,
): BufferGeometry {
  const half = width / 2;
  const points = path.filter((p, i) => {
    const q = path[i - 1];
    return !q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4;
  });
  const directions = points.slice(1).map((p, i): Point => {
    const q = points[i] as Point;
    const length = Math.hypot(p[0] - q[0], p[1] - q[1]);
    return [(p[0] - q[0]) / length, (p[1] - q[1]) / length];
  });
  // Square off upright and level ends, so corners between strokes close.
  const ends: [number, Point | undefined, number][] = [
    [0, directions[0], -half],
    [points.length - 1, directions.at(-1), half],
  ];
  for (const [index, d, reach] of ends) {
    const p = points[index];
    if (p && d && (Math.abs(d[0]) < 0.02 || Math.abs(d[1]) < 0.02)) {
      points[index] = [p[0] + d[0] * reach, p[1] + d[1] * reach];
    }
  }
  const sides = points.map((p, i) => {
    const a = (directions[i - 1] ?? directions[i]) as Point;
    const b = (directions[i] ?? directions[i - 1]) as Point;
    let nx = -(a[1] + b[1]);
    let ny = a[0] + b[0];
    const length = Math.hypot(nx, ny) || 1;
    nx /= length;
    ny /= length;
    // Mitre the corner, but never let a sharp one grow past twice the width.
    const reach = half / Math.max(nx * -a[1] + ny * a[0], 0.5);
    return {
      left: [p[0] + nx * reach, p[1] + ny * reach] as Point,
      right: [p[0] - nx * reach, p[1] - ny * reach] as Point,
    };
  });

  const positions: number[] = [];
  const quad = (a: Vertex, b: Vertex, c: Vertex, d: Vertex): void => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  const at = (p: Point, z: number): Vertex => [p[0], p[1], z];
  for (let i = 0; i + 1 < sides.length; i++) {
    const { left: l0, right: r0 } = sides[i] as (typeof sides)[number];
    const { left: l1, right: r1 } = sides[i + 1] as (typeof sides)[number];
    quad(at(r0, front), at(r1, front), at(l1, front), at(l0, front));
    quad(at(l0, back), at(l1, back), at(r1, back), at(r0, back));
    quad(at(l0, front), at(l1, front), at(l1, back), at(l0, back));
    quad(at(r0, back), at(r1, back), at(r1, front), at(r0, front));
  }
  const first = sides[0];
  const last = sides.at(-1);
  if (first && last) {
    const { left: l, right: r } = first;
    quad(at(l, front), at(l, back), at(r, back), at(r, front));
    const { left: m, right: s } = last;
    quad(at(s, front), at(s, back), at(m, back), at(m, front));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
