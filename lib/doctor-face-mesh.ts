import * as THREE from 'three';
import type { EyeContours, FaceRig, MouthContours, Point } from './doctor-face-rig';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Monotone cubic (PCHIP) through the traced points: smooth contours without overshoot */
function curve(points: readonly Point[]): (x: number) => number {
  const n = points.length;
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangent = points.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (x) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (x > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0];
    const t = (x - points[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * points[i][1] +
      (t3 - 2 * t2 + t) * h * tangent[i] +
      (3 * t2 - 2 * t3) * points[i + 1][1] +
      (t3 - t2) * h * tangent[i + 1]
    );
  };
}

function gridIndex(columns: number, rows: number, rowOffset = 0): number[] {
  const index: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = (r + rowOffset) * columns + c;
      const b = a + columns;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return index;
}

const dynamicAttribute = (count: number, size: number) =>
  new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);

const CHEEK = 10;
const LIPS = 48;
const COLUMNS = CHEEK * 2 + LIPS + 1;
/** Sub-rows between neighbouring contours */
const STEPS = 4;

// Contour order from top to bottom
const NOSE = 0;
const UPPER_OUTER = 1;
const UPPER_INNER = 2;
const LOWER_INNER = 3;
const LOWER_OUTER = 4;
const CHIN_FOLD = 5;
const JAW = 6;
const NECK = 7;
const RAILS = 8;

/** How strongly each contour follows lip rounding */
const ROUND_FOLLOW = [0, 0.85, 1, 1, 0.9, 0.4, 0.08, 0];

/** The top and bottom contours never move, so the rig meets the base portrait without a seam */
const isBorder = (rail: number) => rail === NOSE || rail === NECK;

interface Rails {
  x: Float32Array;
  y: Float32Array[];
}

/** Sample all contours of one photo at matching columns: cheek | corner..corner | cheek */
function buildRails(rig: FaceRig, m: MouthContours, jawRest: (x: number) => number): Rails {
  const x = new Float32Array(COLUMNS);
  const y = Array.from({ length: RAILS }, () => new Float32Array(COLUMNS));
  const [lx, ly] = m.leftCorner;
  const [rx, ry] = m.rightCorner;
  const lip = (points: Point[]) => curve([m.leftCorner, ...points, m.rightCorner]);
  const lips = [lip(m.upperOuter), lip(m.upperInner), lip(m.lowerInner), lip(m.lowerOuter)];
  const chinFold = curve(m.chinFold);
  const jaw = curve(m.jaw);
  const restLeft = curve([[rig.rigLeft, rig.closed.leftCorner[1]], m.leftCorner]);
  const restRight = curve([m.rightCorner, [rig.rigRight, rig.closed.rightCorner[1]]]);

  for (let c = 0; c < COLUMNS; c++) {
    const inLips = c >= CHEEK && c <= CHEEK + LIPS;
    let px: number;
    if (c < CHEEK) px = lerp(rig.rigLeft, lx, c / CHEEK);
    else if (inLips) px = lerp(lx, rx, (c - CHEEK) / LIPS);
    else px = lerp(rx, rig.rigRight, (c - CHEEK - LIPS) / CHEEK);
    x[c] = px;

    const cheekY = px < lx ? restLeft(px) : px > rx ? restRight(px) : lerp(ly, ry, 0.5);
    y[NOSE][c] = rig.noseY;
    for (let i = 0; i < 4; i++) y[UPPER_OUTER + i][c] = inLips ? lips[i](px) : cheekY;
    y[CHIN_FOLD][c] = Math.max(chinFold(px), y[LOWER_OUTER][c] + 1);
    y[JAW][c] = Math.max(jaw(px), y[CHIN_FOLD][c] + 1);
    y[NECK][c] = Math.max(jawRest(px) + rig.neckDrop, y[JAW][c] + 1);
  }
  return { x, y };
}

/** Lips, cheeks, jaw and the inside of the mouth */
export class MouthRig {
  readonly skin = new THREE.BufferGeometry();
  readonly interior = new THREE.BufferGeometry();

