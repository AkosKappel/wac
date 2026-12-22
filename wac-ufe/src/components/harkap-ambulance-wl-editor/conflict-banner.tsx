import { FunctionalComponent, h } from '@stencil/core';
import { DeviceListEntry } from '../../api/ambulance-wl';
import { deviceDifferences } from '../../utils/device-diff';
import { t } from '../../utils/i18n';

interface ConflictBannerProps {
  mine: DeviceListEntry;
  theirs: DeviceListEntry;
  valid: boolean;
  busy: boolean;
  onLoadTheirs: () => void;
  onSaveMine: () => void;
}

/** Somebody else saved the device first: what differs, and which version to keep. */
export const ConflictBanner: FunctionalComponent<ConflictBannerProps> = ({
  mine: device,
  theirs: stored,
  valid,
  busy,
  onLoadTheirs,
  onSaveMine,
}) => {
  const m = t().editor;
  const differences = deviceDifferences(device, stored);
  return (
    <div class="banner conflict" role="alert">
      <md-icon aria-hidden="true">sync_problem</md-icon>
      <div>
        <strong>{m.conflictTitle}</strong>
        <p>{m.conflictText}</p>
        {differences.length > 0 && (
          <ul>
            {differences.map(({ field, mine, theirs }) => (
              <li>
                <strong>{m.fields[field]}:</strong> {theirs || '–'} ({m.conflictMine}: {mine || '–'})
              </li>
            ))}
          </ul>
        )}
        <div class="conflict-actions">
          <md-outlined-button id="load-theirs" disabled={busy} onClick={onLoadTheirs}>
            {m.conflictLoad}
          </md-outlined-button>
          <md-text-button id="save-mine" disabled={!valid || busy} onClick={onSaveMine}>
            {m.conflictOverwrite}
          </md-text-button>
        </div>
      </div>
    </div>
  );
};
