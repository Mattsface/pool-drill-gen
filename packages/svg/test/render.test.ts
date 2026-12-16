import { describe, expect, it } from 'vitest';
import { validateDrillSchema, type Drill } from '@pool-drill-gen/schema';
import { validateDrill } from '@pool-drill-gen/core';
import { renderDrillSvg } from '../src/index.js';

// The canonical fixtures live with core and are shared, not copied. Vite
// reads them as text; the renderer itself never touches the file system.
const fixtureTexts = import.meta.glob('../../core/test/fixtures/*.pooldrill.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const fixtureNames = [
  'stop-shot-repetition',
  'three-ball-position-route',
  'ball-in-hand-kitchen',
  'any-order-potting',
  'obstacle-ball-drill',
];

function fixture(name: string): Drill {
  const text = fixtureTexts[`../../core/test/fixtures/${name}.pooldrill.json`];
  if (text === undefined) throw new Error(`fixture ${name} not found`);
  return JSON.parse(text) as Drill;
}

/** The attributes of the element with the given class inside a ball group. */
function ballGroup(svg: string, id: string): string {
  const match = svg.match(new RegExp(`<g class="ball [^"]*" data-ball-id="${id}"[^>]*>([\\s\\S]*?)</g>`));
  if (!match) throw new Error(`no ball group for ${id}`);
  return match[0];
}

function attr(element: string, name: string): string | undefined {
  return element.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
}

