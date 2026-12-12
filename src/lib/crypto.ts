/**
 * 浏览器端解密层。
 *
 * 与服务端（scripts/crypto/lib.mjs）保持一致：
 *   口令 → PBKDF2-SHA256(salt, iterations) → AES-256-GCM 密钥
 *   密文文件：magic(5) | 版本(1) | iv(12) | 密文（含 tag），AAD = 文件相对 data/ 的路径
 *
 * 密钥只在内存中保存（可选放入 sessionStorage 供同标签页刷新复用），
 * 明文只存在于当前会话的内存/IndexedDB 中，任何密文被单独下载都无法还原内容。
 */

const DATA_BASE = `${import.meta.env.BASE_URL}data/`;
const MAGIC = 'JYENC';
const FORMAT_VERSION = 1;
const HEADER_BYTES = 5 + 1 + 12;
const CHECK_AAD = 'crypto-check';

export interface CryptoManifest {
  v: number;
  cipher: 'AES-GCM';
  kdf: {
    name: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    salt: string;
  };
  check: {
    iv: string;
    data: string;
  };
}

let manifestPromise: Promise<CryptoManifest> | null = null;

export function getCryptoManifest(): Promise<CryptoManifest> {
  manifestPromise ??= fetch(`${DATA_BASE}crypto.json`, { cache: 'no-store' }).then(async (response) => {
    if (!response.ok) throw new Error(`加密配置加载失败（${response.status}）`);
    return (await response.json()) as CryptoManifest;
  });
  manifestPromise.catch(() => {
    manifestPromise = null;
  });
  return manifestPromise;
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export async function deriveDataKey(
  password: string,
  manifest: CryptoManifest,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: base64ToBytes(manifest.kdf.salt),
      iterations: manifest.kdf.iterations,
      hash: manifest.kdf.hash,
    },
    material,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

export async function exportDataKey(key: CryptoKey): Promise<string> {
  return bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

export async function importDataKey(raw: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    base64ToBytes(raw),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

/** 用清单里的校验块验证密钥（即验证口令）是否正确 */
export async function verifyDataKey(key: CryptoKey, manifest: CryptoManifest): Promise<boolean> {
  try {
    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: base64ToBytes(manifest.check.iv),
        additionalData: new TextEncoder().encode(CHECK_AAD),
      },
      key,
      base64ToBytes(manifest.check.data),
    );
    return true;
  } catch {
    return false;
  }
}

/** 解密单个密文文件；relativePath 必须与构建时一致（作为 AAD 绑定） */
export async function decryptFileBytes(
  key: CryptoKey,
  relativePath: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  if (bytes.length <= HEADER_BYTES) throw new Error('密文文件不完整');
  const magic = new TextDecoder().decode(bytes.subarray(0, 5));
  if (magic !== MAGIC) {
    throw new Error('数据不是可识别的密文，可能被缓存或代理改写过，请刷新重试');
  }
  if (bytes[5] !== FORMAT_VERSION) throw new Error('密文格式版本不匹配，请重新构建站点');
  const iv = bytes.subarray(6, HEADER_BYTES);
  const ciphertext = bytes.subarray(HEADER_BYTES);
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: new TextEncoder().encode(relativePath),
    },
    key,
    ciphertext,
  );
  return new Uint8Array(plain);
}

async function fetchEncryptedBytes(
  relativePath: string,
  key: CryptoKey,
): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(`${DATA_BASE}${relativePath}.enc`, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`数据加载失败（${response.status}）：${relativePath}`);
  return decryptFileBytes(key, relativePath, new Uint8Array(await response.arrayBuffer()));
}

export async function fetchEncryptedJson<T>(relativePath: string, key: CryptoKey): Promise<T> {
  const bytes = await fetchEncryptedBytes(relativePath, key);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

/** 搜索分片是 gzip 后再加密的，解密后需要自行解压 */
export async function fetchEncryptedGzipJson<T>(relativePath: string, key: CryptoKey): Promise<T> {
  const bytes = await fetchEncryptedBytes(relativePath, key);
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    throw new Error('搜索索引格式不正确，请重新构建站点');
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持解压正文索引');
  }
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return (await new Response(stream).json()) as T;
}
