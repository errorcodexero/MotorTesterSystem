import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

interface RobotConnection {
  address: string;
  connected: boolean;
}

declare global {
  interface Window {
    motorTester: {
      login(email: string, password: string): Promise<{ user: unknown }>;
      listMotors(): Promise<Array<{ id?: number | string; name: string; number?: number }>>;
      newMotor(): Promise<{ id?: number | string; name: string; number?: number } | string>;
      submitResult(motorName: string, csvRows: string[], testedAt: string): Promise<unknown>;
      startTest(motorName: string, requestId: string): Promise<void>;
      getStatus(): Promise<{
        state: string; error: string; csvRows: string[]; requestId: string;
        progress: string; percent: number; protocol: string; robotVersion: string;
      }>;
      onStatus(callback: (status: unknown) => void): () => void;
      getConnection(): Promise<RobotConnection>;
      onConnection(callback: (connection: RobotConnection) => void): () => void;
    };
  }
}

@Component({
  imports: [FormsModule],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly loggedIn = signal(false);
  protected readonly statusMessage = signal('');
  protected readonly motors = signal<Array<{ id?: number | string; name: string; number?: number }>>([]);
  protected readonly testStatus = signal('disabled');
  protected readonly testError = signal('');
  protected readonly testProgress = signal('');
  protected readonly testPercent = signal(0);
  protected readonly protocol = signal('ok');
  protected readonly csvRows = signal<string[]>([]);
  protected readonly newMotorName = signal('');
  protected readonly submitting = signal(false);
  protected readonly uploadFailed = signal(false);
  protected readonly awaitingResult = signal(false);
  protected readonly connection = signal<RobotConnection>({ address: '', connected: false });
  protected readonly activeTab = signal<'new' | 'test'>('new');

  email = '';
  password = '';
  selectedMotor = '';
  private pendingTest: {
    motorName: string; testedAt: string; address: string; requestId: string; csvRows?: string[];
  } | null = null;

  constructor() {
    const updateConnection = (connection: RobotConnection) => {
      this.connection.set(connection);
    };
    window.motorTester.onConnection(updateConnection);
    void window.motorTester.getConnection().then(updateConnection);
    window.motorTester.onStatus((value) => {
      const next = value as {
        state: string; error: string; csvRows: string[]; requestId: string;
        progress?: string; percent?: number; protocol?: string;
      };
      this.protocol.set(next.protocol ?? 'ok');
      this.testStatus.set(next.state);
      this.testProgress.set(next.progress ?? '');
      this.testPercent.set(next.percent ?? 0);
      this.testError.set(next.error ?? '');
      this.csvRows.set(next.csvRows ?? []);
      if (!this.pendingTest || this.connection().address !== this.pendingTest.address ||
          next.requestId !== this.pendingTest.requestId) return;
      if (next.error && !next.csvRows?.length) {
        this.pendingTest = null;
        this.awaitingResult.set(false);
        return;
      }
      if (next.csvRows?.length && !this.submitting() && !this.uploadFailed()) {
        this.pendingTest.csvRows = [...next.csvRows];
        void this.submitTestResult();
      }
    });
  }

  async login() {
    this.statusMessage.set('Signing in...');
    try {
      await window.motorTester.login(this.email, this.password);
      this.loggedIn.set(true);
      this.statusMessage.set('');
      await this.refreshMotors();
    } catch (error) {
      this.statusMessage.set(error instanceof Error ? error.message : 'Login failed');
    }
  }

  async refreshMotors() {
    try {
      const motors = await window.motorTester.listMotors();
      this.motors.set(motors);
      if (!this.selectedMotor && motors.length > 0) {
        this.selectedMotor = this.motorName(motors[0]);
      }
    } catch (error) {
      this.statusMessage.set(error instanceof Error ? error.message : 'Could not load motors');
    }
  }

  async createNewMotor() {
    try {
      const motor = await window.motorTester.newMotor();
      const name = typeof motor === 'string' ? motor : this.motorName(motor);
      this.newMotorName.set(name);
      await this.refreshMotors();
      this.statusMessage.set(`New motor number: ${name}`);
    } catch (error) {
      this.statusMessage.set(error instanceof Error ? error.message : 'Could not create motor');
    }
  }

  async startTest() {
    if (this.pendingTest) return;
    if (!this.selectedMotor) {
      this.statusMessage.set('Select a motor before starting');
      return;
    }
    this.pendingTest = {
      motorName: this.selectedMotor,
      testedAt: new Date().toISOString(),
      address: this.connection().address,
      requestId: crypto.randomUUID(),
    };
    this.awaitingResult.set(true);
    this.uploadFailed.set(false);
    this.testError.set('');
    this.statusMessage.set('');
    try {
      await window.motorTester.startTest(this.selectedMotor, this.pendingTest.requestId);
    } catch (error) {
      this.pendingTest = null;
      this.awaitingResult.set(false);
      this.statusMessage.set(error instanceof Error ? error.message : 'Could not start test');
    }
  }

  protected selectTab(tab: 'new' | 'test', button: HTMLButtonElement, event: Event) {
    event.preventDefault();
    this.activeTab.set(tab);
    button.focus();
  }

  async submitTestResult() {
    const pending = this.pendingTest;
    if (!pending?.csvRows?.length || this.submitting()) return;
    this.submitting.set(true);
    this.uploadFailed.set(false);
    try {
      await window.motorTester.submitResult(pending.motorName, pending.csvRows, pending.testedAt);
      this.pendingTest = null;
      this.awaitingResult.set(false);
      this.statusMessage.set(`Test results submitted for ${pending.motorName}`);
    } catch (error) {
      this.uploadFailed.set(true);
      this.statusMessage.set(error instanceof Error ? error.message : 'Could not submit test results');
    } finally {
      this.submitting.set(false);
    }
  }

  motorName(motor: { name: string; number?: number }): string {
    return motor.name || (motor.number != null ? String(motor.number) : '');
  }
}
