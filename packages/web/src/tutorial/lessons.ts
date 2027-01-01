import { firstRound } from './firstRound';
import type { Lesson } from './lesson';

/** Все уроки по порядку: новый урок — свой файл и строка здесь. */
export const LESSONS: readonly Lesson[] = [firstRound];

export const findLesson = (id: string | undefined): Lesson | undefined =>
  LESSONS.find((l) => l.id === id);
