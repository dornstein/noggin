// The cards on a noggin that's only shown for a while.

import type { NogginNotification } from '@noggin/settings';
import { Watched } from './watched.js';

export type NewCard = Pick<NogginNotification, 'nogginUri' | 'collaboratorId' | 'summary'>
  & Partial<Pick<NogginNotification, 'itemKey' | 'collaboratorName' | 'choices' | 'skillName' | 'kind' | 'run'>>;

export class Cards extends Watched<readonly NogginNotification[]> {
  private seq = 0;

  constructor() {
    super([]);
  }

  /** Returns its id. */
  add(card: NewCard): string {
    const seq = ++this.seq;
    const now = new Date().toISOString();
    const id = `demo-${seq}`;
    this.set([...this.get(), { ...card, id, seq, allowReply: card.kind !== 'running', createdAt: now, updatedAt: now }]);
    return id;
  }

  remove(id: string): void {
    this.set(this.get().filter((card) => card.id !== id));
  }

  clear(): void {
    if (this.get().length > 0) this.set([]);
  }
}
