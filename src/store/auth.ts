import { create } from 'zustand';
import {
  deriveDataKey,
  exportDataKey,
  getCryptoManifest,
  importDataKey,
  verifyDataKey,
} from '../lib/crypto';

/** 会话内复用解锁密钥（关闭标签页即失效，不会落到 localStorage） */
const SESSION_KEY = 'jinyong:data-key';

export type AuthStatus = 'restoring' | 'locked' | 'unlocking' | 'unlocked';

// 密钥只放在模块作用域内存里，不进 store、不写 localStorage
let dataKey: CryptoKey | null = null;
let restorePromise: Promise<void> | null = null;

/** 数据层取密钥；未解锁时抛出，由解锁界面兜住 */
export function getDataKey(): CryptoKey {
  if (!dataKey) throw new Error('尚未解锁，请先输入访问口令');
  return dataKey;
}

interface AuthState {
  status: AuthStatus;
  error: string | null;
  /** 是否在本次会话内保持解锁（刷新后免输入） */
  remember: boolean;
  setRemember: (remember: boolean) => void;
  restore: () => Promise<void>;
  unlock: (password: string) => Promise<boolean>;
  lock: () => void;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  status: 'restoring',
  error: null,
  remember: true,
  setRemember: (remember) => set({ remember }),

  /** 刷新后尝试用 sessionStorage 里的原始密钥恢复；密钥失效则回到输入界面 */
  restore: () => {
    restorePromise ??= (async () => {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) {
        set({ status: 'locked' });
        return;
      }
      try {
        const manifest = await getCryptoManifest();
        const key = await importDataKey(raw);
        if (await verifyDataKey(key, manifest)) {
          dataKey = key;
          set({ status: 'unlocked', error: null });
          return;
        }
      } catch {
        /* 口令已更换或密文已重建，退回输入界面 */
      }
      sessionStorage.removeItem(SESSION_KEY);
      set({ status: 'locked' });
    })();
    return restorePromise;
  },

  unlock: async (password) => {
    const trimmed = password.trim();
    if (!trimmed) {
      set({ error: '请输入访问口令' });
      return false;
    }
    set({ status: 'unlocking', error: null });
    try {
      const manifest = await getCryptoManifest();
      const key = await deriveDataKey(trimmed, manifest);
      if (!(await verifyDataKey(key, manifest))) {
        set({ status: 'locked', error: '口令不正确，请重新输入' });
        return false;
      }
      dataKey = key;
      if (get().remember) {
        sessionStorage.setItem(SESSION_KEY, await exportDataKey(key));
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
      set({ status: 'unlocked', error: null });
      return true;
    } catch (error) {
      set({
        status: 'locked',
        error: error instanceof Error ? error.message : '解锁失败，请重试',
      });
      return false;
    }
  },

  lock: () => {
    dataKey = null;
    sessionStorage.removeItem(SESSION_KEY);
    set({ status: 'locked', error: null });
  },
}));
