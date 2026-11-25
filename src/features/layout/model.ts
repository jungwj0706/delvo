export type LayoutRule = {
  width: number; container: number; padding: number; gap: number; inner: number; columns: number;
  font: number; minimumCard: number; align: 'start' | 'center'; visible: boolean;
};
export type LayoutRules = { stops: [LayoutRule, LayoutRule, LayoutRule]; optimized: boolean };
export type LayoutSample = Omit<LayoutRule, 'width'> & {
  viewport: number; track: number; card: number; overflow: boolean; overlaps: number; violations: number;
};
export type LayoutEvaluation = {
  current: LayoutSample; proposed: LayoutSample; comparisons: Array<{ before: LayoutSample; after: LayoutSample }>;
};
