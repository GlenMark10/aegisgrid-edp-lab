import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { TelemetryBroker, startBroker } from '../src/server/TelemetryBroker.js';

const goodPacket = { sensorId: 'pump-1', reading: 150, unit: 'psi' };

describe('TelemetryBroker validation and routing (Lesson 20)', () => {
  test('invalid packets emit an explicit error event carrying a descriptive TypeError', () => {
    const badPackets = [
      [null, /packet must be an object/],
      ['text', /packet must be an object/],
      [{ reading: 1, unit: 'psi' }, /sensorId/],
      [{ sensorId: 'a', reading: '5', unit: 'psi' }, /reading/],
      [{ sensorId: 'a', reading: NaN, unit: 'psi' }, /reading/],
      [{ sensorId: 'a', reading: 5 }, /unit/],
    ];

    for (const [packet, pattern] of badPackets) {
      const broker = new TelemetryBroker();
      const onError = mock.fn();
      broker.on('error', onError);

      assert.equal(broker.ingestPacket(packet), false);

      assert.equal(onError.mock.callCount(), 1);
      const err = onError.mock.calls[0].arguments[0];
      assert.ok(err instanceof TypeError);
      assert.match(err.message, pattern);
    }
  });

  test('without an error listener the emit throws (why a fallback handler is required)', () => {
    const broker = new TelemetryBroker();
    assert.throws(() => broker.ingestPacket({}), TypeError);
  });

  test('startBroker attaches a safe default handler so bad input never crashes', () => {
    const logger = mock.fn();
    const broker = startBroker({ logger });

    assert.doesNotThrow(() => broker.ingestPacket({ sensorId: 'x' }));
    assert.equal(logger.mock.callCount(), 1);
    assert.match(logger.mock.calls[0].arguments[0], /TypeError/);
  });

  test('routes critical and normal readings to the right topics (threshold is inclusive)', () => {
    const broker = startBroker({ criticalThreshold: 100, logger: () => {} });
    const critical = mock.fn();
    const normal = mock.fn();
    broker.on('telemetry:critical', critical);
    broker.on('telemetry:normal', normal);

    broker.ingestPacket({ sensorId: 'a', reading: 100, unit: 'psi' });
    broker.ingestPacket({ sensorId: 'b', reading: 99.9, unit: 'psi' });

    assert.equal(critical.mock.callCount(), 1);
    assert.equal(critical.mock.calls[0].arguments[0].sensorId, 'a');
    assert.equal(normal.mock.callCount(), 1);
    assert.equal(normal.mock.calls[0].arguments[0].sensorId, 'b');
  });
});

describe('TelemetryBroker cleanup (Lesson 21)', () => {
  test('shutdown() removes every listener and ignores later packets', () => {
    const broker = startBroker({ forwardUrl: 'http://example.test/ingest', logger: () => {} });
    const critical = mock.fn();
    broker.on('telemetry:critical', critical);
    assert.equal(broker.listenerCount('telemetry:critical'), 2, 'user + internal forwarder');

    broker.shutdown();

    assert.equal(broker.listenerCount('telemetry:critical'), 0);
    assert.deepEqual(broker.eventNames(), []);
    assert.equal(broker.ingestPacket(goodPacket), false);
    assert.equal(critical.mock.callCount(), 0);
  });
});

describe('Async boundary and network stubs (Lesson 22)', () => {
  test('HTTP 200: critical packet is forwarded and forward:ok is emitted', async (t) => {
    const fetchStub = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200 }));
    const broker = startBroker({ forwardUrl: 'http://example.test/ingest', logger: () => {} });

    const done = once(broker, 'forward:ok');
    broker.ingestPacket(goodPacket);
    const [packet, status] = await done;

    assert.equal(status, 200);
    assert.equal(packet.sensorId, 'pump-1');
    assert.equal(fetchStub.mock.callCount(), 1);
    const [url, init] = fetchStub.mock.calls[0].arguments;
    assert.equal(url, 'http://example.test/ingest');
    assert.equal(init.method, 'POST');
    assert.equal(JSON.parse(init.body).reading, 150);

    broker.shutdown();
  });

  test('HTTP 500: forwardPacket resolves ok:false and emits forward:failed', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 500 }));
    const broker = startBroker({ forwardUrl: 'http://example.test/ingest', logger: () => {} });

    const failed = once(broker, 'forward:failed');
    const result = await broker.forwardPacket(goodPacket);
    const [error] = await failed;

    assert.equal(result.ok, false);
    assert.equal(result.status, 500);
    assert.match(error.message, /HTTP 500/);

    broker.shutdown();
  });

  test('network failure: fetch rejection is reported, never thrown', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => {
      throw new Error('ECONNRESET');
    });
    const broker = startBroker({ forwardUrl: 'http://example.test/ingest', logger: () => {} });

    const failed = once(broker, 'forward:failed');
    broker.ingestPacket(goodPacket); // fire-and-forget path through the critical listener
    const [error] = await failed;

    assert.match(error.message, /ECONNRESET/);
    assert.equal(error.cause.message, 'ECONNRESET');

    broker.shutdown();
  });

  test('normal readings are never forwarded', async (t) => {
    const fetchStub = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200 }));
    const broker = startBroker({ forwardUrl: 'http://example.test/ingest', logger: () => {} });

    broker.ingestPacket({ sensorId: 'calm', reading: 5, unit: 'psi' });
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(fetchStub.mock.callCount(), 0);
    broker.shutdown();
  });
});
