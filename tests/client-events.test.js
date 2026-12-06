import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { AlertStateModel, EVENTS } from '../src/client/AlertStateModel.js';
import { IncidentWidget } from '../src/client/IncidentWidget.js';
import { FakeDocument } from './helpers/fakeDom.js';

/** Build a model + widget wired to a fake DOM. */
function setup() {
  const doc = new FakeDocument();
  const host = doc.createElement('section');
  doc.body.appendChild(host);
  const model = new AlertStateModel();
  const widget = new IncidentWidget(model, host, doc);
  return { doc, host, model, widget };
}

describe('AlertStateModel (Lesson 19)', () => {
  test('exposes frozen, standardized event names', () => {
    assert.equal(EVENTS.ALERT_TRIGGERED, 'alert:triggered');
    assert.equal(EVENTS.ALERT_RESOLVED, 'alert:resolved');
    assert.ok(Object.isFrozen(EVENTS));
  });

  test('triggerAlert dispatches a bubbling CustomEvent with structured detail', () => {
    const model = new AlertStateModel();
    let received;
    model.addEventListener(EVENTS.ALERT_TRIGGERED, (e) => { received = e; });

    model.triggerAlert('INC-1', 'critical', 'Pressure spike');

    assert.ok(received instanceof CustomEvent);
    assert.equal(received.bubbles, true);
    assert.deepEqual(
      Object.keys(received.detail).sort(),
      ['incidentId', 'message', 'severity', 'timestamp'],
    );
    assert.equal(received.detail.incidentId, 'INC-1');
    assert.equal(received.detail.severity, 'critical');
    assert.equal(typeof received.detail.timestamp, 'number');
  });

  test('dispatch is synchronous: handlers run before triggerAlert returns', () => {
    const model = new AlertStateModel();
    const order = [];
    model.addEventListener(EVENTS.ALERT_TRIGGERED, () => order.push('handler'));
    model.triggerAlert('INC-2', 'info', 'hello');
    order.push('after');
    assert.deepEqual(order, ['handler', 'after']);
  });

  test('resolveAlert emits alert:resolved with the resolved ID and updates state', () => {
    const model = new AlertStateModel();
    const resolved = mock.fn();
    model.addEventListener(EVENTS.ALERT_RESOLVED, resolved);
    model.triggerAlert('INC-3', 'warning', 'Temp high');
    assert.equal(model.isActive('INC-3'), true);

    assert.equal(model.resolveAlert('INC-3'), true);

    assert.equal(resolved.mock.callCount(), 1);
    assert.equal(resolved.mock.calls[0].arguments[0].detail.incidentId, 'INC-3');
    assert.equal(model.isActive('INC-3'), false);
    assert.deepEqual(model.getActiveAlerts(), []);
  });

  test('resolving an unknown incident emits nothing', () => {
    const model = new AlertStateModel();
    const resolved = mock.fn();
    model.addEventListener(EVENTS.ALERT_RESOLVED, resolved);
    assert.equal(model.resolveAlert('nope'), false);
    assert.equal(resolved.mock.callCount(), 0);
  });

  test('rejects invalid arguments with TypeError', () => {
    const model = new AlertStateModel();
    assert.throws(() => model.triggerAlert('', 'info', 'x'), TypeError);
    assert.throws(() => model.triggerAlert('A', 'severe', 'x'), TypeError);
    assert.throws(() => model.triggerAlert('A', 'info', 42), TypeError);
  });
});

describe('IncidentWidget (Lessons 21, 22 & 23)', () => {
  test('spy: dismiss click calls preventDefault once, resolves the alert, and { once: true } detaches', () => {
    const { model, widget } = setup();
    const resolved = mock.fn();
    model.addEventListener(EVENTS.ALERT_RESOLVED, resolved);
    model.triggerAlert('INC-7', 'critical', 'Pump failure');

    const [button] = widget.root.findAll('button');
    assert.equal(button.listenerCount('click'), 1);

    const spyEvent = { type: 'click', preventDefault: mock.fn() };
    button.dispatchEvent(spyEvent);

    assert.equal(spyEvent.preventDefault.mock.callCount(), 1, 'preventDefault() should be invoked once');
    assert.equal(resolved.mock.callCount(), 1);
    assert.equal(button.listenerCount('click'), 0, '{ once: true } should auto-detach the listener');

    // A second click must not fire the handler again.
    const second = { type: 'click', preventDefault: mock.fn() };
    button.dispatchEvent(second);
    assert.equal(second.preventDefault.mock.callCount(), 0);
    assert.equal(resolved.mock.callCount(), 1);
  });

  test('destroy() prevents subsequent handler execution and clears references', () => {
    const { doc, host, model, widget } = setup();
    model.triggerAlert('INC-8', 'critical', 'before destroy');
    assert.equal(widget.root.findAll('article').length, 1);

    widget.destroy();
    const createdBefore = doc.createdCount;
    model.triggerAlert('INC-9', 'critical', 'after destroy');
    model.resolveAlert('INC-9');

    assert.equal(doc.createdCount, createdBefore, 'no new DOM nodes after destroy()');
    assert.equal(host.children.length, 0, 'widget root removed from the DOM');
    assert.equal(widget.destroyed, true);
    assert.equal(widget.root, null);
    assert.equal(widget._onAlert, null);
    assert.doesNotThrow(() => widget.destroy(), 'destroy() is idempotent');
  });

  test('removeEventListener with the cached reference stops a spy handler', () => {
    const model = new AlertStateModel();
    const spy = mock.fn();
    model.addEventListener(EVENTS.ALERT_TRIGGERED, spy);
    model.triggerAlert('A', 'info', 'one');
    model.removeEventListener(EVENTS.ALERT_TRIGGERED, spy);
    model.triggerAlert('B', 'info', 'two');
    assert.equal(spy.mock.callCount(), 1);
  });

  test('XSS: hostile labels are rendered as text only (innerHTML would throw)', () => {
    const { model, widget } = setup();
    const payload = '<img src=x onerror=alert(1)>';

    model.triggerAlert(payload, 'critical', payload);

    assert.ok(widget.root.textContent.includes(payload), 'payload shown literally');
    assert.equal(widget.root.findAll('img').length, 0, 'no element was created from the payload');
  });

  test('ARIA live region: role="alert" for critical, role="status" for resolved', () => {
    const { model, widget } = setup();
    assert.equal(widget.root.getAttribute('role'), 'status');

    model.triggerAlert('INC-10', 'critical', 'Gas leak');
    assert.equal(widget.root.getAttribute('role'), 'alert');

    model.resolveAlert('INC-10');
    assert.equal(widget.root.getAttribute('role'), 'status');
    assert.match(widget.root.textContent, /Incident INC-10 resolved\./);
  });

  test('keyboard operability: dismiss control is a semantic <button type="button">', () => {
    const { model, widget } = setup();
    model.triggerAlert('INC-11', 'warning', 'Check valve');
    const buttons = widget.root.findAll('button');
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].getAttribute('type'), 'button');
    assert.match(buttons[0].getAttribute('aria-label'), /INC-11/);
  });
});
