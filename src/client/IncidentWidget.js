/**
 * @file Memory-safe, XSS-safe, accessible alert view (Lessons 21 & 23).
 *
 * Key rules enforced here:
 *  - Bound handler references are cached once in the constructor so the exact
 *    same function can be passed to removeEventListener() later.
 *  - The dismiss button uses { once: true } so it auto-detaches after one click.
 *  - Dynamic strings are only ever assigned through textContent (never innerHTML).
 *  - A live region switches between role="alert" and role="status" (WCAG 4.1.3).
 *  - All controls are native <button> elements (WCAG 2.1.1 keyboard operable).
 */
import { EVENTS } from './AlertStateModel.js';

const KNOWN_LEVELS = new Set(['info', 'warning', 'critical']);

/**
 * Renders incident alerts from an AlertStateModel into the DOM.
 */
export class IncidentWidget {
  /**
   * @param {import('./AlertStateModel.js').AlertStateModel} model - State model to observe.
   * @param {HTMLElement} container - Element the widget appends its root into.
   * @param {Document} [doc=globalThis.document] - Document used to create nodes
   *   (injectable so tests can run without a browser).
   */
  constructor(model, container, doc = globalThis.document) {
    if (!doc) {
      throw new TypeError('IncidentWidget requires a document');
    }
    this._model = model;
    this._container = container;
    this._doc = doc;
    /** @type {Map<string, {el: HTMLElement, button: HTMLElement}> | null} */
    this._items = new Map();
    this._notice = null;
    this._destroyed = false;

    // Cache bound references ONCE (never inline arrows) so they can be removed.
    this._onAlert = this.renderAlert.bind(this);
    this._onResolved = this.renderResolved.bind(this);
    this._onDismiss = this.handleDismiss.bind(this);

    // Live region exists before any content is injected so updates are announced.
    this._root = doc.createElement('div');
    this._root.setAttribute('class', 'incident-widget');
    this._root.setAttribute('role', 'status');
    container.appendChild(this._root);

    model.addEventListener(EVENTS.ALERT_TRIGGERED, this._onAlert);
    model.addEventListener(EVENTS.ALERT_RESOLVED, this._onResolved);
  }

  /** @returns {HTMLElement|null} The widget's root (live region) element. */
  get root() {
    return this._root;
  }

  /** @returns {boolean} True once destroy() has run. */
  get destroyed() {
    return this._destroyed;
  }

  /**
   * Render an incoming `alert:triggered` event.
   * @param {CustomEvent} event
   * @returns {void}
   */
  renderAlert(event) {
    if (this._destroyed) return;
    const { incidentId, severity, message } = event.detail;
    this._removeItem(incidentId);

    const level = KNOWN_LEVELS.has(severity) ? severity : 'info';
    this._setRole(level === 'critical' ? 'alert' : 'status');

    const doc = this._doc;
    const item = doc.createElement('article');
    item.setAttribute('class', `incident incident--${level}`);
    item.setAttribute('data-incident-id', incidentId);

    const label = doc.createElement('strong');
    label.textContent = `${level.toUpperCase()}: `; // textContent only

    const text = doc.createElement('span');
    text.textContent = `${incidentId} \u2014 ${message}`; // untrusted text, never innerHTML

    const button = doc.createElement('button');
    button.setAttribute('type', 'button');
    button.setAttribute('data-incident-id', incidentId);
    button.setAttribute('aria-label', `Dismiss incident ${incidentId}`);
    button.textContent = 'Acknowledge / Dismiss';
    // Auto-detaches after the first click; same cached reference for cleanup.
    button.addEventListener('click', this._onDismiss, { once: true });

    item.appendChild(label);
    item.appendChild(text);
    item.appendChild(button);
    this._root.appendChild(item);
    this._items.set(incidentId, { el: item, button });
  }

  /**
   * Render an incoming `alert:resolved` event as a polite status notice.
   * @param {CustomEvent} event
   * @returns {void}
   */
  renderResolved(event) {
    if (this._destroyed) return;
    const { incidentId } = event.detail;
    this._removeItem(incidentId);
    this._setRole('status');

    if (this._notice) this._notice.remove();
    const notice = this._doc.createElement('p');
    notice.setAttribute('class', 'incident-notice');
    notice.textContent = `Incident ${incidentId} resolved.`;
    this._root.appendChild(notice);
    this._notice = notice;
  }

  /**
   * Handle a click on a dismiss button by resolving the incident in the model.
   * @param {Event} event
   * @returns {void}
   */
  handleDismiss(event) {
    event.preventDefault();
    const target = event.currentTarget ?? event.target;
    const incidentId = target.getAttribute('data-incident-id');
    this._model.resolveAlert(incidentId);
  }

  /**
   * Detach every listener (using the exact cached references), remove the
   * widget's DOM node, and null out references so nothing is retained.
   * Safe to call more than once.
   * @returns {void}
   */
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;

    this._model.removeEventListener(EVENTS.ALERT_TRIGGERED, this._onAlert);
    this._model.removeEventListener(EVENTS.ALERT_RESOLVED, this._onResolved);

    for (const { button } of this._items.values()) {
      button.removeEventListener('click', this._onDismiss);
    }
    this._items.clear();
    this._root.remove();

    this._items = null;
    this._notice = null;
    this._root = null;
    this._model = null;
    this._container = null;
    this._doc = null;
    this._onAlert = null;
    this._onResolved = null;
    this._onDismiss = null;
  }

  /**
   * Switch the live region role (alert for critical, status otherwise).
   * @param {'alert'|'status'} role
   * @private
   */
  _setRole(role) {
    this._root.setAttribute('role', role);
  }

  /**
   * Remove an incident's element and its listener, if present.
   * @param {string} incidentId
   * @private
   */
  _removeItem(incidentId) {
    const entry = this._items.get(incidentId);
    if (!entry) return;
    entry.button.removeEventListener('click', this._onDismiss);
    entry.el.remove();
    this._items.delete(incidentId);
  }
}
