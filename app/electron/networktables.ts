import { randomUUID } from 'node:crypto';
import { Nt4Client, NtClient, NtListener } from './nt4';

export interface TestStatus {
  state: string;
  error: string;
  csvRows: string[];
  requestId: string;
  progress: string;
  percent: number;
  robotVersion: string;
  protocol: ProtocolState;
}

/** Newest robot/app protocol version this app understands; older robot versions stay supported. */
export const SUPPORTED_PROTOCOL_VERSION = '1.0';
export const VERSION_CHECK_MS = 1000;

export type ProtocolState = 'ok' | 'missing' | 'newer';

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return Math.sign(diff);
  }
  return 0;
}

export interface ConnectionStatus {
  address: string;
  connected: boolean;
}

const VERSION = '/MotorTester/ProtocolVersion';
const STATUS = '/MotorTester/Status';
const ERROR = '/MotorTester/Error';
const RESULT = '/MotorTester/Result';
const PROGRESS = '/MotorTester/Progress';
const PERCENT = '/MotorTester/Percent';
const COMMAND = '/MotorTester/Command';
const MOTOR_NAME = '/MotorTester/MotorName';
const STATES = ['disabled', 'teleop', 'autonomous', 'running', 'complete'];

export class MotorTesterConnection {
  private client?: NtClient;
  private connection: ConnectionStatus = { address: '', connected: false };
  private status: Omit<TestStatus, 'robotVersion' | 'protocol'> = {
    state: 'disabled', error: '', csvRows: [], requestId: '', progress: '', percent: 0,
  };
  private robotState = 'disabled';
  private robotVersion = '';
  private versionTimer?: ReturnType<typeof setInterval>;
  private readonly requestIds = new Map<string, string>();

  constructor(
    private readonly onConnection: (connection: ConnectionStatus) => void,
    private readonly onStatus: (status: TestStatus) => void,
    private readonly createClient = (address: string, listener: NtListener): NtClient =>
      new Nt4Client(
        `ws://${address}:5810/nt/motor-tester`,
        [ERROR, RESULT, PROGRESS, PERCENT, VERSION],
        [COMMAND, MOTOR_NAME],
        STATUS,
        listener,
      ),
  ) {}

  getConnection(): ConnectionStatus {
    return { ...this.connection };
  }

  getStatus(): TestStatus {
    return {
      ...this.status,
      csvRows: [...this.status.csvRows],
      robotVersion: this.robotVersion,
      protocol: this.protocolState(),
    };
  }

  private protocolState(): ProtocolState {
    if (!this.robotVersion) return 'missing';
    return compareVersions(this.robotVersion, SUPPORTED_PROTOCOL_VERSION) > 0 ? 'newer' : 'ok';
  }

  dispose(): void {
    clearInterval(this.versionTimer);
    this.versionTimer = undefined;
    this.client?.close();
    this.client = undefined;
  }

  connect(address: string): void {
    address = address.trim();
    if (!address) throw new Error('Enter a NetworkTables address');
    if (this.client && this.connection.address === address) return;

    this.dispose();
    this.robotState = 'disabled';
    this.robotVersion = '';
    this.status = {
      state: 'disabled', error: '', csvRows: [], requestId: '', progress: '', percent: 0,
    };
    this.onStatus(this.getStatus());
    this.connection = { address, connected: false };
    this.onConnection(this.getConnection());

    const client: NtClient = this.createClient(address, {
      connection: (connected) => {
        if (this.client !== client) return;
        this.connection = { address, connected };
        if (!connected) {
          this.robotState = 'disabled';
          this.robotVersion = '';
          this.updateStatus({ state: 'disabled', progress: '', percent: 0 });
        }
        this.onConnection(this.getConnection());
      },
      value: (topic, value) => {
        if (this.client === client) this.receive(topic, value);
      },
    });
    this.client = client;
    // Until the robot publishes its protocol version, ask for it every second.
    this.versionTimer = setInterval(() => {
      if (this.connection.connected && !this.robotVersion) client.refresh?.(VERSION);
    }, VERSION_CHECK_MS);
  }

  start(motorName: string, requestId: string = randomUUID()): void {
    if (!this.client || !this.connection.connected) {
      throw new Error('Connect to the simulator or robot before starting a test');
    }
    if (this.status.state !== 'autonomous' && this.status.state !== 'complete') {
      throw new Error('Robot code must be enabled in autonomous mode to test a motor');
    }
    if (!requestId.trim()) throw new Error('A request ID is required');
    this.requestIds.set(this.connection.address, requestId);
    this.client.setString(MOTOR_NAME, motorName);
    this.client.setString(COMMAND, `start:${requestId}`);
    this.status = {
      state: 'running', error: '', csvRows: [], requestId, progress: '', percent: 0,
    };
    this.onStatus(this.getStatus());
  }

  private receive(topic: string, value: unknown): void {
    if (topic === VERSION) {
      this.robotVersion = String(value ?? '').trim();
      this.updateStatus({});
    } else if (topic === STATUS) {
      this.robotState = STATES.includes(value as string) ? (value as string) : 'disabled';
      this.updateStatus({ state: this.robotState });
    } else if (topic === PROGRESS) {
      this.updateStatus({ progress: String(value ?? '') });
    } else if (topic === PERCENT) {
      this.updateStatus({ percent: Number(value) || 0 });
    } else if (topic === ERROR) {
      const error = String(value ?? '');
      // A rejected start never reaches "running", so fall back to the robot's own state.
      const rejected = error && this.status.state === 'running' &&
        (this.robotState === 'autonomous' || this.robotState === 'complete');
      this.updateStatus(rejected ? { error, state: this.robotState } : { error });
    } else if (topic === RESULT) {
      const requestId = this.requestIds.get(this.connection.address);
      const rows = value as string[];
      if (requestId && rows[0] === requestId) this.updateStatus({ csvRows: rows.slice(1) });
    }
  }

  private updateStatus(update: Partial<TestStatus>): void {
    const requestId = this.requestIds.get(this.connection.address) ?? '';
    this.status = { ...this.status, ...update, requestId };
    this.onStatus(this.getStatus());
  }
}
