import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { App } from './app';

describe('App', () => {
  let connectionListener: (connection: { address: string; connected: boolean }) => void;
  let statusListener: (status: {
    state: string; error: string; csvRows: string[]; requestId?: string;
    progress?: string; percent?: number; protocol?: string;
  }) => void;
  const login = vi.fn(async (_email: string, _password: string) => ({ user: {} }));
  const startTest = vi.fn(async (_motorName: string, _requestId: string) => {});
  const newMotor = vi.fn(async () => ({ name: 'M2' }));
  const listMotors = vi.fn(async () => [{ name: 'M1' }]);
  const submitResult = vi.fn(async (_motorName: string, _csvRows: string[], _testedAt: string) => ({}));

  beforeEach(async () => {
    login.mockClear();
    startTest.mockClear();
    newMotor.mockClear();
    listMotors.mockReset();
    listMotors.mockResolvedValue([{ name: 'M1' }]);
    submitResult.mockReset();
    submitResult.mockResolvedValue({});
    Object.defineProperty(window, 'motorTester', {
      configurable: true,
      value: {
        onStatus: (callback: typeof statusListener) => {
          statusListener = (status) => callback({
            ...status,
            protocol: status.protocol ?? 'ok',
            requestId: status.requestId ?? startTest.mock.lastCall?.[1] ?? '',
          });
          return () => {};
        },
        onConnection: (callback: typeof connectionListener) => {
          connectionListener = callback;
          return () => {};
        },
        getConnection: async () => ({ address: '', connected: false }),
        login,
        listMotors,
        newMotor,
        submitResult,
        startTest,
        getStatus: async () => ({ state: 'idle', error: '', csvRows: [] }),
      },
    });
    await TestBed.configureTestingModule({
      imports: [App],
    })
      .compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Motor Tester');
  });

  it('clears the sign-in message on success but shows motor loading errors', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.message')).toBeNull();

    listMotors.mockRejectedValueOnce(new Error('Could not load motors'));
    await fixture.componentInstance.login();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.message').textContent).toContain('Could not load motors');
  });

  it('signs in when Enter is pressed in the password field', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.componentInstance.email = 'user@example.com';
    fixture.componentInstance.password = 'password';
    fixture.nativeElement.querySelector('input[type="password"]')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    expect(login).toHaveBeenCalledOnce();
    expect(login).toHaveBeenCalledWith('user@example.com', 'password');
  });

  it('shows disconnected status without a NetworkTables connection', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    fixture.detectChanges();
    const text = () => fixture.nativeElement.textContent;
    expect(text()).toContain('Status: disconnected');

    connectionListener({ address: '127.0.0.1', connected: true });
    statusListener({ state: 'autonomous', error: '', csvRows: [] });
    fixture.detectChanges();
    expect(text()).toContain('Status: autonomous');

    connectionListener({ address: '127.0.0.1', connected: false });
    fixture.detectChanges();
    expect(text()).toContain('Status: disconnected');
  });

  it('shows test progress only while a test is running', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    connectionListener({ address: '127.0.0.1', connected: true });
    const progress = () => {
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.progress')?.textContent;
    };

    statusListener({ state: 'running', error: '', csvRows: [], progress: '3.0 V, load', percent: 62 });
    expect(progress()).toContain('3.0 V, load');
    expect(fixture.nativeElement.querySelector('progress').value).toBe(62);

    statusListener({ state: 'complete', error: '', csvRows: [], progress: '3.0 V, load' });
    expect(progress()).toBeUndefined();
  });

  it('shows a test tab warning until the robot code reports a supported protocol version', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    statusListener({ state: 'disabled', error: '', csvRows: [], protocol: 'missing' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.version-alert')).toBeNull();
    connectionListener({ address: '127.0.0.1', connected: true });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.version-alert').textContent)
      .toContain('Robo RIO code is loaded');
    expect(fixture.nativeElement.querySelector('.tabs')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#test-motor-panel .version-alert')).not.toBeNull();

    statusListener({ state: 'disabled', error: '', csvRows: [], protocol: 'newer' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.version-alert').textContent)
      .toContain('New version of the application');

    statusListener({ state: 'disabled', error: '', csvRows: [], protocol: 'ok' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.version-alert')).toBeNull();
    expect(fixture.nativeElement.querySelector('.tabs')).not.toBeNull();
  });
  it('asks for a new motor when none are available', async () => {
    listMotors.mockResolvedValueOnce([]);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    connectionListener({ address: '127.0.0.1', connected: true });
    statusListener({ state: 'autonomous', error: '', csvRows: [] });
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const startButton = () => element.querySelector<HTMLButtonElement>('button.primary')!;
    expect(element.querySelector('.no-motors')?.textContent).toContain('create a new motor');
    expect(startButton().disabled).toBe(true);

    await fixture.componentInstance.refreshMotors();
    fixture.detectChanges();
    expect(element.querySelector('.no-motors')).toBeNull();
    expect(startButton().disabled).toBe(false);
  });

  it('disables the motor pulldown and start button while a test is running', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    connectionListener({ address: '127.0.0.1', connected: true });
    const element: HTMLElement = fixture.nativeElement;
    const disabled = async (state: string) => {
      statusListener({ state, error: '', csvRows: [] });
      fixture.detectChanges();
      await fixture.whenStable();
      return [
        element.querySelector('select')!.disabled,
        element.querySelector<HTMLButtonElement>('button.primary')!.disabled,
      ];
    };

    expect(await disabled('running')).toEqual([true, true]);
    expect(await disabled('complete')).toEqual([false, false]);
  });

  it('has no address inputs and keeps the menu-selected connection', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type="url"]')).toBeNull();
    fixture.componentInstance.email = 'user@example.com';
    fixture.componentInstance.password = 'password';
    connectionListener({ address: '127.0.0.1', connected: true });
    statusListener({ state: 'autonomous', error: '', csvRows: [] });
    await fixture.componentInstance.login();
    await fixture.componentInstance.startTest();
    fixture.detectChanges();

    expect(login).toHaveBeenCalledWith('user@example.com', 'password');
    expect(startTest).toHaveBeenCalledWith('M1', expect.any(String));
    expect(fixture.nativeElement.textContent).toContain('(Connected - Simulator)');
    expect(fixture.nativeElement.querySelector('input')).toBeNull();
  });

  it('shows connection status beside the title', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    const title = fixture.nativeElement.querySelector('h1') as HTMLElement;
    expect(title.textContent).toContain('(Not Connected To Robo Rio)');
    connectionListener({ address: '127.0.0.1', connected: true });
    fixture.detectChanges();
    expect(title.textContent).toContain('(Connected - Simulator)');
    connectionListener({ address: '172.22.11.2', connected: true });
    fixture.detectChanges();
    expect(title.textContent).toContain('(Connected - Robo RIO)');
    connectionListener({ address: '172.22.11.2', connected: false });
    fixture.detectChanges();
    expect(title.textContent).toContain('(Not Connected To Robo Rio)');
  });

  it('only enables starting a test when the robot is in enabled autonomous mode', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('#test-motor-tab')!.click();
    fixture.detectChanges();
    const panel = element.querySelector<HTMLElement>('#test-motor-panel')!;
    const button = panel.querySelector<HTMLButtonElement>('.primary')!;
    const message = 'Robot code must be enabled in autonomous mode to test a motor.';
    expect(button.disabled).toBe(true);
    expect(panel.textContent).toContain(message);
    connectionListener({ address: '127.0.0.1', connected: true });
    for (const state of ['disabled', 'teleop'] as const) {
      statusListener({ state, error: '', csvRows: [] });
      fixture.detectChanges();
      expect(button.disabled).toBe(true);
      expect(panel.textContent).toContain(message);
    }
    statusListener({ state: 'autonomous', error: '', csvRows: [] });
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(panel.textContent).not.toContain(message);
    statusListener({ state: 'running', error: '', csvRows: [] });
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    expect(panel.textContent).not.toContain(message);
    statusListener({ state: 'complete', error: '', csvRows: [] });
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    connectionListener({ address: '127.0.0.1', connected: false });
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    expect(panel.textContent).toContain(message);
  });

  it('uploads completed CSV once for the motor captured at start', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    connectionListener({ address: '127.0.0.1', connected: true });
    statusListener({ state: 'autonomous', error: '', csvRows: [] });
    let finishUpload!: (value: object) => void;
    submitResult.mockImplementationOnce(() => new Promise((resolve) => { finishUpload = resolve; }));
    await fixture.componentInstance.startTest();
    fixture.detectChanges();
    const startButton = fixture.nativeElement.querySelector('.primary') as HTMLButtonElement;
    expect(startButton.disabled).toBe(true);
    fixture.componentInstance.selectedMotor = 'M2';
    const csvRows = ['voltage', '3'];
    statusListener({ state: 'complete', error: '', csvRows: [] });
    expect(submitResult).not.toHaveBeenCalled();
    fixture.detectChanges();
    expect(startButton.disabled).toBe(true);
    statusListener({ state: 'complete', error: '', csvRows });
    statusListener({ state: 'complete', error: '', csvRows });
    expect(submitResult).toHaveBeenCalledTimes(1);
    expect(submitResult).toHaveBeenCalledWith('M1', csvRows, expect.any(String));
    finishUpload({});
    await fixture.whenStable();
    fixture.detectChanges();
    expect(startButton.disabled).toBe(false);
    statusListener({ state: 'complete', error: '', csvRows });
    expect(submitResult).toHaveBeenCalledTimes(1);
  });

  it('unblocks another test if the robot rejects a request', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    connectionListener({ address: '127.0.0.1', connected: true });
    statusListener({ state: 'autonomous', error: '', csvRows: [] });
    await fixture.componentInstance.startTest();
    statusListener({ state: 'autonomous', error: 'Test rejected', csvRows: [] });
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('.primary') as HTMLButtonElement).disabled).toBe(false);
    await fixture.componentInstance.startTest();
    expect(startTest).toHaveBeenCalledTimes(2);
  });

  it('waits for the original target after switching connections', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    connectionListener({ address: '127.0.0.1', connected: true });
    statusListener({ state: 'autonomous', error: '', csvRows: [] });
    await fixture.componentInstance.startTest();
    connectionListener({ address: '172.22.11.2', connected: true });
    statusListener({ state: 'complete', error: '', csvRows: ['wrong'] });
    expect(submitResult).not.toHaveBeenCalled();
    connectionListener({ address: '127.0.0.1', connected: true });
    statusListener({ state: 'complete', error: '', csvRows: ['correct'] });
    await fixture.whenStable();
    expect(submitResult).toHaveBeenCalledWith('M1', ['correct'], expect.any(String));
  });

  it('uploads matching completed data even if it arrives before the complete state', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    await fixture.componentInstance.startTest();
    const csvRows = ['voltage', '3'];
    statusListener({ state: 'running', error: '', csvRows });
    statusListener({ state: 'complete', error: '', csvRows });
    await fixture.whenStable();
    expect(submitResult).toHaveBeenCalledTimes(1);
    expect(submitResult).toHaveBeenCalledWith('M1', csvRows, expect.any(String));
  });

  it('ignores a queued result from an earlier request', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    await fixture.componentInstance.startTest();
    statusListener({ state: 'complete', error: '', csvRows: ['old'], requestId: 'old-request' });
    expect(submitResult).not.toHaveBeenCalled();
    statusListener({ state: 'complete', error: '', csvRows: ['new'] });
    await fixture.whenStable();
    expect(submitResult).toHaveBeenCalledWith('M1', ['new'], expect.any(String));
  });

  it('uploads a completed result even if the robot is disabled before CSV arrives', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    await fixture.componentInstance.startTest();
    statusListener({ state: 'complete', error: '', csvRows: [] });
    statusListener({ state: 'disabled', error: '', csvRows: [] });
    const csvRows = ['voltage', '3'];
    statusListener({ state: 'disabled', error: '', csvRows });
    await fixture.whenStable();
    expect(submitResult).toHaveBeenCalledWith('M1', csvRows, expect.any(String));
  });

  it('allows retrying a failed upload without duplicating successful submissions', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    await fixture.componentInstance.startTest();
    submitResult.mockRejectedValueOnce(new Error('Upload failed'));
    const complete = { state: 'complete', error: '', csvRows: ['voltage', '3'] };
    statusListener(complete);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(submitResult).toHaveBeenCalledTimes(1);
    const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((item) => item.textContent?.includes('Retry upload'))!;
    expect(button).toBeTruthy();
    statusListener(complete);
    expect(submitResult).toHaveBeenCalledTimes(1);
    connectionListener({ address: '172.22.11.2', connected: true });
    statusListener({ state: 'autonomous', error: '', csvRows: [] });
    button.click();
    await fixture.whenStable();
    statusListener(complete);
    expect(submitResult).toHaveBeenCalledTimes(2);
    expect(submitResult).toHaveBeenLastCalledWith('M1', ['voltage', '3'], expect.any(String));
  });

  it('refreshes the motor dropdown from its adjacent icon button', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('#test-motor-tab')!.click();
    fixture.detectChanges();
    const select = element.querySelector<HTMLSelectElement>('#known-motor')!;
    const refresh = element.querySelector<HTMLButtonElement>('button[aria-label="Refresh motors"]')!;
    expect(select.nextElementSibling).toBe(refresh);
    listMotors.mockResolvedValueOnce([{ name: 'M1' }, { name: 'M2' }]);
    refresh.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(listMotors).toHaveBeenCalledTimes(2);
    expect(Array.from(select.options, (option) => option.value)).toEqual(['M1', 'M2']);
  });

  it('switches between motor operation tabs by mouse and keyboard', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await fixture.componentInstance.login();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const newTab = element.querySelector<HTMLButtonElement>('#new-motor-tab')!;
    const testTab = element.querySelector<HTMLButtonElement>('#test-motor-tab')!;
    const newPanel = element.querySelector<HTMLElement>('#new-motor-panel')!;
    const testPanel = element.querySelector<HTMLElement>('#test-motor-panel')!;
    expect(newTab.getAttribute('aria-selected')).toBe('true');
    expect(newPanel.hidden).toBe(false);
    expect(testPanel.hidden).toBe(true);

    testTab.click();
    fixture.detectChanges();
    expect(testTab.getAttribute('aria-selected')).toBe('true');
    expect(newPanel.hidden).toBe(true);
    expect(testPanel.hidden).toBe(false);
    expect(testPanel.querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(true);

    testTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(newPanel.hidden).toBe(false);
    expect(testPanel.hidden).toBe(true);
    expect(document.activeElement).toBe(newTab);
    newPanel.querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(newMotor).toHaveBeenCalledOnce();
    expect(newPanel.textContent).toContain('M2');
  });
});