  private readonly closed: Rails;
  private readonly open: Rails;
  private readonly teeth: Float32Array;
  private readonly target: Rails;
  private readonly rows: { rail: number; t: number }[] = [];

  constructor(private readonly rig: FaceRig) {
    const jawRest = curve(rig.closed.jaw);
    this.closed = buildRails(rig, rig.closed, jawRest);
    this.open = buildRails(rig, rig.open, jawRest);
    this.open.y[NECK] = this.closed.y[NECK];
    const teeth = curve([rig.open.leftCorner, ...rig.open.teeth, rig.open.rightCorner]);
    this.teeth = Float32Array.from({ length: LIPS + 1 }, (_, i) => teeth(this.open.x[CHEEK + i]));
    this.target = {
      x: new Float32Array(COLUMNS * RAILS),
      y: Array.from({ length: RAILS }, () => new Float32Array(COLUMNS)),
    };

    // The skin has a gap between the inner lip contours, where the interior shows through
    for (const [from, to] of [[NOSE, UPPER_INNER], [LOWER_INNER, NECK]]) {
      for (let rail = from; rail < to; rail++) {
        for (let s = 0; s < STEPS; s++) this.rows.push({ rail, t: s / STEPS });
      }
      this.rows.push({ rail: to, t: 0 });
    }
    const upperRows = (UPPER_INNER - NOSE) * STEPS + 1;
    const count = this.rows.length * COLUMNS;

    const uvFor = (rails: Rails) => {
      const xAt = (rail: number, c: number) => (isBorder(rail) ? this.closed : rails).x[c];
      const uv = new Float32Array(count * 2);
      this.rows.forEach(({ rail, t }, r) => {
        for (let c = 0; c < COLUMNS; c++) {
          const i = (r * COLUMNS + c) * 2;
          uv[i] = t ? lerp(xAt(rail, c), xAt(rail + 1, c), t) : xAt(rail, c);
          uv[i + 1] = t ? lerp(rails.y[rail][c], rails.y[rail + 1][c], t) : rails.y[rail][c];
        }
      });
      return new THREE.BufferAttribute(uv, 2);
    };
    // Fade the speaking photo out toward the static border so the rig has no visible edge
    const mask = new Float32Array(count);
    this.rows.forEach(({ rail, t }, r) => {
      const depth = rail + t;
      const vertical = smoothstep(0, 0.8, depth) * smoothstep(0, 0.8, NECK - depth);
      for (let c = 0; c < COLUMNS; c++) {
        const edge = Math.min(c, COLUMNS - 1 - c) / CHEEK;
        mask[r * COLUMNS + c] = vertical * smoothstep(0, 0.8, edge);
      }
    });

    this.skin.setAttribute('position', dynamicAttribute(count, 3));
    this.skin.setAttribute('uvClosed', uvFor(this.closed));
    this.skin.setAttribute('uvOpen', uvFor(this.open));
    this.skin.setAttribute('aShade', new THREE.BufferAttribute(mask, 1));
    this.skin.setIndex([
      ...gridIndex(COLUMNS, upperRows),
      ...gridIndex(COLUMNS, this.rows.length - upperRows, upperRows),
    ]);

    const inner = (LIPS + 1) * 6;
    this.interior.setAttribute('position', dynamicAttribute(inner, 3));
    this.interior.setAttribute('uvOpen', dynamicAttribute(inner, 2));
    this.interior.setAttribute('aShade', dynamicAttribute(inner, 1));
    this.interior.setIndex([...gridIndex(LIPS + 1, 3), ...gridIndex(LIPS + 1, 3, 3)]);
  }

