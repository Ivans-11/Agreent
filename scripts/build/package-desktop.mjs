// Build on the target OS/CPU. Release upload is handled by GitHub Actions, never here.
import { build } from 'electron-builder';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const { build: config } = JSON.parse(await readFile('package.json', 'utf8'));
const signed = process.platform === 'darwin' && process.env.AGREEMENT_SIGN_MAC === 'true';
if (signed) {
  for (const key of [
    'CSC_LINK',
    'CSC_KEY_PASSWORD',
    'APPLE_ID',
    'APPLE_APP_SPECIFIC_PASSWORD',
    'APPLE_TEAM_ID',
  ]) {
    if (!process.env[key]) throw new Error(`Signed macOS release requires ${key}`);
  }
  delete config.mac.identity;
  config.mac.hardenedRuntime = true;
  config.mac.notarize = true;
  config.forceCodeSigning = true;
} else {
  // Actions supplies empty strings for absent secrets. electron-builder treats
  // CSC_LINK="" as a certificate path, so unsigned builds must omit it entirely.
  delete process.env.CSC_LINK;
  delete process.env.CSC_KEY_PASSWORD;
  process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  config.mac.notarize = false;
}
// Use a complete config file so a removed ad-hoc identity cannot be merged back
// from package.json by electron-builder's inline override handling.
await mkdir('build', { recursive: true });
await writeFile('build/desktop-package.json', JSON.stringify(config, null, 2));
await build({ config: 'build/desktop-package.json', publish: 'never' });
