import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const THEMES = [
  { id: 'paper', name: '纸白', bg: '#fbfaf7', ink: '#23201c' },
  { id: 'sepia', name: '米黄', bg: '#f4ecd8', ink: '#3a2f22' },
  { id: 'green', name: '豆青', bg: '#e8efe7', ink: '#1f2e28' },
  { id: 'night', name: '夜黑', bg: '#14161a', ink: '#cfcac2' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

export const FONT_SIZE_MIN = 16;
export const FONT_SIZE_MAX = 30;
export const FONT_SIZE_DEFAULT = 20;

interface SettingsState {
  theme: ThemeId;
  fontSize: number;
  setTheme: (theme: ThemeId) => void;
  setFontSize: (size: number) => void;
  stepFontSize: (delta: number) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'paper',
      fontSize: FONT_SIZE_DEFAULT,
      setTheme: (theme) => set({ theme }),
      setFontSize: (size) =>
        set({ fontSize: Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(size))) }),
      stepFontSize: (delta) =>
        set((state) => ({
          fontSize: Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, state.fontSize + delta)),
        })),
    }),
    {
      name: 'jinyong:settings',
      version: 1,
      partialize: (state) => ({ theme: state.theme, fontSize: state.fontSize }),
    },
  ),
);
