import { FunctionalComponent, h } from '@stencil/core';
import { DeviceListEntry } from '../../api/ambulance-wl';
import { formatDateTime, t } from '../../utils/i18n';

/** The recorded changes of a device, newest first. */
export const DeviceHistory: FunctionalComponent<{ device: Pick<DeviceListEntry, 'history'> }> = ({ device }) => {
  const m = t().editor;
  const history = [...(device.history ?? [])].reverse();
  return (
    <section class="card history">
      <h2>
        <md-icon aria-hidden="true">manage_history</md-icon>
        {m.history}
      </h2>
      {history.length === 0 ? (
        <p class="hint">{m.historyEmpty}</p>
      ) : (
        <ol>
          {history.map(record => (
            <li>
              <time dateTime={record.changedAt}>{formatDateTime(record.changedAt)}</time>
              <ul>
                {record.changes.map(change => (
                  <li>
                    <strong>{m.fields[change.field] ?? change.field}:</strong> {change.from || '–'} → {change.to || '–'}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
