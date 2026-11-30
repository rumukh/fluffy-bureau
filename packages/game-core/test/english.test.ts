// The English packs (content/i18n/en) are compiled from the same sources and drive the same rules.
import { describe, expect, it } from 'vitest';
import { requireValue } from '@aegis/runtime';
import { PACK_IDS, packsEn } from '@fluffy/content';
import { autoplay, createGame, PackLibrary, type GameAction, type GameView } from '../src/index.js';

describe('English packs', () => {
  it('play the prologue and case 1 in English, naming a nameless player in English', async () => {
    expect(Object.keys(packsEn).sort()).toEqual([...PACK_IDS].sort());
    const game = createGame(new PackLibrary(PACK_IDS.map((id) => packsEn[id]!)), {
      defaultName: 'Trainee',
    });
    const texts: string[] = [];
    const collect = (_action: GameAction, view: GameView) => {
      const run = view.run;
      const line = run?.queue?.line ?? (run?.step?.kind === 'line' ? run.step.line : null);
      if (line) texts.push(line.text);
    };
    await autoplay(game.host, game.rules, 'prologue', {
      after: collect,
      stopWhen: (view) =>
        view.run?.step?.kind === 'await' && view.run.step.action === 'avatar.name',
    });
    requireValue(await game.host.dispatch({ type: 'avatar.name', value: null }));
    const prologue = await autoplay(game.host, game.rules, 'prologue', { after: collect });
    expect(prologue.view.run?.ended).toBe(true);
    requireValue(await game.host.dispatch({ type: 'leave' }));
    const case1 = await autoplay(game.host, game.rules, 'case01-l1', { after: collect });
    expect(case1.view.run?.ended).toBe(true);
    expect(texts.join('\n')).toContain('Trainee');
    expect(texts.join('\n')).not.toMatch(/[а-яё]/i);
  });
});
