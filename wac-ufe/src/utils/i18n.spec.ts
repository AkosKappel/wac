import { settings } from './settings';
import { formatDay, t } from './i18n';

describe('counted texts', () => {
  const language = settings.state.language;
  afterEach(() => {
    settings.state.language = language;
  });

  it('uses the Slovak forms for 1, 2 to 4 and 5 or more', () => {
    settings.state.language = 'sk';
    expect([1, 3, 5].map(t().list.count)).toEqual(['1 zariadenie', '3 zariadenia', '5 zariadení']);
    expect([0, 1, 3, 5].map(t().maintenance.dueIn)).toEqual(['Dnes', 'Zajtra', 'O 3 dni', 'O 5 dní']);
    expect([1, 3, 365].map(t().maintenance.interval)).toEqual(['každý deň', 'každé 3 dni', 'každých 365 dní']);
  });

  it('names the ground floor and basements', () => {
    settings.state.language = 'sk';
    expect(['2', '0', '-1', 'B'].map(t().departments.floorLabel)).toEqual([
      '2. poschodie',
      'Prízemie',
      '1. podzemné podlažie',
      'B',
    ]);
    settings.state.language = 'en';
    expect(['2', '0', '-1'].map(t().departments.floorLabel)).toEqual(['Floor 2', 'Ground floor', 'Basement 1']);
  });
});

it('shows a date without a time as the same day in every time zone', () => {
  const { language } = settings.state;
  settings.state.language = 'en';
  expect(formatDay('2026-12-22T00:00:00Z')).toEqual('22/12/2026');
  settings.state.language = language;
});
