const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MotorTesterConnection } = require('../../dist-electron/networktables');
const { Nt4Client, POLL_MS } = require('../../dist-electron/nt4');
const { WebSocketServer } = require('ws');
const { decodeMulti, encode } = require('@msgpack/msgpack');

test('switches targets, isolates updates and routes starts to the selected connection', (t) => {
  const clients = new Map();
  const statuses = [];
  const service = new MotorTesterConnection(
    () => {},
    (value) => statuses.push(value),
    (address, listener) => {
      const client = {
        sent: {},
        closed: false,
        setString(topic, value) { this.sent[topic.split('/').pop()] = value; },
        close() { this.closed = true; },
        connect(connected) { listener.connection(connected); },
        receive(name, value) { listener.value(`/MotorTester/${name}`, value); },
      };
      clients.set(address, client);
      return client;
    },
  );
  t.after(() => service.dispose());

  service.connect('127.0.0.1');
  const simulator = clients.get('127.0.0.1');
  assert.throws(() => service.start('M1'), /Connect to/);
  simulator.connect(true);
  assert.throws(() => service.start('M1'), /autonomous mode/);
  simulator.receive('Status', 'teleop');
  assert.throws(() => service.start('M1'), /autonomous mode/);
  simulator.receive('Status', 'autonomous');
  service.start('M1', 'rejected');
  simulator.receive('Error', 'Enter a valid motor name');
  assert.equal(service.getStatus().state, 'autonomous');
  service.start('M1', 'request-1');
  assert.deepEqual(simulator.sent, { MotorName: 'M1', Command: 'start:request-1' });
  simulator.receive('Status', 'running');
  simulator.receive('Progress', '3.0 V, load');
  simulator.receive('Percent', 62);
  assert.equal(service.getStatus().progress, '3.0 V, load');
  assert.equal(service.getStatus().percent, 62);
  simulator.receive('Result', ['stale', 'old']);
  assert.deepEqual(service.getStatus().csvRows, []);
  simulator.receive('Result', ['request-1', 'voltage', '3']);
  assert.deepEqual(service.getStatus().csvRows, ['voltage', '3']);

  service.connect('172.22.11.2');
  const robot = clients.get('172.22.11.2');
  assert.equal(simulator.closed, true);
  simulator.receive('Status', 'complete');
  assert.equal(service.getStatus().state, 'disabled');
  robot.connect(true);
  robot.receive('Status', 'autonomous');
  service.start('M2');
  assert.equal(robot.sent.MotorName, 'M2');
  assert.equal(simulator.sent.MotorName, 'M1');
  robot.connect(false);
  assert.equal(service.getStatus().state, 'disabled');

  service.connect('127.0.0.1');
  const again = clients.get('127.0.0.1');
  again.connect(true);
  again.receive('Result', ['request-1', 'voltage', '3']);
  assert.deepEqual(service.getStatus().csvRows, ['voltage', '3']);
  assert.ok(statuses.some((value) => value.state === 'running'));
});

// Behaves like the parts of the roboRIO's NT4 server that the app relies on.
function makeServer(port) {
  const server = new WebSocketServer({ host: '127.0.0.1', port });
  const ids = { '/MotorTester/Status': 1 };
  server.state = 'disabled';
  server.frames = [];
  server.on('connection', (socket) => {
    socket.on('message', (data, binary) => {
      if (binary) {
        for (const frame of decodeMulti(data)) {
          if (frame[0] === -1) socket.send(encode([-1, 1000, 2, frame[3]]));
          else server.frames.push(frame);
        }
        return;
      }
      for (const { method, params } of JSON.parse(data.toString())) {
        if (method === 'subscribe' && params.topics.includes('/MotorTester/Status')) {
          socket.send(JSON.stringify([{
            method: 'announce',
            params: { name: '/MotorTester/Status', id: ids['/MotorTester/Status'], type: 'string' },
          }]));
          socket.send(encode([ids['/MotorTester/Status'], 1000, 4, server.state]));
        }
      }
    });
  });
  server.stop = async () => {
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  };
  return server;
}

async function waitFor(predicate, timeout = POLL_MS + 2000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for NetworkTables');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test('connects before the server starts, polls the status and recovers from a restart', async () => {
  const probe = makeServer(0);
  await new Promise((resolve) => probe.once('listening', resolve));
  const { port } = probe.address();
  await probe.stop();

  let connected = false;
  let state;
  const client = new Nt4Client(
    `ws://127.0.0.1:${port}/nt/test`,
    [],
    ['/MotorTester/Command'],
    '/MotorTester/Status',
    {
      connection: (value) => { connected = value; },
      value: (_topic, value) => { state = value; },
    },
  );
  let server;
  try {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(connected, false);

    for (const run of ['first', 'restarted']) {
      server = makeServer(port);
      await waitFor(() => connected && state === 'disabled');
      // The fake server never pushes changes, so only polling can see this one.
      server.state = 'autonomous';
      await waitFor(() => state === 'autonomous');
      client.setString('/MotorTester/Command', run);
      await waitFor(() => server.frames.some((frame) => frame[3] === run));
      await server.stop();
      server = undefined;
      await waitFor(() => !connected);
      state = undefined;
    }
  } finally {
    client.close();
    await server?.stop();
  }
});

test('reports missing, supported and newer robot protocol versions and re-checks every second', async () => {
  let listener;
  const refreshed = [];
  const service = new MotorTesterConnection(() => {}, () => {}, (_address, l) => {
    listener = l;
    return { setString() {}, close() {}, refresh: (topic) => refreshed.push(topic) };
  });
  service.connect('127.0.0.1');
  listener.connection(true);
  assert.equal(service.getStatus().protocol, 'missing');
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.deepEqual(refreshed, ['/MotorTester/ProtocolVersion']);

  listener.value('/MotorTester/ProtocolVersion', '1.0');
  assert.equal(service.getStatus().protocol, 'ok');
  listener.value('/MotorTester/ProtocolVersion', '1.1');
  assert.equal(service.getStatus().protocol, 'newer');
  listener.value('/MotorTester/ProtocolVersion', '0.9');
  assert.equal(service.getStatus().protocol, 'ok');
  listener.connection(false);
  assert.equal(service.getStatus().protocol, 'missing');
  service.dispose();
});
