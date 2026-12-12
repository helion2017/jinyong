/**
 * 站点访问口令配置（构建期用它加密 data/ 下的全部正文与搜索分片）。
 *
 * 修改口令的两种方式：
 *   1. 直接改下面的 DEFAULT_PASSWORD（临时口令，正式发布前务必换掉）；
 *   2. 构建时用环境变量覆盖，不把真实口令写进仓库：
 *        PowerShell:  $env:READER_PASSWORD = '你的新口令'; npm run build
 *
 * 换口令后必须重新构建并重新部署：旧密文只能用旧口令解开，两者不兼容。
 */

/** 临时口令，部署前请替换 */
export const DEFAULT_PASSWORD = 'tingyu-2026';

/** PBKDF2-SHA256 迭代次数（浏览器端解锁时同样按这个值派生密钥） */
export const PBKDF2_ITERATIONS = 210000;

const fromEnv = (process.env.READER_PASSWORD ?? '').trim();

export const READER_PASSWORD = fromEnv || DEFAULT_PASSWORD;

/** 是否仍在用仓库里的临时口令，构建时用来提示 */
export const USING_DEFAULT_PASSWORD = !fromEnv;
