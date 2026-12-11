import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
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
      const digestInput = firstPbo.subarray(0, -21);
      expect(firstPbo.subarray(-20)).toEqual(createHash('sha1').update(digestInput).digest());
      expect(firstPbo.at(-21)).toBe(0);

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

  it('names the build after the sources: the name goes into the mod and next to it, and any change to the sources is a new build', () => {
    const root = mkdtempSync(join(tmpdir(), 'dzmbridge-'));
    try {
      const sources = join(root, 'sources');
      cpSync(fileURLToPath(new URL('../../mod/DZMBridge', import.meta.url)), sources, { recursive: true });
      const first = buildMod({ outDir: join(root, 'first'), sourceDir: sources });
      expect(first.build).toMatch(/^[0-9a-f]{12}$/);
      expect(readFileSync(first.versionPath, 'utf8')).toBe(`${first.build}\n`);

      const script = readPbo(first.pboPath).entries.find((entry) => entry.name.endsWith('.c'))!.data.toString('utf8');
      expect(script).toContain(`"${first.build}"`);
      expect(script).not.toContain('@BUILD@');

      const file = join(sources, 'src/scripts/5_Mission/DZMBridge/DZMBridge.c');
      const original = readFileSync(file, 'utf8');
      writeFileSync(file, `${original}\n// changed\n`);
      expect(buildMod({ outDir: join(root, 'second'), sourceDir: sources }).build).not.toBe(first.build);

      // A mod that cannot name its build would never match the manager's.
      writeFileSync(file, original.replace('@BUILD@', 'none'));
      expect(() => buildMod({ outDir: join(root, 'third'), sourceDir: sources })).toThrow('@BUILD@');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
