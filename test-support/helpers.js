import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agents-ready-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

export function writeFiles(root, files) {
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

export function createProject(t, files) {
  const root = createTempDir(t);
  writeFiles(root, files);
  return root;
}