  /** Shape the mouth; returns how much of the speaking photo to blend into the skin */
  update(openness: number, rounding: number): number {
    const { closed, open, target, rig } = this;
    const round = Math.max(0, rounding);
    const spread = Math.max(0, -rounding);
    // Slight over-travel on loud open vowels; rounded sounds keep a small aperture
    const a = clamp(openness, 0, 1) * 1.12 * (1 - 0.25 * round);
    const narrow = 1 - 0.27 * round + 0.035 * spread;
    const u = rig.unit;

    const cl = CHEEK;
    const cr = CHEEK + LIPS;
    const centerX = lerp((closed.x[cl] + closed.x[cr]) / 2, (open.x[cl] + open.x[cr]) / 2, a);
    const cornerY = lerp(
      (closed.y[UPPER_INNER][cl] + closed.y[UPPER_INNER][cr]) / 2,
      (open.y[UPPER_INNER][cl] + open.y[UPPER_INNER][cr]) / 2,
      a
    );

    for (let rail = 0; rail < RAILS; rail++) {
      const follow = ROUND_FOLLOW[rail];
      const isLip = rail >= UPPER_OUTER && rail <= LOWER_OUTER;
      for (let c = 0; c < COLUMNS; c++) {
        const cheek = c < cl ? c / CHEEK : c > cr ? (COLUMNS - 1 - c) / CHEEK : 1;
        const s = clamp((c - cl) / LIPS, 0, 1);
        const arch = Math.sin(Math.PI * s);
        const baseX = isBorder(rail) ? closed.x[c] : lerp(closed.x[c], open.x[c], a);
        let y = lerp(closed.y[rail][c], open.y[rail][c], a);

        // Pull the lips toward the middle; cheeks take up the slack out to the static border
        const cornerX = c < cl ? lerp(closed.x[cl], open.x[cl], a) : c > cr ? lerp(closed.x[cr], open.x[cr], a) : baseX;
        const x = baseX + (cornerX - centerX) * (narrow - 1) * follow * cheek * cheek;

        if (isLip) {
          // Rounding relaxes the smile and pushes the lips forward (fuller outline)
          const cornerLift = c < cl ? closed.y[rail][cl] : c > cr ? closed.y[rail][cr] : 0;
          const smile = cornerLift
            ? cornerLift - cornerY
            : lerp(closed.y[UPPER_INNER][cl], closed.y[UPPER_INNER][cr], s) - cornerY;
          y -= smile * 0.45 * round * cheek;
          y += (1 - arch) * 1.6 * u * round * cheek;
          if (rail === UPPER_OUTER) y -= 1.8 * u * round * arch;
          if (rail === LOWER_OUTER) y += 2.4 * u * round * arch;
        }
        target.x[rail * COLUMNS + c] = x;
        target.y[rail][c] = y;
      }
    }

    const position = this.skin.attributes.position as THREE.BufferAttribute;
    this.rows.forEach(({ rail, t }, r) => {
      for (let c = 0; c < COLUMNS; c++) {
        const i = rail * COLUMNS + c;
        position.setXY(
          r * COLUMNS + c,
          t ? lerp(target.x[i], target.x[i + COLUMNS], t) : target.x[i],
          t ? lerp(target.y[rail][c], target.y[rail + 1][c], t) : target.y[rail][c]
        );
      }
    });
    position.needsUpdate = true;

    this.updateInterior(round);
    return smoothstep(0.02, 0.45, a);
  }

