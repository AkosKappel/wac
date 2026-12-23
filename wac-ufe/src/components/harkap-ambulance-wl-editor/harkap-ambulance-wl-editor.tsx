import { Component, Host, Prop, State, h, EventEmitter, Event } from '@stencil/core';
import { Department, DeviceListEntry, Fault } from '../../api/ambulance-wl';
import { apiClients, apiError, ApiError, loadError } from '../../utils/api';
import { ErrorBanner, ErrorPage } from '../../utils/error-page';
import { ConfirmDialog } from '../../utils/confirm-dialog';
import { FaultBadge, ServiceBadge, WarrantyBadge } from '../../utils/warranty-badge';
import { formatDate, t } from '../../utils/i18n';
import { nextService } from '../../utils/service';
import { hrefTo, navigateTo, newId, validateOnBlur, watchRelativePath } from '../../utils/utils';
import { ConflictBanner } from './conflict-banner';
import { DeviceHistory } from './device-history';
import { PrintLabel } from './print-label';

@Component({
  tag: 'harkap-ambulance-wl-editor',
  styleUrls: ['harkap-ambulance-wl-editor.css', '../../utils/shared.css'],
  shadow: true,
})
export class HarkapAmbulanceWlEditor {
  @State() private relativePath = '';
  @Prop() entryId: string;
  @Prop() basePath: string = '';
  @Prop() apiBase: string;
  @State() entry: DeviceListEntry;
  @State() loadError: ApiError;
  @State() isValid: boolean;
  @State() actionError: string;
  @State() busy = false;
  @State() confirmDelete = false;
  /** the stored device, when somebody else saved it after this form was loaded */
  @State() conflict: DeviceListEntry;
  /** QR code of the device page for the printed label, as SVG markup */
  @State() qrSvg: string;

  /** a repair adds a log entry on the server: a new key loads the log list again */
  @State() private logKey = 0;

  private unwatch: () => void;
  private logHeading: HTMLElement;
  private logOpen = false;
  /** the price as typed: rendering it formatted would change it under the cursor */
  private priceInput: string;

  @State() departments: Department[] = [];

  private async getDeviceEntryAsync(): Promise<DeviceListEntry> {
    if (this.entryId === '@new') {
      this.isValid = false;

      this.entry = {
        id: newId(),
        name: '',
        deviceId: '',
        warrantyUntil: new Date().toISOString(),
        department: { name: '', code: '' },
        price: 0,
      };

      return this.entry;
    }

    if (!this.entryId) {
      this.isValid = false;
      return undefined;
    }

    try {
      const entry = await apiClients(this.apiBase).devices.getDeviceListEntry({ entryId: this.entryId });
      // the API leaves out a price of 0; in the form a missing price is an emptied field
      this.entry = { ...entry, price: entry.price ?? 0 };
      this.isValid = true;
      this.makeQrCode();
    } catch (err) {
      this.loadError = await loadError(t().editor.loadFailed, err);
    }

    return undefined;
  }

  // loaded on demand: only the device page needs the encoder
  private async makeQrCode() {
    const { default: qrcode } = await import('qrcode-generator');
    const qr = qrcode(0, 'M');
    qr.addData(location.origin + hrefTo(this.basePath, './devices/' + encodeURIComponent(this.entryId)));
    qr.make();
    this.qrSvg = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }

  componentWillLoad() {
    this.getDeviceEntryAsync();
    this.getDepartmentsAsync();
  }

  // without the list the select still offers the entry's own department
  private async getDepartmentsAsync() {
    try {
      this.departments = (await apiClients(this.apiBase).departments.getDepartments()) ?? [];
    } catch {
      this.departments = [];
    }
  }

  connectedCallback() {
    this.unwatch = watchRelativePath(this.basePath, path => (this.relativePath = path));
  }

  disconnectedCallback() {
    this.unwatch?.();
  }

  @Event({ eventName: 'editor-closed' }) editorClosed: EventEmitter<string>;

  // includes the entry's own department when it is not in the predefined list
  private departmentOptions() {
    const current = this.entry?.department;
    return current?.code && !this.departments.some(d => d.code === current.code)
      ? [...this.departments, current]
      : this.departments;
  }

