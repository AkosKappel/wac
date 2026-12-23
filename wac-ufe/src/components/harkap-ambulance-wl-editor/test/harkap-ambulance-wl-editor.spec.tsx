import { newSpecPage } from '@stencil/core/testing';
import { HarkapAmbulanceWlEditor } from './../harkap-ambulance-wl-editor';
import { DeviceListEntry } from '../../../api/ambulance-wl';

describe('harkap-ambulance-wl-editor', () => {
  const sampleEntry: DeviceListEntry = {
    id: '1',
    name: 'Ultrasound',
    deviceId: 'US-001',
    warrantyUntil: new Date().toISOString(),
    department: { name: 'Radiology', code: 'rad' },
    price: 5000,
  };

  it('initializes a new entry when entryId is "@new"', async () => {
    const page = await newSpecPage({
      components: [HarkapAmbulanceWlEditor],
      html: `<harkap-ambulance-wl-editor entry-id="@new"></harkap-ambulance-wl-editor>`,
    });
    expect(page.rootInstance.isValid).toBeFalsy();
    expect(page.rootInstance.entry).toBeDefined();
    expect(page.rootInstance.entry.id).toBeTruthy();
    expect(page.rootInstance.entry.name).toBe('');
  });

  it('validates the entry form', async () => {
    const page = await newSpecPage({
      components: [HarkapAmbulanceWlEditor],
      html: `<harkap-ambulance-wl-editor entry-id="@new"></harkap-ambulance-wl-editor>`,
    });
    page.rootInstance.entry = sampleEntry;

    await page.rootInstance.isFormValid();
    expect(page.rootInstance.isFormValid()).toBeTruthy();
  });

  it('does not accept an emptied warranty date or price', async () => {
    const page = await newSpecPage({
      components: [HarkapAmbulanceWlEditor],
      html: `<harkap-ambulance-wl-editor entry-id="@new"></harkap-ambulance-wl-editor>`,
    });
    page.rootInstance.entry = { ...sampleEntry };
    await page.waitForChanges();
    const type = async (selector: string, value: string) => {
      const field = page.root.shadowRoot.querySelector(selector) as any;
      field.value = value;
      field.oninput({ target: field }); // the mock DOM does not call it for an event
      await page.waitForChanges();
      expect(field.value).toBe(value);
      return page.rootInstance.isValid;
    };

    for (const [selector, value] of [
      ['[type="date"]', '2030-05-01'],
      ['[max="100000000"]', '5'],
    ]) {
      expect(await type(selector, '')).toBeFalsy();
      expect(await type(selector, value)).toBeTruthy();
    }
    expect(page.rootInstance.entry).toMatchObject({ warrantyUntil: '2030-05-01T00:00:00.000Z', price: 5 });
  });

  it('takes over the service date after a log entry is saved and keeps unsaved edits', async () => {
    const realFetch = global.fetch;
    const stored = { ...sampleEntry, serviceIntervalDays: 365 };
    let lastServiceAt: string;
    global.fetch = (async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (url.includes('/entries/1') ? { ...stored, lastServiceAt } : []),
    })) as any;
    try {
      const page = await newSpecPage({
        components: [HarkapAmbulanceWlEditor],
        url: 'http://localhost/devices/1/log/@new',
        html: `<harkap-ambulance-wl-editor entry-id="1" api-base="/api" base-path="/"></harkap-ambulance-wl-editor>`,
      });
      await new Promise(resolve => setTimeout(resolve));
      await page.waitForChanges();
      page.rootInstance.entry.name = 'Unsaved name';

      lastServiceAt = new Date().toISOString();
      (page.win as any).navigation = { navigate: jest.fn(), removeEventListener: jest.fn() };
      page.root.shadowRoot
        .querySelector('harkap-ambulance-log-editor')
        .dispatchEvent(new CustomEvent('log-closed', { detail: 'store' }));
      await new Promise(resolve => setTimeout(resolve));
      expect(page.rootInstance.entry).toMatchObject({ name: 'Unsaved name', lastServiceAt });
    } finally {
      global.fetch = realFetch;
    }
  });

  describe('when somebody else saved the device first', () => {
    const stored = { ...sampleEntry, name: 'Ultrasound 2', version: 2 };
    const realFetch = global.fetch;
    let sent: DeviceListEntry[];

    // answers like the API: only a save based on version 2 is accepted
    beforeEach(() => {
      sent = [];
      const respond = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
      global.fetch = (async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          sent.push(JSON.parse(init.body as string));
          return sent[sent.length - 1].version === 2 ? respond(200, stored) : respond(409, { message: 'changed' });
        }
        return respond(200, url.includes('/departments') ? [] : stored);
      }) as any;
    });
    afterEach(() => (global.fetch = realFetch));

    async function conflictingSave() {
      const page = await newSpecPage({
        components: [HarkapAmbulanceWlEditor],
        html: `<harkap-ambulance-wl-editor entry-id="1" api-base="/api"></harkap-ambulance-wl-editor>`,
      });
      const editor = page.rootInstance;
      editor.entry = { ...sampleEntry, price: 6000, version: 1 };
      await editor.updateEntry();
      await page.waitForChanges();
      return { page, editor };
    }

    it('shows what differs and keeps the form', async () => {
      const { page, editor } = await conflictingSave();
      expect(editor.entry.price).toBe(6000);
      const differences = Array.from(page.root.shadowRoot.querySelectorAll('.conflict li')).map(li => li.textContent);
      expect(differences).toHaveLength(2);
      expect(differences[0]).toContain('Ultrasound 2');
    });

    it('sends only the device fields, so a long log does not exceed the request limit', async () => {
      const { editor } = await conflictingSave();
      const logList = [{ id: 'l1', deviceId: '1', createdAt: '2026-01-01T00:00:00Z', text: 'x' }];
      editor.entry = { ...editor.entry, logList, history: [], faults: [] };
      await editor.updateEntry();
      expect(sent[1]).not.toHaveProperty('logList');
      expect(sent[1]).not.toHaveProperty('history');
      expect(sent[1]).not.toHaveProperty('faults');
    });

    it('loads the stored version', async () => {
      const { page, editor } = await conflictingSave();
      editor.loadTheirs();
      await page.waitForChanges();
      expect(editor.entry).toEqual(stored);
      expect(page.root.shadowRoot.querySelector('.conflict')).toBeNull();
    });

    it('saves the own version on top of the stored one', async () => {
      const { page, editor } = await conflictingSave();
      const closed = jest.fn();
      page.root.addEventListener('editor-closed', closed);
      editor.saveMine();
      await new Promise(resolve => setTimeout(resolve));
      expect(sent[1]).toMatchObject({ price: 6000, version: 2 });
      expect(closed).toHaveBeenCalled();
    });
  });
});
