declare module 'virtual:indicator-catalogue' {
  import type { IndicatorRegistryEntry } from 'lightweight-charts-indicators';
  const catalogue: Omit<IndicatorRegistryEntry, 'calculate' | 'createRun'>[];
  export default catalogue;
}
