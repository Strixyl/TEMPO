import { create } from "zustand";
import type { DataMode, GhostExerciseTarget, SetLog, WorkoutSession } from "../types/workout";

const ACTIVE_SESSION_KEY = "tempo_active_session_id";
const DATA_MODE_KEY = "tempo_data_mode";

function readStoredSessionId(): number | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function readStoredDataMode(): DataMode {
  try {
    const raw = window.localStorage.getItem(DATA_MODE_KEY);
    return raw === "demo" ? "demo" : "personal";
  } catch {
    return "personal";
  }
}

interface RestTimerState {
  remainingSec: number;
  totalSec: number;
  isRunning: boolean;
  endAtMs: number | null;
}

interface WorkoutStoreState {
  dataMode: DataMode;
  activeSessionId: number | null;
  activeSession: WorkoutSession | null;
  ghostTargets: GhostExerciseTarget[];
  restTimer: RestTimerState;

  setDataMode: (mode: DataMode) => void;
  setActiveSession: (session: WorkoutSession | null) => void;
  setGhostTargets: (targets: GhostExerciseTarget[]) => void;
  appendLoggedSet: (setLog: SetLog) => void;
  removeLoggedSet: (setId: number) => void;
  startRestTimer: (seconds: number) => void;
  adjustRestTimer: (deltaSec: number) => void;
  tickRestTimer: () => void;
  resetRestTimer: () => void;
}

export const useWorkoutStore = create<WorkoutStoreState>((set) => ({
  dataMode: readStoredDataMode(),
  activeSessionId: readStoredSessionId(),
  activeSession: null,
  ghostTargets: [],
  restTimer: {
    remainingSec: 0,
    totalSec: 0,
    isRunning: false,
    endAtMs: null,
  },

  setDataMode: (mode) => {
    try {
      window.localStorage.setItem(DATA_MODE_KEY, mode);
    } catch {
      // Ignore storage failures in private browsing
    }
    set({ dataMode: mode });
  },

  setActiveSession: (session) => {
    try {
      if (session) {
        window.localStorage.setItem(ACTIVE_SESSION_KEY, String(session.id));
      } else {
        window.localStorage.removeItem(ACTIVE_SESSION_KEY);
      }
    } catch {
      // Ignore storage failures
    }
    set({
      activeSessionId: session ? session.id : null,
      activeSession: session,
      ghostTargets: session ? [] : [],
    });
  },

  setGhostTargets: (targets) => set({ ghostTargets: targets }),

  appendLoggedSet: (setLog) =>
    set((state) => {
      if (!state.activeSession) return state;
      return {
        activeSession: {
          ...state.activeSession,
          sets: [...state.activeSession.sets, setLog],
        },
      };
    }),

  removeLoggedSet: (setId) =>
    set((state) => {
      if (!state.activeSession) return state;
      return {
        activeSession: {
          ...state.activeSession,
          sets: state.activeSession.sets.filter((s) => s.id !== setId),
        },
      };
    }),

  startRestTimer: (seconds) => {
    const safeSec = Math.max(5, Math.round(seconds));
    set({
      restTimer: {
        remainingSec: safeSec,
        totalSec: safeSec,
        isRunning: true,
        endAtMs: Date.now() + safeSec * 1000,
      },
    });
  },

  adjustRestTimer: (deltaSec) =>
    set((state) => {
      const nextRem = Math.max(0, state.restTimer.remainingSec + deltaSec);
      const nextTotal = Math.max(state.restTimer.totalSec, nextRem);
      return {
        restTimer: {
          remainingSec: nextRem,
          totalSec: nextTotal,
          isRunning: nextRem > 0,
          endAtMs: nextRem > 0 ? Date.now() + nextRem * 1000 : null,
        },
      };
    }),

  tickRestTimer: () =>
    set((state) => {
      if (!state.restTimer.isRunning || state.restTimer.endAtMs === null) {
        return state;
      }
      const remainingSec = Math.max(0, Math.ceil((state.restTimer.endAtMs - Date.now()) / 1000));
      if (remainingSec <= 0) {
        return {
          restTimer: {
            ...state.restTimer,
            remainingSec: 0,
            isRunning: false,
            endAtMs: null,
          },
        };
      }
      if (remainingSec === state.restTimer.remainingSec) {
        return state;
      }
      return {
        restTimer: {
          ...state.restTimer,
          remainingSec,
        },
      };
    }),

  resetRestTimer: () =>
    set({
      restTimer: { remainingSec: 0, totalSec: 0, isRunning: false, endAtMs: null },
    }),
}));
