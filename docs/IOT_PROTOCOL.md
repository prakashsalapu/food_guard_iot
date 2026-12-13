# MQTT telemetry and virtual device

## Phase 7A handoff to the telemetry evaluator

Set DEVICE_ENVIRONMENT to PHYSICAL for physical devices or SIMULATED in a separately provisioned demo environment. Registration and pairing enforce the configured mode. Pickup pins a category rule. Simulation requires DEMO-1, and physical custody requires an effective non-demo rule. Device registration stores an opaque credential reference. Broker provisioning remains an operator action.

The later trusted ingestion service must lock the delivery and persist the reading, evaluated_rule_id and incident decisions in the same transaction. The rule must match the delivery's pickup pin. Phase 7A exposes no HTTP command to manufacture readings or mark one evaluated. Receipt and resumption require a current enabled assignment, a complete fresh capture from its custody interval, the pinned evaluation, an unexpired lot and no unresolved critical incident. A new reading cannot clear a hold. Receipt stays blocked in the startup grace period until qualifying evidence exists.

HiveMQ Cloud over TLS with broker certificate verification, per-device credentials and publish-only ACL for foodguard/devices/{deviceId}/telemetry. The subscriber has read access to foodguard/devices/+/telemetry. Use a persistent client identity, QoS 1, non-retained messages, 15-second default interval. Never trust a topic or payload as proof of delivery assignment. Admin provisions credentials out of band; rotate/revoke at the broker and disable compromised device records. Simulation uses separate broker, DB and credentials; derive mode from device registry.

## Version 1 JSON example

~~~json
{
  "schemaVersion": 1,
  "deviceId": "00000000-0000-4000-8000-000000000001",
  "bootId": "00000000-0000-4000-8000-000000000002",
  "sequence": 124,
  "capturedAt": "2026-11-27T12:00:00Z",
  "temperatureC": 28.5,
  "humidityPct": 62.4,
  "gasResistanceOhm": 125000,
  "pressureHpa": 1012.4,
  "mq2Raw": 315,
  "buzzer": false
}
~~~

All keys above required. Optional deliveryId is a UUID assertion. Reject unrecognized fields, unsupported schema versions, retained publishes, invalid UTF-8/JSON, payload >4 KiB, incorrect scalar types or unknown/disabled device. Boot UUID changes at simulator restart, sequence starts at zero and increases, with gaps allowed (max Number.MAX_SAFE_INTEGER). Replay preserves original boot, sequence and capture time. Capture time must have an offset; reject future captures beyond 5 s clock tolerance. Temperature is air temperature in °C, humidity 0–100%, pressure positive hPa, gas resistance ≥0 ohms, MQ-2 integer 0..configured adcMax. Allow null for each failed numeric sensor, mark DEGRADED. Buzzer is boolean; persist the reported state. Pressure, resistance and raw ADC are observations; gas identification and microbiological conclusions are unsupported.

## Ingestion sequence

1. Stamp receivedAt on arrival, verify size, schema, broker ACL configuration and topic/device equality. Reject malformed data with a bounded metric and redacted reason.
2. Resolve assignment covering capturedAt in [start,end); require capture during monitored custody, verify optional deliveryId. Unknown assignment or mismatch is discarded. Allow replay for closed assignments inside telemetry retention. A code reused on a new delivery must never move old readings to it.
3. Insert under unique (deviceId,bootId,sequence); identical duplicates have no side effects. Conflicting content for the same identity is discarded and counted. Set quality and immutable receivedAt. Advance live snapshot only for newer capture order (capturedAt,bootId,sequence) on current active assignment. Cap freshness reference at server now. Historical replay cannot refresh connectivity or resume custody.
4. Evaluate on server under delivery lock. Record incident and transition together. Emit only after commit. Valid late critical evidence opens a review incident on the original delivery; hold if still in monitored custody, preserve terminal outcome otherwise. Late data never rewrites previous evaluations or clears a hold.
5. Freshness uses age of latest complete capture; until first reading use pickup time for grace period. No data → UNKNOWN; any missing required sensor → UNKNOWN and critical monitoring-loss hold immediately. At age ≥45 s without fresh complete data mark STALE and enter HOLD (scheduler within 5 s; receipt checks deadline synchronously). Offline indication marks connectivity OFFLINE and loss of monitoring causes hold. Return of data updates connectivity but does not clear hold. Malformed traffic cannot reset timer.

## Demonstration rules and simulator acceptance

Pin immutable DEMO-1 per category at pickup. For deterministic tests only: air temperature ≥30 °C for two consecutive fresh complete samples ≤20 s apart opens WARNING. Three consecutive such samples ≥35 °C open CRITICAL and HOLD. A ≥25% drop in gas resistance relative to the preceding positive complete sample within 20 s opens WARNING. Buzzer is displayed independently. These invented values exercise software behavior; no field handling limits are implied. Time at or past declared use-by creates a critical expiry hold that cannot resume. Treat a warning as open until documented admin resolution. Priority is HOLD, UNKNOWN, WARNING, MONITORING; show connectivity and quality separately even during hold. Record evaluated rule ID, cause and evidence reading. One incident per open cause; acknowledge preserves hold. Admin resolution requires inspection and addresses cause; explicit resume revalidates all blockers.

Node.js simulator inputs: broker endpoint, credential secret reference, registered UUID, interval, deterministic scenario/seed and count. Start only against allowlisted demo environment. Scenarios: steady complete readings; ramp through warning/critical; gas step; null sensor; paused stream; repeated sequence; delayed/out-of-order; disconnect with buffer and reconnect; new boot ID resetting sequence. Use a bounded queue (default 200), count dropped oldest on overflow, replay oldest first preserving capture time. Exponential reconnect with jitter capped at 60 s. Print only scenario, counters and generated IDs. Simulate local buzzer and local buffering during disconnect. Physical alarm actuation and firmware are future interface obligations. Acceptance requires one hundred unique valid messages persisted once, correct incident count, visible simulated label and isolation from production.
