// The canonical drill renderer: landscape, head end on the left, viewed
// from above (docs/coordinates.md §8.5).
//
// One uniform scale maps normalized coordinates to SVG user space:
//
//   svgX = x * SCALE
//   svgY = y * SCALE
//
// Both axes share the factor, so angles are preserved (ADR-0004), and the
// mapping has no flip because the handedness of docs/coordinates.md §2 puts
// the y = 0 (left) rail at the top of this view. The playing surface
// occupies [0, SCALE] × [0, surfaceRatio * SCALE]; the rails are drawn
// outside it and the viewBox origin is negative, so a ball's coordinates
// never need an offset.
//
// The output is a string, never a DOM node (CLAUDE.md, code boundaries).
// Rendering reads the drill and nothing else: no clock, no randomness, no
// platform API, so equal drills always produce byte-identical SVG.
import type { Ball, Drill, Placement, Point } from '@pool-drill-gen/schema';
import { ballRadius, fromDiamonds, isRegion, surfaceRatio } from '@pool-drill-gen/core';

/** SVG user units per unit of normalized coordinate — that is, per table length. */
const SCALE = 1000;

/**
 * Rail width in SVG user units. Presentation only: the format does not
 * model rails (docs/coordinates.md §9), so this is a fixed drawing choice
 * rather than a table dimension.
 */
const RAIL = 60;

/**
 * Pocket drawing radius as a multiple of ball radius. Format 0.x has no
 * pocket mouth width (docs/coordinates.md §5); a mouth of about two ball
 * diameters reads correctly, and tying it to the ball keeps pockets the
 * same physical size whatever the table length.
 */
const POCKET_RADIUS_IN_BALL_RADII = 2;

/**
 * Nominal pocket points (docs/coordinates.md §5), as fractions of the
 * surface: `x` of the length, `y` of the width. Keyed by table-intrinsic
 * identifier (ADR-0002).
 */
const POCKETS = [
  { id: 'head_left', x: 0, y: 0 },
  { id: 'head_right', x: 0, y: 1 },
  { id: 'side_left', x: 1 / 2, y: 0 },
  { id: 'side_right', x: 1 / 2, y: 1 },
  { id: 'foot_left', x: 1, y: 0 },
  { id: 'foot_right', x: 1, y: 1 },
] as const;

/** Head string and foot spot, in normalized x (docs/coordinates.md §6). */
const HEAD_STRING_X = 0.25;
const FOOT_SPOT_X = 0.75;

const COLORS = {
  rail: '#5a3a22',
  railEdge: '#3b2514',
  cloth: '#2f7d4a',
  pocket: '#111111',
  diamond: '#efe6cf',
  marking: '#e8f2ea',
  ballEdge: '#1a1a1a',
  cue: '#fbfbf7',
  object: '#e3a21a',
  obstacle: '#8d8d8d',
  numberDisc: '#ffffff',
  text: '#111111',
  region: '#fbfbf7',
};

/**
 * Render a drill as a standalone SVG document string.
 *
 * The drill is assumed to have passed both schema validation
 * (`validateDrillSchema`) and `validateDrill()`. Nothing is re-validated
 * here: a drill that fails either may render incorrectly or throw.
 *
 * Geometry comes only from `authoredFor.playingSurface` and
 * `authoredFor.ballSet`; the nominal `tableSize` label is never read
 * (ADR-0005). Ball `number` and `label` are display text only — balls are
 * identified by `id` (ADR-0003). The drill is not mutated.
 */
export function renderDrillSvg(drill: Drill): string {
  const surface = drill.authoredFor.playingSurface;
  const width = SCALE;
  const height = surfaceRatio(surface) * SCALE;
  const r = ballRadius(surface, drill.authoredFor.ballSet) * SCALE;

  const viewBox = [-RAIL, -RAIL, width + 2 * RAIL, height + 2 * RAIL].map(num).join(' ');
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img">`,
    `<title>${escapeXml(drill.title)}</title>`,
    defs(r),
    table(drill, width, height, r),
    `<g class="balls">`,
    ...drill.balls.map((ball) => renderBall(ball, r)),
    `</g>`,
    `</svg>`,
  ];
  return parts.join('\n') + '\n';
}

