import { vi } from "vitest";

const jar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers(),
}));

/** Import this file first in a route test. Swap jars to act as two visitors. */
export const cookieJar = {
  clear: () => jar.clear(),
  save: () => new Map(jar),
  load: (saved: Map<string, string>) => { jar.clear(); saved.forEach((v, k) => jar.set(k, v)); },
};