function elementWithClass(svg: string, className: string): string {
  const match = svg.match(new RegExp(`<[a-z]+ class="${className}"[^>]*>`));
  if (!match) throw new Error(`no element with class ${className}`);
  return match[0];
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** A shape- and semantically-valid copy of a fixture, with overrides applied by the caller. */
function variant(name: string, edit: (drill: Drill) => void): Drill {
  const drill = fixture(name);
  edit(drill);
  expect(validateDrillSchema(drill)).toBe(true);
  expect(validateDrill(drill).valid).toBe(true);
  return drill;
}

describe('renderDrillSvg', () => {
  it('produces a standalone SVG document with xmlns, viewBox and title', () => {
    const svg = renderDrillSvg(fixture('stop-shot-repetition'));
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="')).toBe(true);
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
    expect(svg).toContain('<title>Straight stop shot to the foot-left pocket</title>');
  });

  it('draws stop-shot-repetition at the canonical scale', () => {
    const svg = renderDrillSvg(fixture('stop-shot-repetition'));
    const cue = elementWithClass(ballGroup(svg, 'white'), 'ball-body');
    const object = elementWithClass(ballGroup(svg, 'target'), 'ball-body');
    expect([attr(cue, 'cx'), attr(cue, 'cy'), attr(cue, 'r')]).toEqual(['400', '300', '11.25']);
    expect([attr(object, 'cx'), attr(object, 'cy'), attr(object, 'r')]).toEqual([
      '700',
      '150',
      '11.25',
    ]);
    // Surface is 1000 × 500; rails sit outside it at a negative origin.
    const surface = elementWithClass(svg, 'surface');
    expect([attr(surface, 'x'), attr(surface, 'y')]).toEqual(['0', '0']);
    expect([attr(surface, 'width'), attr(surface, 'height')]).toEqual(['1000', '500']);
    const [minX, minY, width, height] = attr(svg, 'viewBox')!.split(' ').map(Number);
    expect(minX).toBeLessThan(0);
    expect(minY).toBeLessThan(0);
    expect(minX + width).toBeGreaterThan(1000);
    expect(minY + height).toBeGreaterThan(500);
  });

  it('matches the committed golden SVG for stop-shot-repetition', async () => {
    await expect(renderDrillSvg(fixture('stop-shot-repetition'))).toMatchFileSnapshot(
      './golden/stop-shot-repetition.svg',
    );
  });

  it('draws the six pockets at their nominal points', () => {
    const svg = renderDrillSvg(fixture('stop-shot-repetition'));
    const pockets = [...svg.matchAll(/<circle class="pocket" data-pocket="([a-z_]+)" cx="([^"]+)" cy="([^"]+)"/g)].map(
      ([, id, cx, cy]) => [id, Number(cx), Number(cy)],
    );
    expect(pockets).toEqual([
      ['head_left', 0, 0],
      ['head_right', 0, 500],
      ['side_left', 500, 0],
      ['side_right', 500, 500],
      ['foot_left', 1000, 0],
      ['foot_right', 1000, 500],
    ]);
  });

  it('draws the head string, foot spot and 18 rail diamonds', () => {
    const svg = renderDrillSvg(fixture('stop-shot-repetition'));
    const head = elementWithClass(svg, 'head-string');
    expect([attr(head, 'x1'), attr(head, 'x2'), attr(head, 'y1'), attr(head, 'y2')]).toEqual([
      '250',
      '250',
      '0',
      '500',
    ]);
    const spot = elementWithClass(svg, 'foot-spot');
    expect([attr(spot, 'cx'), attr(spot, 'cy')]).toEqual(['750', '250']);
    const diamonds = svg.match(/<g class="diamonds"[\s\S]*?<\/g>/)![0];
    expect(diamonds.match(/<path /g)).toHaveLength(18);
  });

  it.each(fixtureNames)('renders the %s fixture', (name) => {
    const drill = fixture(name);
    const svg = renderDrillSvg(drill);
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg).toContain(`<title>`);
    for (const ball of drill.balls) expect(ballGroup(svg, ball.id)).toContain('class="ball-body"');
    expect(svg.match(/<g class="ball /g)).toHaveLength(drill.balls.length);
  });

  it('draws a rect placement region with a representative ball at its midpoint', () => {
    const svg = renderDrillSvg(fixture('ball-in-hand-kitchen'));
    const group = ballGroup(svg, 'free-cue');
    const region = elementWithClass(group, 'placement-region');
    expect(region.startsWith('<rect')).toBe(true);
    expect([attr(region, 'x'), attr(region, 'y')]).toEqual(['11.3', '11.3']);
    expect([attr(region, 'width'), attr(region, 'height')]).toEqual(['238.7', '477.4']);
    const body = elementWithClass(group, 'ball-body');
    expect([attr(body, 'cx'), attr(body, 'cy')]).toEqual(['130.65', '250']);
  });

  it('draws a circle placement region with a representative ball at its centre', () => {
    const drill = variant('stop-shot-repetition', (d) => {
      d.balls[0].at = { shape: 'circle', center: { x: 0.3, y: 0.2 }, radius: 0.05 };
    });
    const group = ballGroup(renderDrillSvg(drill), 'white');
    const region = elementWithClass(group, 'placement-region');
    expect(region.startsWith('<circle')).toBe(true);
    expect([attr(region, 'cx'), attr(region, 'cy'), attr(region, 'r')]).toEqual(['300', '200', '50']);
    const body = elementWithClass(group, 'ball-body');
    expect([attr(body, 'cx'), attr(body, 'cy')]).toEqual(['300', '200']);
  });

  it('takes surface height from the playing surface, not a 2:1 assumption', () => {
    const drill = variant('stop-shot-repetition', (d) => {
      d.authoredFor.playingSurface = { lengthIn: 100, widthIn: 40 };
    });
    const svg = renderDrillSvg(drill);
    const surface = elementWithClass(svg, 'surface');
    expect([attr(surface, 'width'), attr(surface, 'height')]).toEqual(['1000', '400']);
    const [, minY, , height] = attr(svg, 'viewBox')!.split(' ').map(Number);
    expect(minY + height).toBe(400 - minY);
    expect(svg).toContain('data-pocket="foot_right" cx="1000" cy="400"');
    expect(svg).toContain('data-pocket="side_right" cx="500" cy="400"');
    const spot = elementWithClass(svg, 'foot-spot');
    expect(attr(spot, 'cy')).toBe('200');
    expect(attr(elementWithClass(svg, 'head-string'), 'y2')).toBe('400');
    // Diamonds across the width follow the surface: 100, 200, 300.
    expect(svg).toContain('d="M -30 96 ');
    expect(svg).toContain('d="M -30 296 ');
  });

  it('takes ball size from the playing surface and ball set, not the tableSize label', () => {
    const drill = variant('any-order-potting', (d) => {
      d.authoredFor.tableSize = '9ft';
    });
    // 8ft surface (88 in): r = 1.125 / 88 * 1000.
    const body = elementWithClass(ballGroup(renderDrillSvg(drill), 'white'), 'ball-body');
    expect(attr(body, 'r')).toBe('12.7841');
  });

  it('distinguishes roles by shape, not colour alone', () => {
    const svg = renderDrillSvg(fixture('obstacle-ball-drill'));
    const cue = ballGroup(svg, 'white');
    const object = ballGroup(svg, 'target-three');
    const obstacle = ballGroup(svg, 'lane-blocker');
    expect(cue).toContain('class="cue-dot"');
    expect(object).not.toContain('cue-dot');
    expect(obstacle).not.toContain('cue-dot');
    const obstacleBody = elementWithClass(obstacle, 'ball-body');
    expect(attr(obstacleBody, 'fill')).toBe('url(#obstacle-hatch)');
    expect(attr(obstacleBody, 'stroke-dasharray')).toBeDefined();
    expect(attr(elementWithClass(object, 'ball-body'), 'stroke-dasharray')).toBeUndefined();
  });

  it('shows the number, else the label, else nothing — never keyed by number', () => {
    const drill = variant('any-order-potting', (d) => {
      d.balls[1].number = 9;
      d.balls[2].number = 9;
      delete d.balls[3].number;
      d.balls[3].label = 'A';
      delete d.balls[4].number;
    });
    const svg = renderDrillSvg(drill);
    // Two balls sharing a number both render, each under its own id.
    expect(ballGroup(svg, 'left-near')).toContain('>9</text>');
    expect(ballGroup(svg, 'right-near')).toContain('>9</text>');
    expect(ballGroup(svg, 'left-far')).toContain('class="ball-label"');
    expect(ballGroup(svg, 'left-far')).toContain('>A</text>');
    expect(ballGroup(svg, 'right-far')).not.toContain('<text');
    expect(ballGroup(svg, 'white')).not.toContain('<text');
  });

  it('prefers the number when a ball has both a number and a label', () => {
    const drill = variant('stop-shot-repetition', (d) => {
      d.balls[1].label = 'target';
    });
    const group = ballGroup(renderDrillSvg(drill), 'target');
    expect(group).toContain('>1</text>');
    expect(group).not.toContain('ball-label');
  });

  it('XML-escapes the title, labels and ids', () => {
    const drill = variant('obstacle-ball-drill', (d) => {
      d.title = `Tom & Jerry's <"stop"> shot`;
      delete d.balls[2].number;
      d.balls[2].label = `<b>&"'`;
      d.balls[2].id = `a&b"<c>`;
      d.shots[0].ballId = 'target-three';
    });
    const svg = renderDrillSvg(drill);
    expect(svg).toContain(
      '<title>Tom &amp; Jerry&apos;s &lt;&quot;stop&quot;&gt; shot</title>',
    );
    expect(svg).toContain('>&lt;b&gt;&amp;&quot;&apos;</text>');
    expect(svg).toContain('data-ball-id="a&amp;b&quot;&lt;c&gt;"');
    expect(svg).not.toContain('<b>');
    expect(svg).not.toContain('Tom & Jerry');
  });

  it('is deterministic', () => {
    for (const name of fixtureNames) {
      expect(renderDrillSvg(fixture(name))).toBe(renderDrillSvg(fixture(name)));
    }
  });

  it('renders a deep-frozen drill without mutating it', () => {
    for (const name of fixtureNames) {
      const drill = fixture(name);
      const before = JSON.stringify(drill);
      const frozen = deepFreeze(fixture(name));
      expect(renderDrillSvg(frozen)).toBe(renderDrillSvg(drill));
      expect(JSON.stringify(drill)).toBe(before);
    }
  });
});
