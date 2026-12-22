import { DeviceListEntry } from '../api/ambulance-wl';
import { formatDay } from './i18n';

export interface DeviceDifference {
  field: string;
  mine: string;
  theirs: string;
}

/** The form fields that differ between two versions of a device, as text. */
export function deviceDifferences(mine: DeviceListEntry, theirs: DeviceListEntry): DeviceDifference[] {
  const texts = (device: DeviceListEntry): Record<string, string> => ({
    name: device.name,
    deviceId: device.deviceId,
    warrantyUntil: device.warrantyUntil ? formatDay(device.warrantyUntil) : '',
    price: String(device.price ?? 0),
    department: device.department?.name ?? '',
    serviceIntervalDays: String(device.serviceIntervalDays ?? ''),
  });
  const [a, b] = [texts(mine), texts(theirs)];
  return Object.keys(a)
    .filter(field => a[field] !== b[field])
    .map(field => ({ field, mine: a[field], theirs: b[field] }));
}
