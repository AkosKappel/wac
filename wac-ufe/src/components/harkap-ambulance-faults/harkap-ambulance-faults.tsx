import { Component, Host, Prop, State, h } from '@stencil/core';
import { FaultItem } from '../../api/ambulance-wl';
import { apiClients, apiError } from '../../utils/api';
import { ErrorPage, SkeletonRows } from '../../utils/error-page';
import { formatDateTime, t } from '../../utils/i18n';
import { hrefTo } from '../../utils/utils';

/** Open or repaired faults of all devices, each linking to its device. */
@Component({
  tag: 'harkap-ambulance-faults',
  styleUrls: ['../../utils/items.css', '../../utils/shared.css'],
  shadow: true,
})
export class HarkapAmbulanceFaults {
  @Prop() apiBase: string;
  @Prop() basePath: string = '';
  @State() repaired = false;
  @State() items: FaultItem[];
  @State() errorMessage: string;
  @State() errorStatus: number;

  componentWillLoad() {
    this.load();
  }

  private async load() {
    const { repaired } = this;
    this.items = undefined;
    try {
      const items = await apiClients(this.apiBase).faults.getFaults({ repaired });
      // a slow answer for the other tab must not replace this one
      if (repaired === this.repaired) {
        this.items = items;
      }
    } catch (err) {
      const { status, message } = await apiError(err);
      this.errorStatus = status;
      this.errorMessage = `${t().faults.loadFailed}: ${message}`;
    }
  }

  private show(repaired: boolean) {
    if (repaired !== this.repaired) {
      this.repaired = repaired;
      this.load();
    }
  }

  render() {
    const m = t().faults;
    if (this.errorMessage) {
      return (
        <Host>
          <ErrorPage status={this.errorStatus} message={this.errorMessage} />
        </Host>
      );
    }
    return (
      <Host>
        <div class="container">
          <header>
            <p class="eyebrow">{m.eyebrow}</p>
            <h1>{m.pageTitle}</h1>
            <p class="intro">{m.intro}</p>
          </header>
          <div class="toolbar">
            <div class="segmented" role="group" aria-label={m.show}>
              {[false, true].map(repaired => (
                <button
                  type="button"
                  aria-pressed={String(this.repaired === repaired)}
                  onClick={() => this.show(repaired)}
                >
                  <md-icon aria-hidden="true">{repaired ? 'task_alt' : 'report'}</md-icon>
                  {repaired ? m.tabRepaired : m.tabOpen}
                </button>
              ))}
            </div>
          </div>
          {!this.items ? (
            <div class="card">
              <SkeletonRows count={3} />
            </div>
          ) : this.items.length === 0 ? (
            <p class="empty">
              <md-icon aria-hidden="true">task_alt</md-icon>
              {this.repaired ? m.noneRepaired : m.noneOpen}
            </p>
          ) : (
            <ul class="items">{this.items.map(item => this.renderItem(item))}</ul>
          )}
        </div>
      </Host>
    );
  }

  private renderItem({ entryId, name, deviceId, department, fault }: FaultItem) {
    const m = t().faults;
    const out = fault.outOfService && fault.status !== 'repaired';
    const dates =
      fault.status === 'repaired'
        ? [fault.repair, formatDateTime(fault.repairedAt)]
        : [m.reportedAt(formatDateTime(fault.reportedAt)), fault.reportedBy];
    return (
      <li class={{ item: true, overdue: out }}>
        <a href={hrefTo(this.basePath, './devices/' + encodeURIComponent(entryId))}>
          <md-icon aria-hidden="true">{fault.status === 'repaired' ? 'build' : 'report'}</md-icon>
          <span class="main">
            <strong>{fault.description}</strong>
            <span class="sub">{[name, deviceId, department?.name].filter(Boolean).join(' · ')}</span>
            <span class="sub">{dates.filter(Boolean).join(' · ')}</span>
          </span>
          {out && <span class="badge expired">{m.outOfService}</span>}
          <span class={`badge ${fault.status === 'reported' ? 'expiring' : ''}`}>
            {fault.assignee ? m.assignedTo(fault.assignee) : m.status[fault.status]}
          </span>
        </a>
      </li>
    );
  }
}
