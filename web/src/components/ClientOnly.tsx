import { type ReactNode, useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** Nothing when prerendered or while hydrating that markup, then `children`: for parts that need the browser to render. */
export function ClientOnly({ children }: { children: ReactNode }) {
  return useSyncExternalStore(subscribe, () => true, () => false) ? children : null;
}
