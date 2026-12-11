import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const artifacts = join(root, 'artifacts');
mkdirSync(artifacts, { recursive: true });
const staging = mkdtempSync(join(artifacts, 'npm-'));
try {
    // A fresh publish directory keeps fingerprints from previous builds out of the archive.
    execFileSync('dotnet', ['publish', 'src/Imaging.Wasm.csproj', '-c', 'Release',
        '-p:ContinuousIntegrationBuild=true', '-p:IncludeRuntimeNotices=true', '-o', staging], { cwd: root, stdio: 'inherit' });
    const site = join(staging, 'wwwroot');
    const payload = join(staging, 'dist');
    mkdirSync(payload);
    for (const name of ['imaging.js', 'imaging-worker.js', 'probe-worker.js']) {
        cpSync(join(site, name), join(payload, name));
    }
    cpSync(join(site, '_framework'), join(payload, '_framework'), {
        recursive: true,
        filter: path => !path.endsWith('.gz') && !path.endsWith('.br'),
    });
    cpSync(join(staging, 'runtime-notices'), join(payload, 'runtime-notices'), { recursive: true });
    const dist = join(root, 'dist');
    rmSync(dist, { recursive: true, force: true });
    renameSync(payload, dist);
} finally {
    rmSync(staging, { recursive: true, force: true });
}
