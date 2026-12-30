"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Nt4Client = exports.POLL_MS = void 0;
const msgpack_1 = require("@msgpack/msgpack");
const PROTOCOLS = ['v4.1.networktables.first.wpi.edu', 'networktables.first.wpi.edu'];
const INT = 2;
const STRING = 4;
exports.POLL_MS = 3000;
const SILENCE_LIMIT_MS = 7000;
const RETRY_MS = 1000;
/** Minimal NetworkTables 4 client. Every (re)connection starts from a clean slate. */
class Nt4Client {
    url;
    subscriptions;
    publications;
    polledTopic;
    listener;
    socket;
    topics = new Map();
    connected = false;
    closed = false;
    lastReceived = 0;
    serverOffset = 0;
    pollSubscription = 0;
    nextRefreshSubscription = 1_000_000;
    refreshSubscriptions = new Map();
    retry;
    poller;
    constructor(url, subscriptions, publications, polledTopic, listener) {
        this.url = url;
        this.subscriptions = subscriptions;
        this.publications = publications;
        this.polledTopic = polledTopic;
        this.listener = listener;
        this.open();
        this.poller = setInterval(() => this.poll(), exports.POLL_MS);
    }
    setString(topic, value) {
        const pubuid = this.publications.indexOf(topic);
        if (!this.connected || pubuid < 0)
            throw new Error('NetworkTables is not connected');
        const timestamp = Date.now() * 1000 + this.serverOffset;
        this.socket.send((0, msgpack_1.encode)([pubuid, timestamp, STRING, value]));
    }
    refresh(topic) {
        if (this.socket?.readyState !== WebSocket.OPEN)
            return;
        const previous = this.refreshSubscriptions.get(topic);
        if (previous)
            this.sendText('unsubscribe', { subuid: previous });
        const subuid = ++this.nextRefreshSubscription;
        this.refreshSubscriptions.set(topic, subuid);
        this.sendText('subscribe', { topics: [topic], subuid, options: {} });
    }
    close() {
        this.closed = true;
        clearInterval(this.poller);
        clearTimeout(this.retry);
        this.socket?.close();
        this.socket = undefined;
    }
    open() {
        const socket = new WebSocket(this.url, PROTOCOLS);
        socket.binaryType = 'arraybuffer';
        this.socket = socket;
        this.lastReceived = Date.now();
        socket.onopen = () => {
            if (socket !== this.socket)
                return;
            this.publications.forEach((name, pubuid) => this.sendText('publish', { name, pubuid, type: 'string', properties: {} }));
            this.sendText('subscribe', { topics: this.subscriptions, subuid: 0, options: {} });
            this.pollSubscription = 0;
            this.requestPolledValue();
            this.sendTimeSync();
        };
        socket.onmessage = (event) => {
            if (socket !== this.socket)
                return;
            this.lastReceived = Date.now();
            if (typeof event.data === 'string')
                this.handleText(event.data);
            else
                this.handleBinary(new Uint8Array(event.data));
        };
        socket.onclose = () => {
            if (socket === this.socket)
                this.drop();
        };
    }
    drop() {
        const socket = this.socket;
        this.socket = undefined;
        socket?.close();
        this.topics.clear();
        this.refreshSubscriptions.clear();
        if (this.connected) {
            this.connected = false;
            this.listener.connection(false);
        }
        if (!this.closed)
            this.retry = setTimeout(() => this.open(), RETRY_MS);
    }
    poll() {
        if (!this.socket)
            return;
        if (Date.now() - this.lastReceived > SILENCE_LIMIT_MS) {
            this.drop();
        }
        else if (this.socket.readyState === WebSocket.OPEN) {
            this.sendTimeSync();
            this.requestPolledValue();
        }
    }
    // A new subscription makes the server send the topic's current value again.
    requestPolledValue() {
        if (this.pollSubscription)
            this.sendText('unsubscribe', { subuid: this.pollSubscription });
        this.pollSubscription++;
        this.sendText('subscribe', {
            topics: [this.polledTopic], subuid: this.pollSubscription, options: {},
        });
    }
    sendTimeSync() {
        this.socket.send((0, msgpack_1.encode)([-1, 0, INT, Date.now() * 1000]));
    }
    sendText(method, params) {
        this.socket.send(JSON.stringify([{ method, params }]));
    }
    handleText(data) {
        for (const { method, params } of JSON.parse(data)) {
            if (method === 'announce')
                this.topics.set(params.id, params.name);
            else if (method === 'unannounce')
                this.topics.delete(params.id);
        }
    }
    handleBinary(data) {
        for (const message of (0, msgpack_1.decodeMulti)(data)) {
            const [id, serverTime, , value] = message;
            if (id === -1) {
                const now = Date.now() * 1000;
                this.serverOffset = serverTime + (now - value) / 2 - now;
                if (!this.connected) {
                    this.connected = true;
                    this.listener.connection(true);
                }
            }
            else {
                const topic = this.topics.get(id);
                if (topic)
                    this.listener.value(topic, value);
            }
        }
    }
}
exports.Nt4Client = Nt4Client;