function defs(r: number): string {
  // Obstacle balls are hatched as well as grey, so role never depends on
  // colour alone. Pattern spacing scales with the ball.
  const step = num(r / 2);
  return [
    `<defs>`,
    `<pattern id="obstacle-hatch" patternUnits="userSpaceOnUse" width="${step}" height="${step}" patternTransform="rotate(45)">`,
    `<rect width="${step}" height="${step}" fill="${COLORS.obstacle}"/>`,
    `<line x1="0" y1="0" x2="0" y2="${step}" stroke="${COLORS.ballEdge}" stroke-width="${num(r / 6)}"/>`,
    `</pattern>`,
    `</defs>`,
  ].join('\n');
}

function table(drill: Drill, width: number, height: number, r: number): string {
  const surface = drill.authoredFor.playingSurface;
  const out: string[] = [`<g class="table">`];

  // Rails: one frame covering the whole viewBox; the cloth is drawn over it.
  out.push(
    `<rect class="rails" x="${num(-RAIL)}" y="${num(-RAIL)}" width="${num(width + 2 * RAIL)}" height="${num(height + 2 * RAIL)}" fill="${COLORS.rail}" stroke="${COLORS.railEdge}" stroke-width="2"/>`,
  );
  out.push(
    `<rect class="surface" x="0" y="0" width="${num(width)}" height="${num(height)}" fill="${COLORS.cloth}"/>`,
  );

  // Diamonds sit on the rail midline: 7 interior marks per long rail with
  // the side pocket taking the middle one, 3 per short rail
  // (docs/coordinates.md §7). Positions come from fromDiamonds so the
  // across-width spacing follows the surface ratio.
  const mid = RAIL / 2;
  out.push(`<g class="diamonds" fill="${COLORS.diamond}">`);
  for (let dx = 1; dx < 8; dx++) {
    if (dx === 4) continue;
    const x = fromDiamonds({ dx, dy: 0 }, surface).x * SCALE;
    out.push(diamond(x, -mid), diamond(x, height + mid));
  }
  for (let dy = 1; dy < 4; dy++) {
    const y = fromDiamonds({ dx: 0, dy }, surface).y * SCALE;
    out.push(diamond(-mid, y), diamond(width + mid, y));
  }
  out.push(`</g>`);

  // Markings: head string across the table, foot spot on the long string.
  out.push(
    `<line class="head-string" x1="${num(HEAD_STRING_X * SCALE)}" y1="0" x2="${num(HEAD_STRING_X * SCALE)}" y2="${num(height)}" stroke="${COLORS.marking}" stroke-opacity="0.6" stroke-width="1.5" stroke-dasharray="6 6"/>`,
  );
  out.push(
    `<circle class="foot-spot" cx="${num(FOOT_SPOT_X * SCALE)}" cy="${num(height / 2)}" r="3" fill="${COLORS.marking}" fill-opacity="0.8"/>`,
  );

  // Pockets at their nominal points, drawn over rails and cloth.
  const pr = num(r * POCKET_RADIUS_IN_BALL_RADII);
  for (const pocket of POCKETS) {
    out.push(
      `<circle class="pocket" data-pocket="${pocket.id}" cx="${num(pocket.x * width)}" cy="${num(pocket.y * height)}" r="${pr}" fill="${COLORS.pocket}"/>`,
    );
  }

  out.push(`</g>`);
  return out.join('\n');
}

function diamond(x: number, y: number): string {
  const s = 4;
  return `<path d="M ${num(x)} ${num(y - s)} L ${num(x + s)} ${num(y)} L ${num(x)} ${num(y + s)} L ${num(x - s)} ${num(y)} Z"/>`;
}

