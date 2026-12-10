import { afterEach, vi } from "vitest";
import { cleanup, configure } from "@testing-library/react";

// findBy* / waitFor default to 1 s; with 30+ files running in parallel a
// busy machine can exceed that. Only the waiting limit changes.
configure({ asyncUtilTimeout: 3000 });

afterEach(() => {
  cleanup();
  try {
    window.localStorage.clear();
    window.sessionStorage.clear();
  } catch {
    /* ignore */
  }
  vi.restoreAllMocks();
});
