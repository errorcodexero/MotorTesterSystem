import { decodeMulti, encode } from '@msgpack/msgpack';

const PROTOCOLS = ['v4.1.networktables.first.wpi.edu', 'networktables.first.wpi.edu'];
const INT = 2;
const STRING = 4;

export const POLL_MS = 3000;
const SILENCE_LIMIT_MS = 7000;
const RETRY_MS = 1000;

export interface NtListener {
  connection(connected: boolean): void;
  value(topic: string, value: unknown): void;
}

export interface NtClient {
  setString(topic: string, value: string): void;
  close(): void;
  /** Asks the server to send the current value of a topic again. */
  refresh?(topic: string): void;
}

/** Minimal NetworkTables 4 client. Every (re)connection starts from a clean slate. */
export class Nt4Client implements NtClient {
  private socket?: WebSocket;
  private readonly topics = new Map<number, string>();
  private connected = false;
  private closed = false;
  private lastReceived = 0;
  private serverOffset = 0;
  private pollSubscription = 0;
  private nextRefreshSubscription = 1_000_000;
  private readonly refreshSubscriptions = new Map<string, number>();
  private retry?: ReturnType<typeof setTimeout>;
  private readonly poller: ReturnType<typeof setInterval>;

  constructor(
    private readonly url: string,
    private readonly subscriptions: string[],
    private readonly publications: string[],
    private readonly polledTopic: string,
    private readonly listener: NtListener,
  ) {
    this.open();
    this.poller = setInterval(() => this.poll(), POLL_MS);
  }

  setString(topic: string, value: string): void {
    const pubuid = this.publications.indexOf(topic);
    if (!this.connected || pubuid < 0) throw new Error('NetworkTables is not connected');
    const timestamp = Date.now() * 1000 + this.serverOffset;
    this.socket!.send(encode([pubuid, timestamp, STRING, value]));
  }

  refresh(topic: string): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    const previous = this.refreshSubscriptions.get(topic);
    if (previous) this.sendText('unsubscribe', { subuid: previous });
    const subuid = ++this.nextRefreshSubscription;
    this.refreshSubscriptions.set(topic, subuid);
    this.sendText('subscribe', { topics: [topic], subuid, options: {} });
  }

  close(): void {
    this.closed = true;
    clearInterval(this.poller);
    clearTimeout(this.retry);
    this.socket?.close();
    this.socket = undefined;
  }

  private open(): void {
    const socket = new WebSocket(this.url, PROTOCOLS);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    this.lastReceived = Date.now();
    socket.onopen = () => {
      if (socket !== this.socket) return;
      this.publications.forEach((name, pubuid) =>
        this.sendText('publish', { name, pubuid, type: 'string', properties: {} }));
      this.sendText('subscribe', { topics: this.subscriptions, subuid: 0, options: {} });
      this.pollSubscription = 0;
      this.requestPolledValue();
      this.sendTimeSync();
    };
    socket.onmessage = (event) => {
      if (socket !== this.socket) return;
      this.lastReceived = Date.now();
      if (typeof event.data === 'string') this.handleText(event.data);
      else this.handleBinary(new Uint8Array(event.data as ArrayBuffer));
    };
    socket.onclose = () => {
      if (socket === this.socket) this.drop();
    };
  }

  private drop(): void {
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
    this.topics.clear();
    this.refreshSubscriptions.clear();
    if (this.connected) {
      this.connected = false;
      this.listener.connection(false);
    }
    if (!this.closed) this.retry = setTimeout(() => this.open(), RETRY_MS);
  }

  private poll(): void {
    if (!this.socket) return;
    if (Date.now() - this.lastReceived > SILENCE_LIMIT_MS) {
      this.drop();
    } else if (this.socket.readyState === WebSocket.OPEN) {
      this.sendTimeSync();
      this.requestPolledValue();
    }
  }

  // A new subscription makes the server send the topic's current value again.
  private requestPolledValue(): void {
    if (this.pollSubscription) this.sendText('unsubscribe', { subuid: this.pollSubscription });
    this.pollSubscription++;
    this.sendText('subscribe', {
      topics: [this.polledTopic], subuid: this.pollSubscription, options: {},
    });
  }

  private sendTimeSync(): void {
    this.socket!.send(encode([-1, 0, INT, Date.now() * 1000]));
  }

  private sendText(method: string, params: object): void {
    this.socket!.send(JSON.stringify([{ method, params }]));
  }

  private handleText(data: string): void {
    for (const { method, params } of JSON.parse(data)) {
      if (method === 'announce') this.topics.set(params.id, params.name);
      else if (method === 'unannounce') this.topics.delete(params.id);
    }
  }

  private handleBinary(data: Uint8Array): void {
    for (const message of decodeMulti(data)) {
      const [id, serverTime, , value] = message as [number, number, number, unknown];
      if (id === -1) {
        const now = Date.now() * 1000;
        this.serverOffset = serverTime + (now - (value as number)) / 2 - now;
        if (!this.connected) {
          this.connected = true;
          this.listener.connection(true);
        }
      } else {
        const topic = this.topics.get(id);
        if (topic) this.listener.value(topic, value);
      }
    }
  }
}