function renderBall(ball: Ball, r: number): string {
  const at = representativePoint(ball.at);
  const cx = num(at.x * SCALE);
  const cy = num(at.y * SCALE);
  const out: string[] = [
    `<g class="ball ball-${ball.role}" data-ball-id="${escapeXml(ball.id)}" data-role="${escapeXml(ball.role)}">`,
  ];

  if (isRegion(ball.at)) out.push(regionOutline(ball.at));

  // Role is encoded in shape as well as colour (CLAUDE.md, M2.1):
  //   cue      — white, solid edge, a dark centre dot
  //   object   — solid colour, solid edge
  //   obstacle — grey with diagonal hatching and a dashed edge
  const body = `class="ball-body" cx="${cx}" cy="${cy}" r="${num(r)}" stroke="${COLORS.ballEdge}" stroke-width="${num(r / 8)}"`;
  if (ball.role === 'cue') {
    out.push(`<circle ${body} fill="${COLORS.cue}"/>`);
    out.push(`<circle class="cue-dot" cx="${cx}" cy="${cy}" r="${num(r / 5)}" fill="${COLORS.ballEdge}"/>`);
  } else if (ball.role === 'obstacle') {
    out.push(
      `<circle ${body} fill="url(#obstacle-hatch)" stroke-dasharray="${num(r / 3)} ${num(r / 4)}"/>`,
    );
  } else {
    out.push(`<circle ${body} fill="${COLORS.object}"/>`);
  }

  // Display text: number, else label, else nothing (ADR-0003). A number sits
  // on a white disc inside the ball, as on a real ball. A label may be
  // longer than a ball is wide, so it is captioned beneath the ball.
  if (ball.number !== undefined) {
    out.push(`<circle class="number-disc" cx="${cx}" cy="${cy}" r="${num(r * 0.62)}" fill="${COLORS.numberDisc}"/>`);
    out.push(
      `<text class="ball-number" x="${cx}" y="${cy}" font-family="sans-serif" font-size="${num(r * 0.95)}" font-weight="bold" text-anchor="middle" dominant-baseline="central" fill="${COLORS.text}">${escapeXml(String(ball.number))}</text>`,
    );
  } else if (ball.label !== undefined && ball.label !== '') {
    out.push(
      `<text class="ball-label" x="${cx}" y="${num(at.y * SCALE + r * 1.3)}" font-family="sans-serif" font-size="${num(r * 1.1)}" text-anchor="middle" dominant-baseline="hanging" fill="${COLORS.marking}">${escapeXml(ball.label)}</text>`,
    );
  }

  out.push(`</g>`);
  return out.join('\n');
}

/**
 * Where to draw a placement's ball: the point itself, the centre of a
 * circle region, or the midpoint of a rect region (ADR-0008).
 */
function representativePoint(at: Placement): Point {
  if (!isRegion(at)) return at;
  if (at.shape === 'circle') return at.center;
  return { x: (at.min.x + at.max.x) / 2, y: (at.min.y + at.max.y) / 2 };
}

function regionOutline(region: Exclude<Placement, Point>): string {
  const style = `fill="${COLORS.region}" fill-opacity="0.12" stroke="${COLORS.region}" stroke-opacity="0.85" stroke-width="2" stroke-dasharray="8 5"`;
  if (region.shape === 'circle') {
    return `<circle class="placement-region" cx="${num(region.center.x * SCALE)}" cy="${num(region.center.y * SCALE)}" r="${num(region.radius * SCALE)}" ${style}/>`;
  }
  const x = region.min.x * SCALE;
  const y = region.min.y * SCALE;
  return `<rect class="placement-region" x="${num(x)}" y="${num(y)}" width="${num(region.max.x * SCALE - x)}" height="${num(region.max.y * SCALE - y)}" ${style}/>`;
}

/**
 * A coordinate as SVG text: at most 4 decimal places in user units, with no
 * float noise and no negative zero, so output is stable across runtimes.
 */
function num(value: number): string {
  const rounded = Math.round(value * 10000) / 10000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/** Escape text for use in XML character data and double-quoted attributes. */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
