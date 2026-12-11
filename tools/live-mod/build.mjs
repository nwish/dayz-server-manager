import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PBO_VERSION = 0x56657273;
const SOURCE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../mod/DZMBridge');
const DEFAULT_OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../mod/bundle');
/** Where the sources hold the build of the mod: it is replaced by the build's name, which the mod reports in its file. */
const PLACEHOLDER = '@BUILD@';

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

/**
 * The files of the mod as they go into the PBO, with the name of the build in place of the
 * placeholder: a short hash of the sources, so that any change to the mod is a new build and nobody
 * has to remember to count up. The manager compares it with what the running mod reports.
 */
function readSources(root) {
  const files = sourceFiles(join(root, 'src'));
  const raw = files.map((path) => readFileSync(path));
  const names = files.map((path) => relative(join(root, 'src'), path).replaceAll('\\', '/').replaceAll('/', '\\'));
  const hash = createHash('sha256');
  names.forEach((name, i) => hash.update(name).update('\0').update(raw[i]).update('\0'));
  const build = hash.digest('hex').slice(0, 12);

  let stamps = 0;
  const contents = raw.map((bytes) => {
    const text = bytes.toString('utf8');
    const found = text.split(PLACEHOLDER).length - 1;
    stamps += found;
    return found === 0 ? bytes : Buffer.from(text.replaceAll(PLACEHOLDER, build), 'utf8');
  });
  if (stamps !== 1) throw new Error(`Expected ${PLACEHOLDER} once in the sources of the mod, found it ${stamps} times`);
  return { names, contents, build };
}

function makePbo({ names, contents }) {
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
export function buildMod({ outDir = DEFAULT_OUT_DIR, sourceDir = SOURCE_DIR } = {}) {
  const destination = resolve(outDir);
  mkdirSync(join(destination, 'addons'), { recursive: true });
  const pboPath = join(destination, 'addons', 'dzmbridge.pbo');
  const modPath = join(destination, 'mod.cpp');
  const versionPath = join(destination, 'version.txt');
  const sources = readSources(sourceDir);
  writeFileSync(pboPath, makePbo(sources));
  copyFileSync(join(sourceDir, 'mod.cpp'), modPath);
  // What the manager compares with the build the running mod reports.
  writeFileSync(versionPath, `${sources.build}\n`);
  return { outDir: destination, pboPath, modPath, versionPath, build: sources.build };
}

const invokedPath = process.argv[1] && resolve(process.argv[1]);
if (invokedPath === fileURLToPath(import.meta.url)) {
  buildMod();
}
