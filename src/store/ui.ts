import { create } from 'zustand';

interface UiState {
  searchOpen: boolean;
  marksOpen: boolean;
  helpOpen: boolean;
  openSearch: () => void;
  closeSearch: () => void;
  toggleSearch: () => void;
  openMarks: () => void;
  closeMarks: () => void;
  toggleMarks: () => void;
  openHelp: () => void;
  closeHelp: () => void;
  toggleHelp: () => void;
  closeAll: () => void;
}

export const useUiStore = create<UiState>()((set) => ({
  searchOpen: false,
  marksOpen: false,
  helpOpen: false,
  openSearch: () => set({ searchOpen: true, marksOpen: false, helpOpen: false }),
  closeSearch: () => set({ searchOpen: false }),
  toggleSearch: () => set((state) => ({ searchOpen: !state.searchOpen, marksOpen: false, helpOpen: false })),
  openMarks: () => set({ marksOpen: true, searchOpen: false, helpOpen: false }),
  closeMarks: () => set({ marksOpen: false }),
  toggleMarks: () => set((state) => ({ marksOpen: !state.marksOpen, searchOpen: false, helpOpen: false })),
  openHelp: () => set({ helpOpen: true, searchOpen: false, marksOpen: false }),
  closeHelp: () => set({ helpOpen: false }),
  toggleHelp: () => set((state) => ({ helpOpen: !state.helpOpen, searchOpen: false, marksOpen: false })),
  closeAll: () => set({ searchOpen: false, marksOpen: false, helpOpen: false }),
}));
