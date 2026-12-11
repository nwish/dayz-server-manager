import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PBO_VERSION = 0x56657273;
const SOURCE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../mod/DZMBridge');
const DEFAULT_OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../mod/bundle');

function pboHeader(name, method, originalSize, dataSize) {
  const nameBytes = Buffer.from(name, 'latin1');
  const header = Buffer.alloc(nameBytes.length + 1 + 20);
  nameBytes.copy(header);
  header.writeUInt32LE(method >>> 0, nameBytes.length + 1);
  header.writeUInt32LE(originalSize >>> 0, nameBytes.length + 5);
  header.writeUInt32LE(0, nameBytes.length + 9);
  header.writeUInt32LE(0, nameBytes.length + 13);
  header.writeUInt32LE(dataSize >>> 0, nameBytes.length + 17);
  return header;
}

function sourceFiles(root) {
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.isFile()) {
        files.push(path);
      } else {
        throw new Error(`Unsupported source entry: ${path}`);
      }
    }
  };
  visit(root);
  files.sort((a, b) => {
    const left = relative(root, a).replaceAll('\\', '/');
    const right = relative(root, b).replaceAll('\\', '/');
    return left < right ? -1 : left > right ? 1 : 0;
  });
  return files;
}

function makePbo(root) {
  const files = sourceFiles(join(root, 'src'));
  const contents = files.map((path) => readFileSync(path));
  const names = files.map((path) => relative(join(root, 'src'), path).replaceAll('\\', '/').replaceAll('/', '\\'));
  const parts = [pboHeader('', PBO_VERSION, 0, 0), Buffer.from('prefix\0DZMBridge\0\0', 'latin1')];

  for (let i = 0; i < names.length; i++) {
    parts.push(pboHeader(names[i], 0, 0, contents[i].length));
  }
  parts.push(pboHeader('', 0, 0, 0));
  parts.push(...contents);

  const withoutHash = Buffer.concat(parts);
  return Buffer.concat([withoutHash, Buffer.from([0]), createHash('sha1').update(withoutHash).digest()]);
}

/** Build the DZMBridge mod into outDir and return its generated paths. */
export function buildMod({ outDir = DEFAULT_OUT_DIR } = {}) {
  const destination = resolve(outDir);
  mkdirSync(join(destination, 'addons'), { recursive: true });
  const pboPath = join(destination, 'addons', 'dzmbridge.pbo');
  const modPath = join(destination, 'mod.cpp');
  writeFileSync(pboPath, makePbo(SOURCE_DIR));
  copyFileSync(join(SOURCE_DIR, 'mod.cpp'), modPath);
  return { outDir: destination, pboPath, modPath };
}

const invokedPath = process.argv[1] && resolve(process.argv[1]);
if (invokedPath === fileURLToPath(import.meta.url)) {
  buildMod();
}
