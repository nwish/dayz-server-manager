import { describe, expect, it } from 'vitest';
import { coordinateText, eventColor, gridPositions, latLngOf } from './geometry';

describe('map geometry', () => {
  it('puts north up and east right', () => {
    expect(latLngOf(100, 200)).toEqual([200, 100]);
  });

  it('draws a grid line at every step up to the edge, not past it', () => {
    expect(gridPositions(15360, 1000)).toHaveLength(16);
    expect(gridPositions(15360, 1000).at(-1)).toBe(15000);
    expect(gridPositions(12800, 1000).at(-1)).toBe(12000);
    expect(gridPositions(2000, 1000)).toEqual([0, 1000, 2000]);
  });

  it('shows a position to the metre', () => {
    expect(coordinateText(7499.6, 6156.2)).toBe('x 7500 · z 6156');
  });

  it('colours an event by its name', () => {
    expect(eventColor('StaticHeliCrash')).toBe(eventColor('StaticHeliCrash'));
    expect(eventColor('StaticHeliCrash')).not.toBe(eventColor('StaticMilitaryConvoy'));
    expect(eventColor('')).toMatch(/^hsl\(\d+ 70% 60%\)$/);
  });
});
