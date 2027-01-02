import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { ConnectionStatus } from './networktables';

const execFileAsync = promisify(execFile);
const SSH_OPTIONS = [
  '-o', 'BatchMode=yes',
  '-o', 'StrictHostKeyChecking=accept-new',
  '-o', 'ConnectTimeout=10',
];
const JAVA_COMMAND =
  '/usr/local/frc/JRE/bin/java -XX:+UseSerialGC -Djava.lang.invoke.stringConcat=BC_SB ' +
  '-Djava.library.path=/usr/local/frc/third-party/lib';
const JAR = '/home/lvuser/motor-tester.jar';

type RunCommand = (program: string, args: string[]) => Promise<void>;

async function runCommand(program: string, args: string[]): Promise<void> {
  try {
    await execFileAsync(program, args, { timeout: 120_000, windowsHide: true });
  } catch (error) {
    const failure = error as Error & { stderr?: string };
    throw new Error(failure.stderr?.trim() || failure.message);
  }
}

export class RobotConnectionRequiredError extends Error {
  constructor() {
    super('Robot code can only be deployed when connected to a roboRIO.');
  }
}

export function robotJarPath(
  packaged: boolean,
  appPath: string,
  executablePath: string,
  portableDirectory?: string,
): string {
  return packaged
    ? path.join(portableDirectory || path.dirname(executablePath), 'roborio.jar')
    : path.resolve(appPath, '..', 'roborio', 'build', 'libs', 'roborio.jar');
}

export class RobotDeployer {
  private deploying = false;

  constructor(
    private readonly getConnection: () => ConnectionStatus,
    private readonly robotAddress: string,
    private readonly jarPath: string,
    private readonly run: RunCommand = runCommand,
  ) {}

  private requireRobotConnection(): void {
    const connection = this.getConnection();
    if (!connection.connected || connection.address !== this.robotAddress) {
      throw new RobotConnectionRequiredError();
    }
  }

  async deploy(): Promise<void> {
    this.requireRobotConnection();
    if (this.deploying) throw new Error('Robot code deployment is already in progress.');
    this.deploying = true;
    try {
      const jar = await stat(this.jarPath).catch(() => undefined);
      if (!jar?.isFile()) throw new Error(`Robot code JAR not found: ${this.jarPath}`);
      this.requireRobotConnection();

      const suffix = randomUUID();
      const stagedJar = `/home/lvuser/.motor-tester-${suffix}.jar`;
      const stagedCommand = `/home/lvuser/.robotCommand-${suffix}`;
      const stagedDebugCommand = `/home/lvuser/.robotDebugCommand-${suffix}`;
      const target = `lvuser@${this.robotAddress}`;
      const windows = process.platform === 'win32';
      await this.run(windows ? 'scp.exe' : 'scp', [
        '-O', ...SSH_OPTIONS, this.jarPath, `${target}:${stagedJar}`,
      ]);
      this.requireRobotConnection();
      const command = `${JAVA_COMMAND} -jar ${JAR}`;
      const debugCommand =
        `${JAVA_COMMAND} -XX:+UsePerfData ` +
        `-agentlib:jdwp=transport=dt_socket,address=0.0.0.0:8349,server=y,suspend=y -jar ${JAR}`;
      const script = [
        'set -e',
        `trap 'rm -f ${stagedJar} ${stagedCommand} ${stagedDebugCommand}' EXIT`,
        `printf '%s\\n' '${command}' > ${stagedCommand}`,
        `printf '%s\\n' '${debugCommand}' > ${stagedDebugCommand}`,
        `chmod 755 ${stagedCommand} ${stagedDebugCommand}`,
        `mv -f ${stagedJar} ${JAR}`,
        `mv -f ${stagedCommand} /home/lvuser/robotCommand`,
        `mv -f ${stagedDebugCommand} /home/lvuser/robotDebugCommand`,
      ].join('; ');
      await this.run(windows ? 'ssh.exe' : 'ssh', [...SSH_OPTIONS, target, script]);
    } finally {
      this.deploying = false;
    }
  }
}