  componentDidRender() {
    // opening or closing a log entry swaps the focused element out of the page
    const logOpen = this.relativePath.includes('log/');
    if (logOpen !== this.logOpen) {
      this.logOpen = logOpen;
      this.logHeading?.focus({ preventScroll: true });
    }
  }

  render() {
    let element = 'list';
    let logId = '@new';

    if (this.relativePath.includes('log/')) {
      element = 'editor';
      logId = this.relativePath.split('/')[3];
    }

    const navigate = (path: string) => navigateTo(this.basePath, path);
    const m = t().editor;
    const common = t().common;

    if (this.loadError) {
      return (
        <Host>
          <ErrorPage {...this.loadError} onBack={() => this.editorClosed.emit('cancel')} />
        </Host>
      );
    }

    return (
      <Host>
        <header class="page-header">
          <md-icon-button aria-label={m.backToList} onClick={() => this.editorClosed.emit('cancel')}>
            <md-icon aria-hidden="true">arrow_back</md-icon>
          </md-icon-button>
          <div>
            <p class="eyebrow">{this.entryId === '@new' ? m.eyebrowNew : m.eyebrowDetail}</p>
            <h1>{this.entryId === '@new' ? m.titleNew : this.entry?.name || '…'}</h1>
          </div>
          {this.entryId !== '@new' && this.entry && (
            <div class="header-badges">
              <FaultBadge device={this.entry} />
              <ServiceBadge device={this.entry} />
              {this.entry.warrantyUntil && <WarrantyBadge until={this.entry.warrantyUntil} />}
              <md-icon-button aria-label={m.printLabel} title={m.printLabel} onClick={() => window.print()}>
                <md-icon aria-hidden="true">print</md-icon>
              </md-icon-button>
            </div>
          )}
        </header>
        {this.entryId !== '@new' && this.entry && (
          <harkap-ambulance-device-faults
            class="card"
            api-base={this.apiBase}
            entry-id={this.entryId}
            faults={this.entry.faults}
            onfault-changed={(ev: CustomEvent<Fault>) => this.setFault(ev.detail)}
          ></harkap-ambulance-device-faults>
        )}
        <section class="card">
          {!this.entry ? (
            <div class="form-skeleton" aria-busy="true" aria-label={common.loading}>
              {[1, 2, 3, 4, 5].map(() => (
                <span class="skeleton"></span>
              ))}
            </div>
          ) : (
            <form onFocusout={validateOnBlur}>
              <md-outlined-text-field
                required
                maxLength={100}
                value={this.entry.name}
                oninput={(ev: InputEvent) => {
                  this.entry.name = this.inputValue(ev);
                  this.isValid = this.isFormValid();
                }}
                label={m.name}
              >
                <md-icon slot="leading-icon">devices</md-icon>
              </md-outlined-text-field>

              <md-outlined-text-field
                required
                maxLength={50}
                value={this.entry.deviceId}
                oninput={(ev: InputEvent) => {
                  this.entry.deviceId = this.inputValue(ev);
                  this.isValid = this.isFormValid();
                }}
                label={m.deviceId}
              >
                <md-icon slot="leading-icon">pin</md-icon>
              </md-outlined-text-field>

              <md-outlined-text-field
                type="date"
                required
                value={
                  this.entry.warrantyUntil ? new Date(this.entry.warrantyUntil).toISOString().substring(0, 10) : ''
                }
                oninput={(ev: InputEvent) => {
                  const date = new Date(this.inputValue(ev));
                  this.entry.warrantyUntil = isNaN(date.getTime()) ? undefined : date.toISOString();
                  this.isValid = this.isFormValid();
                }}
                label={m.warrantyUntil}
              >
                <md-icon slot="leading-icon">event</md-icon>
              </md-outlined-text-field>

              {/* a new select once the departments arrive: Material Web ignores a value set before its options */}
              <md-outlined-select
                key={`departments-${this.departments.length}-${this.entry.version}`}
                required
                value={this.entry.department?.code}
                oninput={(ev: InputEvent) => {
                  const selectedValue = (ev.target as HTMLSelectElement).value;
                  this.entry.department = {
                    code: selectedValue,
                    name: this.departmentOptions().find(d => d.code === selectedValue)?.name || '',
                  };
                  this.isValid = this.isFormValid();
                }}
                label={m.department}
              >
                <md-icon slot="leading-icon">local_hospital</md-icon>
                {this.departmentOptions().map(department => (
                  <md-select-option value={department.code}>
                    <div slot="headline">{department.name}</div>
                  </md-select-option>
                ))}
              </md-outlined-select>

              <md-outlined-text-field
                required
                value={this.priceInput ?? this.entry.price?.toFixed(2)}
                oninput={(ev: InputEvent) => {
                  this.priceInput = this.inputValue(ev);
                  const price = parseFloat(this.priceInput);
                  this.entry.price = isNaN(price) ? undefined : parseFloat(price.toFixed(2));
                  this.isValid = this.isFormValid();
                }}
                label={m.price}
                type="number"
                min="0.00"
                max="100000000"
                step="0.01"
                placeholder="0.00"
              >
                <md-icon slot="leading-icon">euro</md-icon>
              </md-outlined-text-field>

              <md-outlined-text-field
                type="number"
                min="1"
                max="3650"
                step="1"
                value={this.entry.serviceIntervalDays?.toString() ?? ''}
                oninput={(ev: InputEvent) => {
                  const days = parseInt(this.inputValue(ev), 10);
                  this.entry.serviceIntervalDays = isNaN(days) ? undefined : days;
                  this.isValid = this.isFormValid();
                }}
                label={m.serviceInterval}
                supportingText={m.serviceIntervalHint}
              >
                <md-icon slot="leading-icon">event_repeat</md-icon>
              </md-outlined-text-field>
            </form>
          )}

          {this.entry?.serviceIntervalDays > 0 && this.entryId !== '@new' && this.serviceInfo()}

          {this.conflict && (
            <ConflictBanner
              mine={this.entry}
              theirs={this.conflict}
              valid={this.isValid}
              busy={this.busy}
              onLoadTheirs={() => this.loadTheirs()}
              onSaveMine={() => this.saveMine()}
            />
          )}

          <ErrorBanner message={this.actionError} />

          <div class="actions">
            <md-text-button
              id="delete"
              disabled={!this.entry || this.entryId === '@new' || this.busy}
              onClick={() => (this.confirmDelete = true)}
            >
              <md-icon slot="icon">delete</md-icon>
              {common.delete}
            </md-text-button>
            <span class="stretch-fill"></span>
            <md-outlined-button id="cancel" onClick={() => this.editorClosed.emit('cancel')}>
              <md-icon slot="icon">close</md-icon>
              {common.back}
            </md-outlined-button>
            <md-filled-button id="confirm" disabled={!this.isValid || this.busy} onClick={() => this.updateEntry()}>
              <md-icon slot="icon">save</md-icon>
              {this.busy ? common.saving : common.save}
            </md-filled-button>
          </div>
        </section>
        {this.entryId !== '@new' && this.entry && <DeviceHistory device={this.entry} />}
        {this.entryId !== '@new' ? (
          <section class="card device-log">
            <h2 tabindex="-1" ref={el => (this.logHeading = el)}>
              <md-icon aria-hidden="true">history</md-icon>
              {m.log}
            </h2>
            {element === 'editor' ? (
              <harkap-ambulance-log-editor
                entry-id={this.entryId}
                log-id={logId}
                api-base={this.apiBase}
                onlog-closed={(ev: CustomEvent<string>) => {
                  navigate('./devices/' + this.entryId);
                  if (ev.detail === 'store') {
                    this.refreshLastService();
                  }
                }}
              ></harkap-ambulance-log-editor>
            ) : (
              <div>
                <harkap-ambulance-log-list
                  key={`logs-${this.logKey}`}
                  device-id={this.entryId}
                  api-base={this.apiBase}
                  onlog-clicked={(ev: CustomEvent<string>) =>
                    navigate('./devices/' + this.entryId + '/log/' + ev.detail)
                  }
                ></harkap-ambulance-log-list>
              </div>
            )}
          </section>
        ) : null}
        {this.entry && this.qrSvg && <PrintLabel device={this.entry} qrSvg={this.qrSvg} />}
        <ConfirmDialog
          open={this.confirmDelete}
          headline={m.deleteTitle}
          text={m.deleteText(this.entry?.name)}
          onCancel={() => (this.confirmDelete = false)}
          onConfirm={() => {
            this.confirmDelete = false;
            this.deleteEntry();
          }}
        />
      </Host>
    );
  }

