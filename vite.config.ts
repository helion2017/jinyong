import { existsSync, mkdirSync, statSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createCipher } from './scripts/crypto/lib.mjs';
import {
  PBKDF2_ITERATIONS,
  READER_PASSWORD,
  USING_DEFAULT_PASSWORD,
} from './scripts/crypto/config.mjs';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(rootDir, 'data');
const outDir = path.resolve(rootDir, 'dist');
const outDataDir = path.join(outDir, 'data');

/** 密文后缀：dist/data/** 全部是 .enc，浏览器取到后本地解密 */
const ENC_EXT = '.enc';
const MANIFEST_NAME = 'crypto.json';

/**
 * GitHub Pages 项目站点挂在 /<repo>/ 下，部署脚本通过 VITE_BASE 传入；
 * 本地开发与相对部署保持 './'，HashRouter 下两者都能正确解析 data/ 路径。
 */
const BASE = process.env.VITE_BASE?.trim() || './';

let cipherPromise: Promise<Awaited<ReturnType<typeof createCipher>>> | null = null;

/** 同一进程内只生成一套盐/密钥，保证清单与所有密文配对 */
function getCipher() {
  cipherPromise ??= createCipher(READER_PASSWORD, { iterations: PBKDF2_ITERATIONS });
  return cipherPromise;
}

/** 只有正文、目录与搜索索引需要发布并加密，报表等中间产物不进产物目录 */
function shouldEncrypt(relativePath: string): boolean {
  if (relativePath.startsWith('reports/')) return false;
  return relativePath.endsWith('.json') || relativePath.endsWith('.json.gz');
}

async function listDataFiles(dir = dataDir, prefix = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listDataFiles(path.join(dir, entry.name), relativePath)));
    } else if (shouldEncrypt(relativePath)) {
      files.push(relativePath);
    }
  }
  return files;
}

/**
 * data/ 是本地明文（不入库），对外只暴露 AES-GCM 密文：
 * - 开发：中间件按需加密并缓存，请求路径与产物一致（/data/xxx.json.enc）；
 * - 构建：closeBundle 时把 data/ 下所有 JSON 与搜索分片加密写入 dist/data/。
 * 明文永远不会进入 dist，直接下载密文也无法还原内容。
 */
function encryptedDataAssets(): Plugin {
  const encrypted = new Map<string, Buffer>();

  async function encryptRelative(relativePath: string): Promise<Buffer | null> {
    const normalized = relativePath.replace(/\\/g, '/');
    const cached = encrypted.get(normalized);
    if (cached) return cached;

    const filePath = path.resolve(dataDir, normalized);
    if (
      !normalized ||
      !filePath.startsWith(dataDir + path.sep) ||
      !existsSync(filePath) ||
      !statSync(filePath).isFile() ||
      !shouldEncrypt(normalized)
    ) {
      return null;
    }

    const { encryptFile } = await getCipher();
    const output = Buffer.from(await encryptFile(normalized, await readFile(filePath)));
    encrypted.set(normalized, output);
    return output;
  }

  return {
    name: 'jinyong-encrypted-data',
    async configureServer(server) {
      const { manifest } = await getCipher();
      const manifestBody = JSON.stringify(manifest);

      server.middlewares.use('/data', (req, res, next) => {
        void (async () => {
          const urlPath = decodeURIComponent((req.url ?? '').split('?')[0]);

          if (urlPath === `/${MANIFEST_NAME}`) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(manifestBody);
            return;
          }

          if (!urlPath.startsWith('/') || !urlPath.endsWith(ENC_EXT)) {
            next();
            return;
          }

          const data = await encryptRelative(urlPath.slice(1, -ENC_EXT.length));
          if (!data) {
            next();
            return;
          }

          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(data);
        })().catch(next);
      });
    },
    async closeBundle() {
      if (!existsSync(dataDir)) {
        this.warn('缺少 data/ 目录，构建产物将不包含任何正文');
        return;
      }

      const { manifest } = await getCipher();
      const files = await listDataFiles();
      let cipherBytes = 0;

      for (const relativePath of files) {
        const output = await encryptRelative(relativePath);
        if (!output) continue;
        const dest = path.join(outDataDir, relativePath + ENC_EXT);
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, output);
        cipherBytes += output.length;
      }

      mkdirSync(outDataDir, { recursive: true });
      await writeFile(path.join(outDataDir, MANIFEST_NAME), JSON.stringify(manifest), 'utf8');
      // GitHub Pages 走 Jekyll 会忽略下划线开头的资源，放一个 .nojekyll 关掉
      await writeFile(path.join(outDir, '.nojekyll'), '');

      this.info(
        `口令加密完成：${files.length} 个文件 → ${(cipherBytes / 1024 / 1024).toFixed(1)} MB 密文`,
      );
      if (USING_DEFAULT_PASSWORD) {
        this.warn('当前使用 scripts/crypto/config.mjs 里的临时口令，正式发布前请修改');
      }
    },
  };
}

export default defineConfig({
  base: BASE,
  plugins: [react(), encryptedDataAssets()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 4096,
  },
});
