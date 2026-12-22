import { newSpecPage } from '@stencil/core/testing';
import { Fault } from '../../../api/ambulance-wl';
import { HarkapAmbulanceDeviceFaults } from '../harkap-ambulance-device-faults';

describe('harkap-ambulance-device-faults', () => {
  const reported: Fault = {
    id: 'f1',
    description: 'No display',
    status: 'reported',
    reportedAt: '2026-01-01T08:00:00Z',
  };
  const assigned: Fault = { ...reported, id: 'f2', status: 'assigned', assignee: 'Peter' };
  const repaired: Fault = { ...assigned, id: 'f3', status: 'repaired', repairedAt: '2026-01-02T08:00:00Z' };
  const realFetch = global.fetch;
  afterEach(() => (global.fetch = realFetch));

  async function render(faults: Fault[]) {
    const page = await newSpecPage({
      components: [HarkapAmbulanceDeviceFaults],
      html: `<harkap-ambulance-device-faults entry-id="d1" api-base="/api"></harkap-ambulance-device-faults>`,
    });
    page.root.faults = faults;
    await page.waitForChanges();
    return page;
  }

  it('offers the next step of each fault', async () => {
    const { root } = await render([reported, assigned, repaired]);
    const steps = Array.from(root.shadowRoot.querySelectorAll('.faults > li')).map(li => [
      !!li.querySelector('.assign'),
      !!li.querySelector('.repair'),
    ]);
    // reported, assigned, and the repaired one in the closed list
    expect(steps).toEqual([
      [true, false],
      [true, true],
      [false, false],
    ]);
  });

  it('reports a fault and passes the stored one on', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 201, json: async () => reported }) as any;
    const page = await render([]);
    const changed = jest.fn();
    page.root.addEventListener('fault-changed', changed);

    page.root.shadowRoot.querySelector<HTMLElement>('#report').click();
    page.rootInstance.text = 'No display';
    page.rootInstance.outOfService = true;
    await page.waitForChanges();
    page.root.shadowRoot.querySelector<HTMLElement>('.submit').click();
    await new Promise(resolve => setTimeout(resolve));
    await page.waitForChanges();

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('/api/device-list/entries/d1/faults');
    expect(JSON.parse(init.body)).toEqual({ description: 'No display', reportedBy: '', outOfService: true });
    expect(changed.mock.calls[0][0].detail).toEqual(reported);
    expect(page.root.shadowRoot.querySelector('form')).toBeNull();
  });
});
