/**
 * 一键部署到 GitHub Pages。
 *
 * 做法：本地构建（含 AES-GCM 加密 data/），把 dist/ 内容推到 gh-pages 分支，
 * 再由 GitHub Pages 发布。明文 data/ 只留在本机，仓库里只有源码与密文产物。
 *
 * 用法：
 *   npm run deploy                      # 自动识别 origin 仓库，构建 + 部署
 *   npm run deploy -- --skip-build      # 复用现有 dist（不重新构建）
 *   npm run deploy -- --repo owner/name # 指定仓库，不依赖 origin
 *
 * 前置条件：gh CLI 已登录（gh auth status），且已对目标仓库有推送权限。
 */

import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);

function argValue(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}

const skipBuild = args.includes('--skip-build');

function run(command, commandArgs, options = {}) {
  return execFileSync(command, commandArgs, {
    cwd: ROOT,
    stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
    ...options,
  });
}

/** 从 origin 或 gh 推断 owner/repo */
function resolveRepo() {
  const explicit = argValue('--repo');
  if (explicit) return explicit.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');

  try {
    const url = run('git', ['remote', 'get-url', 'origin'], { capture: true }).trim();
    const match = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/i);
    if (match) return match[1];
  } catch {
    /* 还没有 remote，继续尝试 gh */
  }

  try {
    const slug = run('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'], {
      capture: true,
    }).trim();
    if (slug) return slug;
  } catch {
    /* fallthrough */
  }

  throw new Error('无法确定 GitHub 仓库，请先 git remote add origin，或用 --repo owner/name 指定');
}

async function build(repoName) {
  console.log(`\n[1/4] 构建（base=/${repoName}/）…`);
  run('npm', ['run', 'build'], {
    shell: process.platform === 'win32',
    env: { ...process.env, VITE_BASE: `/${repoName}/` },
  });
}

async function prepareDist() {
  console.log('\n[2/4] 准备产物…');
  if (!existsSync(path.join(DIST, 'index.html'))) {
    throw new Error('dist 不存在或不完整，请先 npm run build');
  }
  // GitHub Pages 默认跑 Jekyll，加 .nojekyll 关掉，避免下划线开头的资源被忽略
  await writeFile(path.join(DIST, '.nojekyll'), '');
  const entries = await readdir(DIST);
  console.log(`  dist 顶层：${entries.join(', ')}`);
}

async function pushGhPages(repo, repoName) {
  console.log('\n[3/4] 推送到 gh-pages 分支…');
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'jinyong-gh-pages-'));
  try {
    await cp(DIST, tempDir, { recursive: true });
    const git = (gitArgs) => run('git', gitArgs, { cwd: tempDir });
    git(['init', '-q', '-b', 'gh-pages']);
    git(['add', '-A']);
    git(['-c', 'user.name=deploy-bot', '-c', 'user.email=deploy-bot@users.noreply.github.com', 'commit', '-q', '-m', `deploy: ${new Date().toISOString()}`]);
    try {
      git(['push', '--force', `https://github.com/${repo}.git`, 'HEAD:refs/heads/gh-pages']);
    } catch {
      throw new Error(
        'git push 失败：请先执行 `gh auth setup-git` 配置凭据，或确认当前账号对该仓库有推送权限',
      );
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
  console.log(`  已推送 ${repo}#gh-pages`);
  return repoName;
}

function ghApi(apiArgs) {
  try {
    return run('gh', ['api', ...apiArgs], { capture: true }).trim();
  } catch (error) {
    return String(error.stderr ?? error.message);
  }
}

function enablePages(repo) {
  console.log('\n[4/4] 检查 GitHub Pages 设置…');
  const existing = ghApi(['repos/' + repo + '/pages']);
  const configured = existing.includes('"html_url"');
  const sourceArgs = [
    'repos/' + repo + '/pages',
    '-f',
    'source[branch]=gh-pages',
    '-f',
    'source[path]=/',
  ];
  if (configured) {
    console.log('  Pages 已启用，更新分支设置：', ghApi(['--method', 'PUT', ...sourceArgs]).slice(0, 120));
  } else {
    const created = ghApi(['--method', 'POST', ...sourceArgs]);
    console.log('  已启用 Pages：', created.slice(0, 160));
  }
}

async function main() {
  const repo = resolveRepo();
  const repoName = repo.split('/')[1];
  console.log(`仓库：${repo}`);
  console.log(`口令来源：READER_PASSWORD 环境变量，未设置时用 scripts/crypto/config.mjs 的临时口令`);

  if (!skipBuild) await build(repoName);
  await prepareDist();
  await pushGhPages(repo, repoName);
  enablePages(repo);

  const url = `https://${repo.split('/')[0]}.github.io/${repoName}/`;
  console.log(`\n完成。访问地址（首次发布需等 Pages 构建 1-2 分钟）：\n  ${url}\n`);
  console.log('提示：Pages 构建状态可用 `gh api repos/' + repo + '/pages/builds/latest --jq .status` 查看');
}

main().catch((error) => {
  console.error(`\n部署失败：${error.message}`);
  process.exitCode = 1;
});
