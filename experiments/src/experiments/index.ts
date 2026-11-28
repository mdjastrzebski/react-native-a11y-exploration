import type { ComponentType } from 'react';

import { TextAccessibleFalse } from './TextAccessibleFalse';

export type Experiment = {
  /** Stable id, also used as the testID of the list entry: `experiment-<id>`. */
  id: string;
  title: string;
  /** One-line question the experiment answers. */
  question: string;
  Screen: ComponentType;
};

export const experiments: Experiment[] = [
  {
    id: 'text-accessible-false',
    title: 'Text accessible={false}',
    question: 'Does accessible={false} on <Text> hide it from the screen reader?',
    Screen: TextAccessibleFalse,
  },
];
