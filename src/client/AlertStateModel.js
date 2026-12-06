/**
 * @file Client-side domain model for AegisGrid alerts (Lesson 19).
 *
 * This module deliberately contains ZERO DOM or view references. It only
 * extends the native EventTarget and communicates through synchronous
 * CustomEvent dispatches, so any view (or test) can subscribe to it.
 */

/**
 * Standardized event names. Using constants instead of string literals
 * prevents silent typo mismatches between emitters and listeners.
 * @readonly
 * @enum {string}
 */
export const EVENTS = Object.freeze({
  ALERT_TRIGGERED: 'alert:triggered',
  ALERT_RESOLVED: 'alert:resolved',
});

/**
 * Allowed alert severities.
 * @type {ReadonlyArray<string>}
 */
export const SEVERITIES = Object.freeze(['info', 'warning', 'critical']);

/**
 * @typedef {Object} AlertDetail
 * @property {string} incidentId - Unique incident identifier.
 * @property {'info'|'warning'|'critical'} severity - Alert severity.
 * @property {string} message - Human-readable (untrusted) message.
 * @property {number} timestamp - Epoch milliseconds when the alert was raised.
 */

/**
 * Holds active alert state and announces changes as CustomEvents.
 * @extends EventTarget
 */
export class AlertStateModel extends EventTarget {
  /** @type {Map<string, AlertDetail>} */
  #alerts = new Map();

  /**
   * Record a new alert and synchronously dispatch `alert:triggered`.
   * The event bubbles, is cancelable, and carries a structured `detail`.
   *
   * @param {string} incidentId - Unique incident identifier.
   * @param {'info'|'warning'|'critical'} severity - Alert severity.
   * @param {string} message - Alert message (treated as untrusted text).
   * @returns {AlertDetail} The detail payload that was dispatched.
   * @throws {TypeError} If any argument is invalid.
   */
  triggerAlert(incidentId, severity, message) {
    if (typeof incidentId !== 'string' || incidentId.trim() === '') {
      throw new TypeError('incidentId must be a non-empty string');
    }
    if (!SEVERITIES.includes(severity)) {
      throw new TypeError(`severity must be one of: ${SEVERITIES.join(', ')}`);
    }
    if (typeof message !== 'string') {
      throw new TypeError('message must be a string');
    }

    const detail = Object.freeze({
      incidentId,
      severity,
      message,
      timestamp: Date.now(),
    });
    this.#alerts.set(incidentId, detail);

    this.dispatchEvent(
      new CustomEvent(EVENTS.ALERT_TRIGGERED, {
        detail,
        bubbles: true,
        cancelable: true,
      }),
    );
    return detail;
  }

  /**
   * Resolve an active alert and synchronously dispatch `alert:resolved`
   * carrying the resolved incident ID. Unknown IDs are ignored.
   *
   * @param {string} incidentId - Incident to resolve.
   * @returns {boolean} True if an active alert was resolved, otherwise false.
   */
  resolveAlert(incidentId) {
    if (!this.#alerts.delete(incidentId)) {
      return false;
    }
    this.dispatchEvent(
      new CustomEvent(EVENTS.ALERT_RESOLVED, {
        detail: Object.freeze({ incidentId, timestamp: Date.now() }),
        bubbles: true,
        cancelable: true,
      }),
    );
    return true;
  }

  /**
   * Snapshot of currently active alerts, oldest first.
   * @returns {AlertDetail[]}
   */
  getActiveAlerts() {
    return [...this.#alerts.values()];
  }

  /**
   * Whether an incident is currently active.
   * @param {string} incidentId
   * @returns {boolean}
   */
  isActive(incidentId) {
    return this.#alerts.has(incidentId);
  }
}
