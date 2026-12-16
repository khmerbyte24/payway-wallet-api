import { describe, expect, it } from 'vitest';
import { cambodianDay, cambodianHour, splitIntoWindows } from './days.js';

describe('Cambodian days', () => {
  it('starts a day at 17:00 UTC', () => {
    expect(cambodianDay(new Date('2026-12-15T16:59:59Z'))).toBe('2026-12-15');
    expect(cambodianDay(new Date('2026-12-15T17:00:00Z'))).toBe('2026-12-16');
    expect(cambodianDay(new Date('2026-12-31T17:00:00Z'), -1)).toBe('2026-12-31');
    expect(cambodianHour(new Date('2026-12-15T17:30:00Z'))).toBe(0);
  });

  it('covers every day once, in windows of at most 3 days', () => {
    expect(splitIntoWindows('2026-03-02', 5)).toEqual([
      { from: '2026-02-26', to: '2026-02-28' },
      { from: '2026-03-01', to: '2026-03-02' },
    ]);
  });
});
