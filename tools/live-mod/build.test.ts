import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { readPbo } from '../expansion-settings/pbo.mjs';
import { buildMod } from './build.mjs';

describe('DZMBridge mod bundle', () => {
  it('builds deterministic, readable PBO bytes with a valid SHA-1 trailer', () => {
    const root = mkdtempSync(join(tmpdir(), 'dzmbridge-'));
    try {
      const first = buildMod({ outDir: join(root, 'first') });
      const second = buildMod({ outDir: join(root, 'second') });
      const firstPbo = readFileSync(first.pboPath);
      const secondPbo = readFileSync(second.pboPath);

      expect(firstPbo).toEqual(secondPbo);
      expect(firstPbo.length).toBeGreaterThan(21);
      const digestInput = firstPbo.subarray(0, -20);
      expect(firstPbo.subarray(-20)).toEqual(createHash('sha1').update(digestInput).digest());
      expect(digestInput.at(-1)).toBe(0);

      const pbo = readPbo(first.pboPath);
      expect(pbo.properties.prefix).toBe('DZMBridge');
      expect(pbo.entries.map((entry) => entry.name)).toEqual([
        'config.cpp',
        'scripts/5_Mission/DZMBridge/DZMBridge.c',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
