// Mirrors the landing's pricing section; null means no limit.
export const PLANS = {
  free: { editsPerMonth: 50, documents: null },
  pro: { editsPerMonth: 400, documents: null },
} as const satisfies Record<string, { editsPerMonth: number | null; documents: number | null }>;

export type Plan = keyof typeof PLANS;

export const PLAN_NAMES = Object.keys(PLANS) as [Plan, ...Plan[]];
