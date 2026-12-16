// M1.14 F4: isRegion, the ADR-0008 placement guard, through the public
// entry point.
//
// A placement is a region exactly when it has `shape`. The generated Point
// type carries an index signature, so a CircleRegion is structurally
// assignable to Point; the runtime guard is what tells them apart.
import { describe, expect, it } from 'vitest';
import type { CircleRegion, Point, RectRegion } from '@pool-drill-gen/schema';
import { isRegion } from '../src/index.js';

describe('isRegion', () => {
  it('is false for a point', () => {
    const point: Point = { x: 0.25, y: 0.25 };
    expect(isRegion(point)).toBe(false);
  });

  it('is true for a circle region', () => {
    const circle: CircleRegion = { shape: 'circle', center: { x: 0.25, y: 0.25 }, radius: 0.05 };
    expect(isRegion(circle)).toBe(true);
  });

  it('is true for a rect region', () => {
    const rect: RectRegion = { shape: 'rect', min: { x: 0.1, y: 0.1 }, max: { x: 0.3, y: 0.4 } };
    expect(isRegion(rect)).toBe(true);
  });
});
