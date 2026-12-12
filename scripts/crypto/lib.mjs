import { webcrypto } from 'node:crypto';

/**
 * 构建期加密（Node WebCrypto，参数与浏览器 WebCrypto 完全一致）。
 *
 * 密文文件格式：magic(5) | 版本(1) | iv(12) | AES-GCM 密文（含 128 位 tag）
 *   附加认证数据（AAD）= 该文件相对 data/ 的路径，防止密文被掉包/重命名。
 * 口令 → PBKDF2-SHA256(salt, iterations) → 32 字节密钥 → AES-256-GCM。
 */

const subtle = webcrypto.subtle;
const encoder = new TextEncoder();

export const MAGIC = 'JYENC';
export const FORMAT_VERSION = 1;
const IV_BYTES = 12;
const SALT_BYTES = 16;

/** 口令校验用明文：能解开它即视为口令正确，无需先下载正文 */
const CHECK_PLAINTEXT = 'jinyong-reader/unlock-check/v1';
const CHECK_AAD = 'crypto-check';

function toBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

export async function deriveDataKey(password, salt, iterations) {
  const material = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

/**
 * 生成一套「口令 + 盐 + 密钥」，并给出对应的公开清单（salt / 迭代次数 / 校验块）。
 * 同一进程内复用同一个 cipher，保证盐稳定、密文与清单始终配对。
 */
export async function createCipher(password, { iterations = 210000 } = {}) {
  const salt = webcrypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await deriveDataKey(password, salt, iterations);

  const checkIv = webcrypto.getRandomValues(new Uint8Array(IV_BYTES));
  const checkData = new Uint8Array(
    await subtle.encrypt(
      { name: 'AES-GCM', iv: checkIv, additionalData: encoder.encode(CHECK_AAD) },
      key,
      encoder.encode(CHECK_PLAINTEXT),
    ),
  );

  const manifest = {
    v: FORMAT_VERSION,
    cipher: 'AES-GCM',
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations,
      salt: toBase64(salt),
    },
    check: {
      iv: toBase64(checkIv),
      data: toBase64(checkData),
    },
  };

  /**
   * @param {string} relativePath 相对 data/ 的路径，同时作为 AAD
   * @param {Uint8Array} bytes 明文
   */
  async function encryptFile(relativePath, bytes) {
    const iv = webcrypto.getRandomValues(new Uint8Array(IV_BYTES));
    const ciphertext = new Uint8Array(
      await subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(relativePath) },
        key,
        bytes,
      ),
    );
    return Buffer.concat([
      Buffer.from(MAGIC, 'ascii'),
      Buffer.from([FORMAT_VERSION]),
      Buffer.from(iv),
      Buffer.from(ciphertext),
    ]);
  }

  return { manifest, encryptFile };
}
