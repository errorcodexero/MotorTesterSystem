"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MotorTesterConnection = exports.VERSION_CHECK_MS = exports.SUPPORTED_PROTOCOL_VERSION = void 0;
exports.compareVersions = compareVersions;
const node_crypto_1 = require("node:crypto");
const nt4_1 = require("./nt4");
/** Newest robot/app protocol version this app understands; older robot versions stay supported. */
exports.SUPPORTED_PROTOCOL_VERSION = '1.0';
exports.VERSION_CHECK_MS = 1000;
function compareVersions(a, b) {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] || 0) - (pb[i] || 0);
        if (diff)
            return Math.sign(diff);
    }
    return 0;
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
class MotorTesterConnection {
    onConnection;
    onStatus;
    createClient;
    client;
    connection = { address: '', connected: false };
    status = {
        state: 'disabled', error: '', csvRows: [], requestId: '', progress: '', percent: 0,
    };
    robotState = 'disabled';
    robotVersion = '';
    versionTimer;
    requestIds = new Map();
    constructor(onConnection, onStatus, createClient = (address, listener) => new nt4_1.Nt4Client(`ws://${address}:5810/nt/motor-tester`, [ERROR, RESULT, PROGRESS, PERCENT, VERSION], [COMMAND, MOTOR_NAME], STATUS, listener)) {
        this.onConnection = onConnection;
        this.onStatus = onStatus;
        this.createClient = createClient;
    }
    getConnection() {
        return { ...this.connection };
    }
    getStatus() {
        return {
            ...this.status,
            csvRows: [...this.status.csvRows],
            robotVersion: this.robotVersion,
            protocol: this.protocolState(),
        };
    }
    protocolState() {
        if (!this.robotVersion)
            return 'missing';
        return compareVersions(this.robotVersion, exports.SUPPORTED_PROTOCOL_VERSION) > 0 ? 'newer' : 'ok';
    }
    dispose() {
        clearInterval(this.versionTimer);
        this.versionTimer = undefined;
        this.client?.close();
        this.client = undefined;
    }
    connect(address) {
        address = address.trim();
        if (!address)
            throw new Error('Enter a NetworkTables address');
        if (this.client && this.connection.address === address)
            return;
        this.dispose();
        this.robotState = 'disabled';
        this.robotVersion = '';
        this.status = {
            state: 'disabled', error: '', csvRows: [], requestId: '', progress: '', percent: 0,
        };
        this.onStatus(this.getStatus());
        this.connection = { address, connected: false };
        this.onConnection(this.getConnection());
        const client = this.createClient(address, {
            connection: (connected) => {
                if (this.client !== client)
                    return;
                this.connection = { address, connected };
                if (!connected) {
                    this.robotState = 'disabled';
                    this.robotVersion = '';
                    this.updateStatus({ state: 'disabled', progress: '', percent: 0 });
                }
                this.onConnection(this.getConnection());
            },
            value: (topic, value) => {
                if (this.client === client)
                    this.receive(topic, value);
            },
        });
        this.client = client;
        // Until the robot publishes its protocol version, ask for it every second.
        this.versionTimer = setInterval(() => {
            if (this.connection.connected && !this.robotVersion)
                client.refresh?.(VERSION);
        }, exports.VERSION_CHECK_MS);
    }
    start(motorName, requestId = (0, node_crypto_1.randomUUID)()) {
        if (!this.client || !this.connection.connected) {
            throw new Error('Connect to the simulator or robot before starting a test');
        }
        if (this.status.state !== 'autonomous' && this.status.state !== 'complete') {
            throw new Error('Robot code must be enabled in autonomous mode to test a motor');
        }
        if (!requestId.trim())
            throw new Error('A request ID is required');
        this.requestIds.set(this.connection.address, requestId);
        this.client.setString(MOTOR_NAME, motorName);
        this.client.setString(COMMAND, `start:${requestId}`);
        this.status = {
            state: 'running', error: '', csvRows: [], requestId, progress: '', percent: 0,
        };
        this.onStatus(this.getStatus());
    }
    receive(topic, value) {
        if (topic === VERSION) {
            this.robotVersion = String(value ?? '').trim();
            this.updateStatus({});
        }
        else if (topic === STATUS) {
            this.robotState = STATES.includes(value) ? value : 'disabled';
            this.updateStatus({ state: this.robotState });
        }
        else if (topic === PROGRESS) {
            this.updateStatus({ progress: String(value ?? '') });
        }
        else if (topic === PERCENT) {
            this.updateStatus({ percent: Number(value) || 0 });
        }
        else if (topic === ERROR) {
            const error = String(value ?? '');
            // A rejected start never reaches "running", so fall back to the robot's own state.
            const rejected = error && this.status.state === 'running' &&
                (this.robotState === 'autonomous' || this.robotState === 'complete');
            this.updateStatus(rejected ? { error, state: this.robotState } : { error });
        }
        else if (topic === RESULT) {
            const requestId = this.requestIds.get(this.connection.address);
            const rows = value;
            if (requestId && rows[0] === requestId)
                this.updateStatus({ csvRows: rows.slice(1) });
        }
    }
    updateStatus(update) {
        const requestId = this.requestIds.get(this.connection.address) ?? '';
        this.status = { ...this.status, ...update, requestId };
        this.onStatus(this.getStatus());
    }
}
exports.MotorTesterConnection = MotorTesterConnection;
