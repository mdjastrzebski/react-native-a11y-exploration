import type { ComponentType } from 'react';

import { OffscreenScrollContent } from './OffscreenScrollContent';
import { TextAccessibleFalse } from './TextAccessibleFalse';

export type Experiment = {
  /** Stable id, also used as the testID of the list entry: `experiment-<id>`. */
  id: string;
  title: string;
  /** One-line question the experiment answers. */
  question: string;
  Screen: ComponentType;
  /** Render the screen without the shared ScrollView wrapper (needed for screens with their own scroll containers). */
  fullScreen?: boolean;
};

export const experiments: Experiment[] = [
  {
    id: 'text-accessible-false',
    title: 'Text accessible={false}',
    question: 'Does accessible={false} on <Text> hide it from the screen reader?',
    Screen: TextAccessibleFalse,
  },
  {
    id: 'offscreen-scroll-content',
    title: 'Off-screen scroll content',
    question: 'Does the a11y tree expose off-screen ScrollView content and FlatList rows outside the viewport?',
    Screen: OffscreenScrollContent,
    fullScreen: true,
  },
];
