import { Component, Event, EventEmitter, Host, Prop, State, h } from '@stencil/core';
import { Fault } from '../../api/ambulance-wl';
import { apiClients, apiError } from '../../utils/api';
import { formatDateTime, t } from '../../utils/i18n';
import { validateOnBlur } from '../../utils/utils';

/** The one form that is open: a new report, or the next step of a fault. */
type Step = { kind: 'report' } | { kind: 'assign' | 'repair'; fault: Fault };

/** Faults of one device, from the report over the assignment to the repair. */
@Component({
  tag: 'harkap-ambulance-device-faults',
  styleUrls: ['harkap-ambulance-device-faults.css', '../../utils/shared.css'],
  shadow: true,
})
export class HarkapAmbulanceDeviceFaults {
  @Prop() apiBase: string;
  @Prop() entryId: string;
  @Prop() faults: Fault[] = [];
  @State() step: Step;
  @State() text = '';
  @State() reportedBy = '';
  @State() outOfService = false;
  @State() busy = false;
  @State() actionError: string;

  /** a reported, assigned or repaired fault, as the server stored it */
  @Event({ eventName: 'fault-changed' }) faultChanged: EventEmitter<Fault>;

  private openStep(step: Step) {
    this.step = step;
    this.text = step.kind === 'assign' ? (step.fault.assignee ?? '') : '';
    this.reportedBy = '';
    this.outOfService = false;
    this.actionError = undefined;
  }

  private send(): Promise<Fault> {
    const { step, entryId, text } = this;
    const api = apiClients(this.apiBase).faults;
    if (step.kind === 'report') {
      const { reportedBy, outOfService } = this;
      return api.reportFault({ entryId, faultReport: { description: text, reportedBy, outOfService } });
    }
    const faultId = step.fault.id;
    return step.kind === 'assign'
      ? api.assignFault({ entryId, faultId, faultAssignment: { assignee: text } })
      : api.repairFault({ entryId, faultId, faultRepair: { text } });
  }

  private async submit() {
    this.busy = true;
    this.actionError = undefined;
    try {
      this.faultChanged.emit(await this.send());
      this.step = undefined;
    } catch (err) {
      this.actionError = `${t().faults.saveFailed}: ${(await apiError(err)).message}`;
    } finally {
      this.busy = false;
    }
  }

  render() {
    const m = t().faults;
    const faults = this.faults ?? [];
    const open = faults.filter(fault => fault.status !== 'repaired');
    const repaired = faults.filter(fault => fault.status === 'repaired').reverse();
    return (
      <Host>
        <div class="head">
          <h2>
            <md-icon aria-hidden="true">report</md-icon>
            {m.title}
          </h2>
          {this.step?.kind !== 'report' && (
            <md-outlined-button id="report" onClick={() => this.openStep({ kind: 'report' })}>
              <md-icon slot="icon">add_alert</md-icon>
              {m.report}
            </md-outlined-button>
          )}
        </div>
        {this.step?.kind === 'report' && this.renderForm()}
        {open.length > 0 ? (
          <ul class="faults">{open.map(fault => this.renderOpen(fault))}</ul>
        ) : (
          this.step?.kind !== 'report' && <p class="hint">{m.none}</p>
        )}
        {repaired.length > 0 && (
          <details>
            <summary>{m.repairedCount(repaired.length)}</summary>
            <ul class="faults">
              {repaired.map(fault => (
                <li>
                  <strong>{fault.description}</strong>
                  <p class="hint">
                    {[fault.repair, fault.assignee, formatDateTime(fault.repairedAt)].filter(Boolean).join(' · ')}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Host>
    );
  }

  private renderOpen(fault: Fault) {
    const m = t().faults;
    const assigned = fault.status === 'assigned';
    const editing = this.step && this.step.kind !== 'report' && this.step.fault.id === fault.id;
    return (
      <li key={fault.id}>
        <div class="fault">
          <div class="main">
            <strong>{fault.description}</strong>
            <p class="hint">
              {[m.reportedAt(formatDateTime(fault.reportedAt)), fault.reportedBy].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div class="badges">
            {fault.outOfService && <span class="badge expired">{m.outOfService}</span>}
            <span class={`badge ${assigned ? '' : 'expiring'}`}>
              {assigned ? m.assignedTo(fault.assignee) : m.status.reported}
            </span>
          </div>
        </div>
        {editing ? (
          this.renderForm()
        ) : (
          <div class="steps">
            {assigned && (
              <md-outlined-button class="repair" onClick={() => this.openStep({ kind: 'repair', fault })}>
                <md-icon slot="icon">build</md-icon>
                {m.repair}
              </md-outlined-button>
            )}
            <md-text-button class="assign" onClick={() => this.openStep({ kind: 'assign', fault })}>
              <md-icon slot="icon">person</md-icon>
              {assigned ? m.reassign : m.assign}
            </md-text-button>
          </div>
        )}
      </li>
    );
  }

  private renderForm() {
    const m = t().faults;
    const common = t().common;
    const { kind } = this.step;
    const labels = { report: m.description, assign: m.technician, repair: m.repairText };
    const value = (ev: Event) => (ev.target as HTMLInputElement).value;
    return (
      <form onFocusout={validateOnBlur} onSubmit={ev => ev.preventDefault()}>
        <md-outlined-text-field
          class="text"
          required
          type={kind === 'assign' ? 'text' : 'textarea'}
          rows={2}
          maxLength={kind === 'assign' ? 100 : 1000}
          label={labels[kind]}
          supportingText={kind === 'repair' ? m.repairHint : ''}
          value={this.text}
          onInput={(ev: Event) => (this.text = value(ev))}
        ></md-outlined-text-field>
        {kind === 'report' && [
          <md-outlined-text-field
            maxLength={100}
            label={m.reportedBy}
            value={this.reportedBy}
            onInput={(ev: Event) => (this.reportedBy = value(ev))}
          ></md-outlined-text-field>,
          <label class="checkbox">
            <md-checkbox
              aria-label={m.cannotBeUsed}
              checked={this.outOfService}
              onChange={(ev: Event) => (this.outOfService = (ev.target as HTMLInputElement).checked)}
            ></md-checkbox>
            {m.cannotBeUsed}
          </label>,
        ]}
        {this.actionError && (
          <div class="banner" role="alert">
            <md-icon aria-hidden="true">error</md-icon>
            <span>{this.actionError}</span>
          </div>
        )}
        <div class="steps">
          <md-filled-button
            class="submit"
            type="button"
            disabled={!this.text.trim() || this.busy}
            onClick={() => this.submit()}
          >
            {this.busy ? common.saving : { report: m.send, assign: m.assign, repair: m.markRepaired }[kind]}
          </md-filled-button>
          <md-text-button type="button" onClick={() => (this.step = undefined)}>
            {common.cancel}
          </md-text-button>
        </div>
      </form>
    );
  }
}
