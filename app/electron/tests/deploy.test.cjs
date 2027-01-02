const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { RobotConnectionRequiredError, RobotDeployer, robotJarPath } = require('../../dist-electron/deploy');

const robot = '172.22.11.2';

test('requires a connected roboRIO before accessing files or starting a transfer', async () => {
  for (const connection of [
    { address: robot, connected: false },
    { address: '127.0.0.1', connected: true },
    { address: '', connected: false },
  ]) {
    let called = false;
    const deployer = new RobotDeployer(() => connection, robot, 'missing.jar', async () => { called = true; });
    await assert.rejects(deployer.deploy(), RobotConnectionRequiredError);
    assert.equal(called, false);
  }
});

test('resolves the JAR beside the portable executable or in the development build', () => {
  const root = path.join(os.tmpdir(), 'motor tester');
  assert.equal(
    robotJarPath(true, 'unused', path.join(root, 'extracted', 'app.exe'), root),
    path.join(root, 'roborio.jar'),
  );
  assert.equal(
    robotJarPath(true, 'unused', path.join(root, 'app.exe')),
    path.join(root, 'roborio.jar'),
  );
  assert.equal(
    robotJarPath(false, path.join(root, 'app'), 'unused'),
    path.join(root, 'roborio', 'build', 'libs', 'roborio.jar'),
  );
});

test('uploads the JAR and installs executable roboRIO launch commands', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'robot deploy '));
  try {
    const jar = path.join(dir, 'roborio.jar');
    await writeFile(jar, 'test jar');
    const calls = [];
    const deployer = new RobotDeployer(
      () => ({ address: robot, connected: true }),
      robot,
      jar,
      async (program, args) => { calls.push({ program, args }); },
    );
    await deployer.deploy();
    assert.equal(calls.length, 2);
    assert.match(calls[0].program, /^scp(?:\.exe)?$/);
    assert.ok(calls[0].args.includes('-O'));
    assert.ok(calls[0].args.includes('BatchMode=yes'));
    assert.ok(calls[0].args.includes('StrictHostKeyChecking=accept-new'));
    assert.equal(calls[0].args.at(-2), jar);
    const destination = calls[0].args.at(-1);
    assert.match(destination, /^lvuser@172\.22\.11\.2:\/home\/lvuser\/\.motor-tester-[\da-f-]+\.jar$/);
    assert.match(calls[1].program, /^ssh(?:\.exe)?$/);
    assert.equal(calls[1].args.at(-2), `lvuser@${robot}`);
    const script = calls[1].args.at(-1);
    assert.ok(script.includes(`mv -f ${destination.split(':')[1]} /home/lvuser/motor-tester.jar`));
    assert.match(script, /-Djava\.library\.path=\/usr\/local\/frc\/third-party\/lib/);
    assert.match(script, /-jar \/home\/lvuser\/motor-tester\.jar/g);
    assert.match(script, /mv -f .* \/home\/lvuser\/robotCommand/);
    assert.match(script, /mv -f .* \/home\/lvuser\/robotDebugCommand/);
    assert.match(script, /chmod 755/);
    assert.match(script, /agentlib:jdwp=.*address=0\.0\.0\.0:8349/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('reports missing JAR and does not install commands if upload fails', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'robot deploy '));
  try {
    const jar = path.join(dir, 'roborio.jar');
    let calls = 0;
    const deployer = new RobotDeployer(
      () => ({ address: robot, connected: true }),
      robot,
      jar,
      async () => { calls++; throw new Error('transfer failed'); },
    );
    await assert.rejects(deployer.deploy(), /JAR not found/);
    assert.equal(calls, 0);
    await writeFile(jar, 'test jar');
    await assert.rejects(deployer.deploy(), /transfer failed/);
    assert.equal(calls, 1);
    await assert.rejects(deployer.deploy(), /transfer failed/);
    assert.equal(calls, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('prevents overlapping deployments', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'robot deploy '));
  try {
    const jar = path.join(dir, 'roborio.jar');
    await writeFile(jar, 'test jar');
    let release;
    let started;
    const uploadStarted = new Promise((resolve) => { started = resolve; });
    const upload = new Promise((resolve) => { release = resolve; });
    const deployer = new RobotDeployer(
      () => ({ address: robot, connected: true }),
      robot,
      jar,
      async (program) => {
        if (program.startsWith('scp')) {
          started();
          await upload;
        }
      },
    );
    const first = deployer.deploy();
    await uploadStarted;
    await assert.rejects(deployer.deploy(), /already in progress/);
    release();
    await first;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('does not install the uploaded JAR if the roboRIO disconnects during transfer', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'robot deploy '));
  try {
    const jar = path.join(dir, 'roborio.jar');
    await writeFile(jar, 'test jar');
    let connected = true;
    const calls = [];
    const deployer = new RobotDeployer(
      () => ({ address: robot, connected }),
      robot,
      jar,
      async (program) => { calls.push(program); connected = false; },
    );
    await assert.rejects(deployer.deploy(), RobotConnectionRequiredError);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /^scp(?:\.exe)?$/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