  /**
   * Upper teeth are fixed to the skull and the lips uncover them; lower teeth ride with the jaw and
   * slide up behind the upper teeth as the mouth closes.
   */
  private updateInterior(round: number) {
    const { open, target, teeth, interior, rig } = this;
    const position = interior.attributes.position as THREE.BufferAttribute;
    const uv = interior.attributes.uvOpen as THREE.BufferAttribute;
    const shade = interior.attributes.aShade as THREE.BufferAttribute;
    const n = LIPS + 1;
    const left = open.x[CHEEK];
    const width = open.x[CHEEK + LIPS] - left;
    const sample = (values: Float32Array, at: number, offset: number) => {
      const i = Math.min(LIPS - 1, Math.floor(at));
      return lerp(values[offset + i], values[offset + i + 1], at - i);
    };

    for (let c = 0; c < n; c++) {
      const col = CHEEK + c;
      const x = target.x[UPPER_INNER * COLUMNS + col];
      const top = target.y[UPPER_INNER][col];
      const bottom = Math.max(top, target.y[LOWER_INNER][col]);

      const at = clamp((x - left) / width, 0, 1) * LIPS;
      const photoTop = sample(open.y[UPPER_INNER], at, CHEEK);
      const photoTeeth = sample(teeth, at, 0);
      const photoBottom = sample(open.y[LOWER_INNER], at, CHEEK);
      const photoX = left + (at / LIPS) * width;

      const seam = clamp(photoTeeth, top, bottom);
      const upperTop = clamp(top, photoTop + 0.6 * rig.unit, photoTeeth);
      const upperSeam = clamp(seam, upperTop, photoTeeth);
      const lowerSeam = clamp(photoBottom - (bottom - seam), photoTeeth, photoBottom);

      const gap = (bottom - top) / rig.unit;
      // Barely parted or pushed-forward lips keep the teeth in shadow
      const light = lerp(0.18, 1, smoothstep(0.3, 9, gap)) * (1 - 0.5 * round);
      const strip: [number, number, number][] = [
        [top, upperTop, light * 0.62],
        [Math.min(seam, top + 3 * rig.unit), Math.min(upperSeam, upperTop + 3 * rig.unit), light],
        [seam, upperSeam, light],
        [seam, lowerSeam, light * 0.8],
        [lerp(seam, bottom, 0.5), lerp(lowerSeam, photoBottom, 0.5), light * 0.92],
        [bottom, photoBottom, light * 0.9],
      ];
      strip.forEach(([y, v, l], r) => {
        position.setXY(r * n + c, x, y);
        uv.setXY(r * n + c, photoX, v);
        shade.setX(r * n + c, l);
      });
    }
    position.needsUpdate = true;
    uv.needsUpdate = true;
    shade.needsUpdate = true;
  }
}

const LID_COLUMNS = 25;

/** Upper eyelid: stretches the lid skin down and carries the real lashes with it */
export class BlinkMesh {
  readonly geometry = new THREE.BufferGeometry();
  private readonly rest: Float32Array;
  private readonly travel: Float32Array;

  constructor(eye: EyeContours) {
    const upper = curve(eye.upperLash);
    const lower = curve(eye.lowerLash);
    const x0 = eye.upperLash[0][0];
    const x1 = eye.upperLash[eye.upperLash.length - 1][0];
    const uv = new Float32Array(LID_COLUMNS * 3 * 2);
    this.travel = new Float32Array(LID_COLUMNS);
    for (let c = 0; c < LID_COLUMNS; c++) {
      const s = c / (LID_COLUMNS - 1);
      const x = lerp(x0, x1, s);
      const lash = upper(x);
      const taper = Math.min(1, Math.sin(Math.PI * s) * 2.5);
      const rows = [
        lash - eye.lidHeight * taper,
        lash - eye.lashThickness * 0.5 * taper,
        lash + eye.lashThickness * 0.5 * taper,
      ];
      rows.forEach((y, r) => uv.set([x, y], (r * LID_COLUMNS + c) * 2));
      this.travel[c] = Math.max(0, lower(x) - lash);
    }
    this.rest = uv;
    this.geometry.setAttribute('position', dynamicAttribute(LID_COLUMNS * 3, 3));
    this.geometry.setAttribute('uvClosed', new THREE.BufferAttribute(uv, 2));
    this.geometry.setIndex(gridIndex(LID_COLUMNS, 3));
    this.update(0);
  }

  /** 0 = open, 1 = shut */
  update(amount: number) {
    const position = this.geometry.attributes.position as THREE.BufferAttribute;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < LID_COLUMNS; c++) {
        const i = r * LID_COLUMNS + c;
        position.setXY(
          i,
          this.rest[i * 2],
          this.rest[i * 2 + 1] + (r === 0 ? 0 : this.travel[c] * amount)
        );
      }
    }
    position.needsUpdate = true;
  }
}
