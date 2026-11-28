import type { ComponentType } from 'react';

export type Experiment = {
  /** Stable id, also used as the testID of the list entry: `experiment-<id>`. */
  id: string;
  title: string;
  /** One-line question the experiment answers. */
  question: string;
  Screen: ComponentType;
};

export const experiments: Experiment[] = [];
