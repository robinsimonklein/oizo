import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import SpeciesHabits from '../../app/components/SpeciesHabits.vue';
import { plain } from '../helpers';

type Habits = InstanceType<typeof SpeciesHabits>['$props']['habits'];
const tiles = async (habits: Habits) => {
  const wrapper = await mountSuspended(SpeciesHabits, { props: { habits } });
  return wrapper.findAll('li').map(tile =>
    tile
      .findAll('span')
      .map(part => plain(part.text()))
      .filter(Boolean),
  );
};

describe('habitudes d’une espèce', () => {
  it('montre trois repères', async () => {
    expect(
      await tiles({
        afterSunrise: 160,
        temperature: { min: 1.9, max: 8 },
        wet: { visits: 8, total: 19, snow: false },
      }),
    ).toEqual([
      ['2h 40m', 'after sunrise'],
      ['2 to 8°C', 'on arrival'],
      ['8 of 19', 'visits in the rain'],
    ]);
  });

  it('garde une seule température pour une seule visite, et dit la neige', async () => {
    expect(
      await tiles({
        afterSunrise: -12,
        temperature: { min: -0.2, max: -0.2 },
        wet: { visits: 1, total: 1, snow: true },
      }),
    ).toEqual([
      ['12 min', 'before sunrise'],
      ['0°C', 'on arrival'],
      ['1 of 1', 'visits in rain or snow'],
    ]);
  });

  it('disparaît sans position ni météo', async () => {
    expect(await tiles({ afterSunrise: null, temperature: null, wet: null })).toEqual([]);
  });

  it('keeps what goes under its tiles without them', async () => {
    const habits = { afterSunrise: null, temperature: null, wet: null };
    const wrapper = await mountSuspended(SpeciesHabits, { props: { habits }, slots: { default: () => 'line' } });
    expect(wrapper.text()).toBe('At your placeline');
  });
});