  // only the faults change, so unsaved edits in the form stay
  private setFault(changed: Fault) {
    const faults = this.entry.faults ?? [];
    this.entry = {
      ...this.entry,
      faults: faults.some(fault => fault.id === changed.id)
        ? faults.map(fault => (fault.id === changed.id ? changed : fault))
        : [...faults, changed],
    };
    if (changed.status === 'repaired') {
      this.logKey++;
    }
  }

  // a service log entry moves the date on the server; only it is taken over, so unsaved edits stay
  private async refreshLastService() {
    try {
      const { lastServiceAt } = await apiClients(this.apiBase).devices.getDeviceListEntry({ entryId: this.entryId });
      this.entry = { ...this.entry, lastServiceAt };
    } catch {
      // the entry is saved; the old date stays until the page loads again
    }
  }

  private loadTheirs() {
    this.priceInput = undefined;
    this.entry = { ...this.conflict, price: this.conflict.price ?? 0 };
    this.conflict = undefined;
    this.isValid = this.isFormValid();
  }

  // based on the version just shown, so a third save in the meantime is still noticed
  private saveMine() {
    this.entry = { ...this.entry, version: this.conflict.version };
    this.updateEntry();
  }

  private serviceInfo() {
    const m = t().editor;
    const next = nextService(this.entry);
    return (
      <dl class="service-info">
        <div>
          <dt>{m.lastService}</dt>
          <dd>{this.entry.lastServiceAt ? formatDate(this.entry.lastServiceAt) : m.neverServiced}</dd>
        </div>
        <div>
          <dt>{m.nextService}</dt>
          <dd>{next?.date ? formatDate(next.date) : t().service.overdue}</dd>
        </div>
      </dl>
    );
  }

