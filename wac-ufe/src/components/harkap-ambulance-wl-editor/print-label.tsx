import { FunctionalComponent, h } from '@stencil/core';
import { DeviceListEntry } from '../../api/ambulance-wl';
import { t } from '../../utils/i18n';

/** Only shown when printing: a label to stick on the device. */
export const PrintLabel: FunctionalComponent<{ device: DeviceListEntry; qrSvg: string }> = ({ device, qrSvg }) => (
  <section class="print-label" aria-hidden="true">
    <div class="qr" innerHTML={qrSvg}></div>
    <div>
      <p class="label-name">{device.name}</p>
      <p class="label-id">{device.deviceId}</p>
      <p>{device.department?.name}</p>
      <p class="label-hint">{t().editor.labelScan}</p>
    </div>
  </section>
);
