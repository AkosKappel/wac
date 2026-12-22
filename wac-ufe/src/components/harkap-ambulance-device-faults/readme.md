# harkap-ambulance-device-faults



<!-- Auto Generated Below -->


## Overview

Faults of one device, from the report over the assignment to the repair.

## Properties

| Property  | Attribute  | Description | Type      | Default     |
| --------- | ---------- | ----------- | --------- | ----------- |
| `apiBase` | `api-base` |             | `string`  | `undefined` |
| `entryId` | `entry-id` |             | `string`  | `undefined` |
| `faults`  | --         |             | `Fault[]` | `[]`        |


## Events

| Event           | Description                                                     | Type                 |
| --------------- | --------------------------------------------------------------- | -------------------- |
| `fault-changed` | a reported, assigned or repaired fault, as the server stored it | `CustomEvent<Fault>` |


## Dependencies

### Used by

 - [harkap-ambulance-wl-editor](../harkap-ambulance-wl-editor)

### Graph
```mermaid
graph TD;
  harkap-ambulance-wl-editor --> harkap-ambulance-device-faults
  style harkap-ambulance-device-faults fill:#f9f,stroke:#333,stroke-width:4px
```

----------------------------------------------

*Built with [StencilJS](https://stenciljs.com/)*