  private isFormValid(): boolean {
    const days = this.entry?.serviceIntervalDays;
    return (
      this.entry?.name?.trim() &&
      this.entry?.deviceId?.trim() &&
      this.entry?.warrantyUntil &&
      this.entry?.department?.code &&
      this.entry?.price !== undefined &&
      this.entry?.price >= 0 &&
      this.entry?.price <= 100_000_000 &&
      (days === undefined || (days >= 1 && days <= 3650))
    );
  }

  private inputValue(ev: InputEvent): string {
    return (ev.target as HTMLInputElement).value;
  }

  private async updateEntry() {
    this.busy = true;
    this.actionError = undefined;
    this.conflict = undefined;
    const devices = apiClients(this.apiBase).devices;
    // the server ignores these in an update, and a long log would exceed the request size limit
    const { logList: _log, history: _history, faults: _faults, ...device } = this.entry;
    try {
      if (this.entryId === '@new') {
        await devices.createDeviceListEntry({ deviceListEntry: device });
      } else {
        await devices.updateDeviceListEntry({ entryId: this.entryId, deviceListEntry: device });
      }
      this.editorClosed.emit('store');
    } catch (err) {
      const { status, message } = await apiError(err);
      this.actionError = `${t().editor.saveFailed}: ${message}`;
      if (status === 409 && this.entryId !== '@new') {
        // without the stored device (deleted, offline) the error message stays
        this.conflict = await devices.getDeviceListEntry({ entryId: this.entryId }).catch(() => undefined);
        this.actionError = this.conflict ? undefined : this.actionError;
      }
    } finally {
      this.busy = false;
    }
  }

  private async deleteEntry() {
    this.busy = true;
    this.actionError = undefined;
    try {
      await apiClients(this.apiBase).devices.deleteDeviceListEntry({ entryId: this.entryId });
      this.editorClosed.emit('delete');
    } catch (err) {
      this.actionError = `${t().editor.deleteFailed}: ${(await apiError(err)).message}`;
    } finally {
      this.busy = false;
    }
  }
}
