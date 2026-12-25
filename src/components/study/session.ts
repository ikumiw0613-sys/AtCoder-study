import type { Mode } from '../../domain/study';

/** 演習中の問題。分野名（focusLabel）は保存せず、画面のメモリ上だけで持つ。 */
export type Session = { problemId: string; mode: Mode; focusLabel?: string };
