/**
 * @file Node.js telemetry ingestion broker (Lessons 20 & 21).
 *
 * Sensors hand packets to ingestPacket(). The broker validates them and
 * announces the outcome through an EventEmitter:
 *
 *   'error'              invalid packet (TypeError)  -> MUST have a listener
 *   'telemetry:critical' valid, reading >= threshold
 *   'telemetry:normal'   valid, reading <  threshold
 *   'forward:ok'         critical packet forwarded (HTTP 2xx)
 *   'forward:failed'     forwarding failed (HTTP error or network failure)
 */
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {Object} SensorPacket
 * @property {string} sensorId - Non-empty sensor identifier.
 * @property {number} reading - Finite numeric reading.
 * @property {string} unit - Non-empty unit label (e.g. "psi").
 */

/**
 * @typedef {Object} BrokerOptions
 * @property {number} [criticalThreshold=100] - Readings at or above this are critical.
 * @property {string} [forwardUrl] - If set, critical packets are POSTed here.
 */

/**
 * Event-driven ingestion worker for field sensor telemetry.
 * @extends EventEmitter
 */
export class TelemetryBroker extends EventEmitter {
  /**
   * @param {BrokerOptions} [options]
   */
  constructor({ criticalThreshold = 100, forwardUrl } = {}) {
    super();
    this.criticalThreshold = criticalThreshold;
    this.forwardUrl = forwardUrl;
    this._closed = false;

    // Cached reference so shutdown() can remove exactly this listener with .off().
    this._onCritical = (packet) => {
      // forwardPacket() never rejects, so this fire-and-forget call is safe.
      this.forwardPacket(packet);
    };
    if (forwardUrl) {
      this.on('telemetry:critical', this._onCritical);
    }
  }

  /**
   * Validate a packet and emit the matching event.
   * Invalid packets emit an explicit 'error' event with a descriptive TypeError.
   *
   * @param {SensorPacket} packet
   * @returns {boolean} True if the packet was valid and processed.
   */
  ingestPacket(packet) {
    if (this._closed) return false;

    const problem = TelemetryBroker.validate(packet);
    if (problem) {
      // Throws if no 'error' listener is attached - see startBroker().
      this.emit('error', new TypeError(`Invalid telemetry packet: ${problem}`));
      return false;
    }

    const payload = Object.freeze({
      sensorId: packet.sensorId,
      reading: packet.reading,
      unit: packet.unit,
      receivedAt: Date.now(),
    });
    const topic = payload.reading >= this.criticalThreshold ? 'telemetry:critical' : 'telemetry:normal';
    this.emit(topic, payload);
    return true;
  }

  /**
   * Describe the first validation problem with a packet, if any.
   * @param {unknown} packet
   * @returns {string|null} Problem description, or null when valid.
   */
  static validate(packet) {
    if (packet === null || typeof packet !== 'object') return 'packet must be an object';
    if (typeof packet.sensorId !== 'string' || packet.sensorId.trim() === '') {
      return 'sensorId must be a non-empty string';
    }
    if (typeof packet.reading !== 'number' || !Number.isFinite(packet.reading)) {
      return 'reading must be a finite number';
    }
    if (typeof packet.unit !== 'string' || packet.unit.trim() === '') {
      return 'unit must be a non-empty string';
    }
    return null;
  }

  /**
   * POST a packet to the configured forwardUrl using global fetch.
   * Never rejects: outcomes are reported via the returned object and the
   * 'forward:ok' / 'forward:failed' events.
   *
   * @param {object} packet - Packet to forward as JSON.
   * @returns {Promise<{ok: boolean, status: number|null, error?: Error}>}
   */
  async forwardPacket(packet) {
    let outcome;
    try {
      const response = await globalThis.fetch(this.forwardUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(packet),
      });
      outcome = response.ok
        ? { ok: true, status: response.status }
        : { ok: false, status: response.status, error: new Error(`Forward failed with HTTP ${response.status}`) };
    } catch (cause) {
      outcome = { ok: false, status: null, error: new Error(`Forward failed: ${cause.message}`, { cause }) };
    }

    // Emit outside the try block so a throwing listener is not mistaken for a network error.
    if (outcome.ok) {
      this.emit('forward:ok', packet, outcome.status);
    } else {
      this.emit('forward:failed', outcome.error, packet);
    }
    return outcome;
  }

  /**
   * Release every listener so nothing lingers (avoids
   * MaxListenersExceededWarning in long-running or restarted workers).
   * After shutdown, ingestPacket() ignores input.
   * @returns {void}
   */
  shutdown() {
    this._closed = true;
    this.off('telemetry:critical', this._onCritical);
    this.removeAllListeners();
  }
}

/**
 * Runner helper: create a broker with a safe default 'error' handler so a bad
 * sensor payload is logged instead of crashing the Node process.
 *
 * @param {BrokerOptions & {logger?: (...args: unknown[]) => void}} [options]
 * @returns {TelemetryBroker}
 */
export function startBroker({ logger = console.error, ...options } = {}) {
  const broker = new TelemetryBroker(options);
  broker.on('error', (err) => logger(`[broker] ${err.name}: ${err.message}`));
  return broker;
}

// Demo runner: `npm start`
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const broker = startBroker({ criticalThreshold: 90 });
  broker.on('telemetry:critical', (p) => console.log('CRITICAL', p.sensorId, p.reading, p.unit));
  broker.on('telemetry:normal', (p) => console.log('normal  ', p.sensorId, p.reading, p.unit));

  broker.ingestPacket({ sensorId: 'pump-1', reading: 42, unit: 'psi' });
  broker.ingestPacket({ sensorId: 'pump-2', reading: 120, unit: 'psi' });
  broker.ingestPacket({ sensorId: '', reading: 'oops' }); // logged, process survives
  broker.shutdown();
  console.log('Broker shut down cleanly.');
}
