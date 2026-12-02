import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { releaseChanges } from './changelog.cjs';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const tag = `v${version}`;
if (process.argv[2] === 'check-tag') {
  if (process.env.GITHUB_REF !== `refs/tags/${tag}`)
    throw new Error(`Release must run from tag ${tag}, matching package.json`);
  releaseChanges(await readFile('CHANGELOG.md', 'utf8'), version);
  console.log(`Version tag verified: ${tag}`);
} else if (process.argv[2] === 'prepare') {
  const changes = releaseChanges(await readFile('CHANGELOG.md', 'utf8'), version);
  const expected = [
    `agreement-agent-${version}-win-x64-setup.exe`,
    `agreement-agent-${version}-win-x64-portable.exe`,
    ...['arm64', 'x64'].flatMap((arch) =>
      ['dmg', 'zip'].map((ext) => `agreement-agent-${version}-mac-${arch}.${ext}`),
    ),
  ].sort();
  const actual = (await readdir('release-assets')).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error('Installers are missing, duplicated or unexpected; refusing partial release');
  const sums = [];
  for (const name of expected) {
    const file = `release-assets/${name}`;
    if (!(await stat(file)).size) throw new Error(`Empty installer: ${name}`);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    sums.push(`${hash.digest('hex')}  ${name}`);
  }
  await writeFile('release-assets/SHA256SUMS.txt', sums.join('\n') + '\n');
  const signing =
    process.env.AGREEMENT_SIGN_MAC === 'true'
      ? 'Mac 安装包已启用 Developer ID 签名和 Apple 公证。'
      : 'Mac 安装包使用本地签名，未经 Apple 公证，首次打开可能被系统拦截。';
  await writeFile(
    'release-notes.md',
    `Agreent ${tag} 测试版\n\n## 本版更新\n\n${changes}\n\n## 安装与使用\n\n` +
      `- Windows x64：setup.exe 是安装版，portable.exe 是便携版。\n` +
      `- Apple Silicon Mac：选择 mac-arm64.dmg；Intel Mac：选择 mac-x64.dmg。ZIP 为同架构备选分发。\n` +
      `- ${signing}\n` +
      `- Windows 包未配置代码签名，可能显示 SmartScreen 提醒。\n` +
      `- 首次使用需自行配置支持工具调用的模型服务、模型名和密钥；不附带模型额度。\n` +
      `- 文件／文本／链接审查不需要辅助功能或录屏权限。窗口读取与操作需要辅助功能，截图需要“录屏与系统录音”中的屏幕权限；应用不录音、不请求麦克风。系统权限须用户手动确认，安装不会自动授权。\n` +
      `- 材料会发送到你配置的模型服务。退出前请保存会话归档，之后可导入继续审查。\n` +
      `\n附件 SHA256SUMS.txt 可用于核对下载文件。\n`,
  );
} else {
  throw new Error('Usage: node scripts/release/release-artifacts.mjs check-tag|prepare');
}
