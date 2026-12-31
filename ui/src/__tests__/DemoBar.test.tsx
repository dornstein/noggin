import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoBar } from '../demos/DemoBar';
import type { Demo } from '../demos/framework.js';
import { pace } from '../internal/pace.js';
import { resetWorkForTests } from '../work';

afterEach(resetWorkForTests);

type App = string[];

const demo = (label: string, more: Partial<Demo<App>> = {}): Demo<App> => ({
  id: label,
  label,
  description: `Watch ${label}.`,
  group: 'All',
  setup: async () => null,
  play: async ({ app, undo }) => {
    app.push(label);
    undo(() => { app.push(`undo ${label}`); });
  },
  ...more,
});

const button = (name: string) => screen.getByRole('button', { name });

async function choose(label: string) {
  await userEvent.click(button(screen.getByRole('button', { name: /^Demo: / }).getAttribute('aria-label')!));
  await userEvent.click(await screen.findByRole('menuitemradio', { name: label }));
}

async function run(label: string) {
  await choose(label);
  await userEvent.click(button('Run'));
  await screen.findByRole('button', { name: 'Run' });
}

describe('<DemoBar>', () => {
  it('shows each demo\'s id under its title in the picker', async () => {
    render(<DemoBar app={[]} demos={[demo('A', { id: 'a-id' }), demo('B', { id: 'b-id' })]} />);
    await userEvent.click(button('Demo: A'));
    expect(await screen.findByRole('menuitemradio', { name: 'A' })).toHaveTextContent('a-id');
    expect(screen.getByRole('menuitemradio', { name: 'B' })).toHaveTextContent('b-id');
  });

  it('goes to the previous and next demo, stopping at either end and while one plays', async () => {
    const user = userEvent.setup();
    render(<DemoBar app={[]} demos={[demo('A', { setup: async ({ cannotPlay }) => cannotPlay('Not in this view.') }), demo('B', { play: async ({ wait }) => wait(60_000) })]} />);
    expect(button('Previous demo')).toBeDisabled();
    await user.click(button('Run'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Not in this view.'));

    await user.click(button('Next demo'));
    expect(button('Demo: B')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Watch B.');
    expect(button('Next demo')).toBeDisabled();

    await user.click(button('Run'));
    await screen.findByRole('button', { name: 'Stop' });
    expect(button('Previous demo')).toBeDisabled();
    await user.click(button('Stop'));
    await screen.findByRole('button', { name: 'Run' });
    await user.click(button('Previous demo'));
    expect(button('Demo: A')).toBeInTheDocument();
  });

  it('leaves what a demo did for the next one, and puts it all back newest first', async () => {
    const app: App = [];
    render(<DemoBar demos={[demo('A'), demo('B')]} app={app} />);
    expect(button('Start over')).toBeDisabled();
    await run('A');
    await run('B');
    expect(app).toEqual(['A', 'B']);
    await userEvent.click(button('Start over'));
    await waitFor(() => expect(button('Start over')).toBeDisabled());
    expect(app).toEqual(['A', 'B', 'undo B', 'undo A']);
  });

  it('keeps what it couldn\'t put back for the next try', async () => {
    const app: App = [];
    const goBack = vi.fn().mockRejectedValueOnce(new Error('Not now.'));
    render(<DemoBar demos={[demo('A'), demo('B', { play: async ({ undo }) => undo(goBack) })]} app={app} />);
    await run('A');
    await run('B');
    await userEvent.click(button('Start over'));
    await waitFor(() => expect(button('Start over')).toHaveAttribute('aria-haspopup', 'dialog'));
    expect(app).toEqual(['A', 'undo A']);
    await userEvent.click(button('Start over'));
    expect(await screen.findByText('Not now.')).toBeInTheDocument();
    await userEvent.click(button('Try again'));
    await waitFor(() => expect(button('Start over')).toBeDisabled());
    expect(goBack).toHaveBeenCalledTimes(2);
    expect(app).toEqual(['A', 'undo A']);
  });

  it('says why a demo can\'t be shown until another is chosen', async () => {
    const play = vi.fn();
    render(<DemoBar demos={[demo('A', { setup: async ({ cannotPlay }) => cannotPlay('Not in this view.'), play }), demo('B')]} app={[]} />);
    await userEvent.click(button('Run'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Not in this view.'));
    expect(play).not.toHaveBeenCalled();
    expect(button('Run')).not.toHaveAttribute('aria-haspopup');
    await choose('B');
    expect(screen.getByRole('status')).toHaveTextContent('Watch B.');
  });

  it('copies a reference to the chosen demo, even while it plays', async () => {
    const user = userEvent.setup();
    render(<DemoBar app={[]} demos={[demo('A'), demo('B', { id: 'b-id', play: async ({ wait }) => wait(60_000) })]} />);
    await choose('B');
    await user.click(button('Run'));
    await screen.findByRole('button', { name: 'Stop' });
    await user.click(button('Copy reference'));
    await waitFor(() => expect(button('Copy reference')).toHaveAttribute('title', 'Copied'));
    expect(await navigator.clipboard.readText()).toBe('demo "B" (b-id)');
  });

  it('plays at half speed while Slow is on, and leaves nothing slow once the bar is gone', async () => {
    const took: number[] = [];
    const { unmount } = render(<DemoBar app={[]} demos={[demo('A', {
      play: async ({ wait }) => {
        const began = performance.now();
        await wait(150);
        took.push(performance.now() - began);
      },
    })]} />);
    await userEvent.click(button('Slow'));
    expect(button('Slow')).toHaveAttribute('aria-pressed', 'true');
    expect(pace()).toBe(0.5);
    await userEvent.click(button('Run'));
    await waitFor(() => expect(took).toHaveLength(1));
    expect(took[0]).toBeGreaterThan(290);
    unmount();
    expect(pace()).toBe(1);
  });

  it('stops a demo where it is, without calling that a failure', async () => {
    const app: App = [];
    render(<DemoBar app={app} demos={[demo('A', { play: async ({ wait }) => { app.push('began'); await wait(60_000); app.push('finished'); } })]} />);
    await userEvent.click(button('Run'));
    await waitFor(() => expect(app).toEqual(['began']));
    await userEvent.click(button('Stop'));
    expect(await screen.findByRole('button', { name: 'Run' })).not.toHaveAttribute('aria-haspopup');
    expect(app).toEqual(['began']);
  });

  it('stops and puts everything back once the bar is gone', async () => {
    const app: App = [];
    const { unmount } = render(<DemoBar app={app} demos={[demo('A', {
      setup: async ({ undo }) => { undo(() => { app.push('back'); }); },
      play: async ({ wait }) => { app.push('began'); await wait(60_000); app.push('finished'); },
    })]} />);
    await userEvent.click(button('Run'));
    await waitFor(() => expect(app).toEqual(['began']));
    unmount();
    await waitFor(() => expect(app).toEqual(['began', 'back']));
  });
});
