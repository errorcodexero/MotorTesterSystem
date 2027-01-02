"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.RobotDeployer = exports.RobotConnectionRequiredError = void 0;
exports.robotJarPath = robotJarPath;
const node_child_process_1 = require("node:child_process");
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const path = __importStar(require("node:path"));
const node_util_1 = require("node:util");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const SSH_OPTIONS = [
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ConnectTimeout=10',
];
const JAVA_COMMAND = '/usr/local/frc/JRE/bin/java -XX:+UseSerialGC -Djava.lang.invoke.stringConcat=BC_SB ' +
    '-Djava.library.path=/usr/local/frc/third-party/lib';
const JAR = '/home/lvuser/motor-tester.jar';
async function runCommand(program, args) {
    try {
        await execFileAsync(program, args, { timeout: 120_000, windowsHide: true });
    }
    catch (error) {
        const failure = error;
        throw new Error(failure.stderr?.trim() || failure.message);
    }
}
class RobotConnectionRequiredError extends Error {
    constructor() {
        super('Robot code can only be deployed when connected to a roboRIO.');
    }
}
exports.RobotConnectionRequiredError = RobotConnectionRequiredError;
function robotJarPath(packaged, appPath, executablePath, portableDirectory) {
    return packaged
        ? path.join(portableDirectory || path.dirname(executablePath), 'roborio.jar')
        : path.resolve(appPath, '..', 'roborio', 'build', 'libs', 'roborio.jar');
}
class RobotDeployer {
    getConnection;
    robotAddress;
    jarPath;
    run;
    deploying = false;
    constructor(getConnection, robotAddress, jarPath, run = runCommand) {
        this.getConnection = getConnection;
        this.robotAddress = robotAddress;
        this.jarPath = jarPath;
        this.run = run;
    }
    requireRobotConnection() {
        const connection = this.getConnection();
        if (!connection.connected || connection.address !== this.robotAddress) {
            throw new RobotConnectionRequiredError();
        }
    }
    async deploy() {
        this.requireRobotConnection();
        if (this.deploying)
            throw new Error('Robot code deployment is already in progress.');
        this.deploying = true;
        try {
            const jar = await (0, promises_1.stat)(this.jarPath).catch(() => undefined);
            if (!jar?.isFile())
                throw new Error(`Robot code JAR not found: ${this.jarPath}`);
            this.requireRobotConnection();
            const suffix = (0, node_crypto_1.randomUUID)();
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
            const debugCommand = `${JAVA_COMMAND} -XX:+UsePerfData ` +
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
        }
        finally {
            this.deploying = false;
        }
    }
}
exports.RobotDeployer = RobotDeployer;
