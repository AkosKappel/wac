import { newSpecPage } from '@stencil/core/testing';
import { HarkapAmbulanceFaults } from '../harkap-ambulance-faults';

describe('harkap-ambulance-faults', () => {
  it('lists open faults with a link to the device, then the repaired ones', async () => {
    const item = {
      entryId: 'ct-01',
      name: 'CT',
      deviceId: 'CT-1',
      fault: {
        id: 'f1',
        description: 'No display',
        status: 'reported',
        outOfService: true,
        reportedAt: '2026-01-01T08:00:00Z',
      },
    };
    const realFetch = global.fetch;
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (url.includes('repaired=true') ? [] : [item]),
    })) as any;
    const page = await newSpecPage({
      components: [HarkapAmbulanceFaults],
      html: `<harkap-ambulance-faults api-base="/api" base-path="/"></harkap-ambulance-faults>`,
    });
    const settle = async () => {
      await new Promise(resolve => setTimeout(resolve));
      await page.waitForChanges();
    };
    await settle();
    const root = page.root.shadowRoot;
    expect(root.querySelector('.item a').getAttribute('href')).toBe('/devices/ct-01');
    expect(root.querySelector('.item').classList.contains('overdue')).toBe(true);

    root.querySelectorAll<HTMLElement>('.segmented button')[1].click();
    await settle();
    expect(root.querySelector('.item')).toBeNull();
    expect(root.querySelector('.empty')).not.toBeNull();
    global.fetch = realFetch;
  });
});
