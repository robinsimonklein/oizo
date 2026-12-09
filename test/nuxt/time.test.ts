import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import DayLabel from '~/components/DayLabel.vue';
import ShortDay from '~/components/ShortDay.vue';
import TimeOfDay from '~/components/TimeOfDay.vue';

// The test time zone is Europe/Paris (see vitest.config.ts); the interface is in English by default.
describe('dates et heures', () => {
  it('écrit l’heure dans un élément <time>, avec ou sans secondes', async () => {
    const time = await mountSuspended(TimeOfDay, { props: { at: '2026-12-08T10:00:07.000Z' } });
    expect(time.find('time').exists()).toBe(true);
    expect(time.text()).toBe('11:00');

    const precise = await mountSuspended(TimeOfDay, { props: { at: '2026-12-08T10:00:07.000Z', seconds: true } });
    expect(precise.text()).toBe('11:00:07');
  });

  it('abrège un jour', async () => {
    const day = await mountSuspended(ShortDay, { props: { at: '2026-12-08T10:00:00.000Z' } });
    expect(day.text()).toBe('8 Dec');
  });

  it('écrit la date d’un jour passé, en titre ou en phrase', async () => {
    const at = '2020-03-02T10:00:00.000Z';
    expect((await mountSuspended(DayLabel, { props: { at } })).text()).toBe('Monday 2 March');
    expect((await mountSuspended(DayLabel, { props: { at, sentence: true } })).text()).toBe('on Monday 2 March');
  });

  it('dit aujourd’hui une fois le navigateur monté', async () => {
    const label = await mountSuspended(DayLabel, { props: { at: new Date() } });
    await label.vm.$nextTick();
    // The capital letter is CSS (`first-letter:uppercase`), so that it also fits dates.
    expect(label.text()).toBe('today');
    expect(label.classes()).toContain('first-letter:uppercase');
    expect((await mountSuspended(DayLabel, { props: { at: new Date(), sentence: true } })).text()).toBe('today');
  });
});
