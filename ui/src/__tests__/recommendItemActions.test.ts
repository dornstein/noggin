import { describe, expect, it } from 'vitest';
import { recommendItemActions } from '../internal/recommendItemActions';

const CARD = [
  'rename', 'skill:next', 'skill:status', 'skill:plan', 'skill:build', 'skill:validate', 'skill:close', 'start-new-session',
];

const recommend = (
  item: Parameters<typeof recommendItemActions>[0]['item'],
  { recent = [], available = CARD, canChangeState = true, ...rest }: Partial<Parameters<typeof recommendItemActions>[0]> = {},
) => recommendItemActions({ ...rest, item, recent, available, canChangeState });

describe('recommendItemActions', () => {
  it('leads with the usual next states, then one skill that fits the state', () => {
    expect(recommend({ status: 'draft' })).toMatchObject({ states: ['pending'] });
    expect(recommend({ status: 'draft' }).commands[0]).toBe('skill:plan');
    expect(recommend({ status: 'pending' })).toEqual({
      states: ['in_progress'],
      commands: ['skill:build', 'skill:next', 'skill:status', 'skill:plan'],
    });
    expect(recommend({ status: 'in_progress' })).toEqual({
      states: ['done', 'paused'],
      commands: ['skill:validate', 'skill:next', 'skill:status'],
    });
    expect(recommend({ status: 'pending', waiting: true }).states).toEqual([]);
    expect(recommend({ status: 'done' }).states).toEqual(['archived']);
  });

  it('resumes a paused item to the status it was paused in, and unarchives before anything else', () => {
    expect(recommend({ status: 'pending', paused: true }).states).toEqual(['pending']);
    expect(recommend({ status: 'in_progress', paused: true }).states).toEqual(['in_progress']);
    expect(recommend({ status: 'in_progress', paused: true, archived: true }).states).toEqual(['archived']);
  });

  it('lets recent use decide what appears and the card order decide where', () => {
    const recent = ['start-new-session', 'skill:close', 'rename'];
    expect(recommend({ status: 'in_progress' }, { recent }).commands)
      .toEqual(['skill:validate', 'skill:close', 'start-new-session']);
  });

  it('skips recent commands the item no longer offers, and never recommends the rest of the card', () => {
    const available = ['open-details', 'add-child', 'rename', 'skill:status', 'delete'];
    const recent = ['skill:plan', 'delete', 'add-child', 'open-details'];
    expect(recommend({ status: 'done' }, { recent, available }).commands).toEqual(['skill:status']);
  });

  it('adds what a row is mainly for on top of a smaller limit', () => {
    const available = ['remove-relation', ...CARD];
    expect(recommend({ status: 'in_progress' }, { available, always: ['remove-relation'], limit: 2 }))
      .toEqual({ states: ['done', 'paused'], commands: ['remove-relation'] });
    expect(recommend({ status: 'pending' }, { available, limit: 2 }))
      .toEqual({ states: ['in_progress'], commands: ['skill:build'] });
  });

  it('recommends no state changes on a read-only item', () => {
    expect(recommend({ status: 'in_progress' }, { canChangeState: false }).states).toEqual([]);
  });
});
