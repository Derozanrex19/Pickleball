export type MultiplayerMessage = {
  type: string;
  [key: string]: unknown;
};

export type MultiplayerStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export class MultiplayerConnection {
  private socket: WebSocket | null = null;
  private pending: MultiplayerMessage[] = [];
  private messageListener: ((message: MultiplayerMessage) => void) | null = null;
  private statusListener: ((status: MultiplayerStatus) => void) | null = null;

  public connect(
    url: string,
    onMessage: (message: MultiplayerMessage) => void,
    onStatus: (status: MultiplayerStatus) => void,
  ) {
    this.close();
    this.messageListener = onMessage;
    this.statusListener = onStatus;
    this.statusListener('connecting');

    try {
      this.socket = new WebSocket(url);
      this.socket.onopen = () => {
        this.statusListener?.('connected');
        for (const message of this.pending.splice(0)) this.socket?.send(JSON.stringify(message));
      };
      this.socket.onclose = () => this.statusListener?.('disconnected');
      this.socket.onerror = () => this.statusListener?.('error');
      this.socket.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        try {
          const message = JSON.parse(event.data) as MultiplayerMessage;
          if (message && typeof message.type === 'string') this.messageListener?.(message);
        } catch {
          // Ignore malformed packets; the room remains usable.
        }
      };
    } catch {
      this.statusListener('error');
    }
  }

  public send(message: MultiplayerMessage) {
    if (this.socket?.readyState === WebSocket.CONNECTING) {
      this.pending.push(message);
      return true;
    }
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  public close() {
    const socket = this.socket;
    this.socket = null;
    this.pending = [];
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
  }
}

export function getMultiplayerServerUrl() {
  const configured = import.meta.env.VITE_MULTIPLAYER_SERVER_URL?.trim();
  if (configured) return configured.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:').replace(/\/$/, '') + '/multiplayer';
  return 'ws://localhost:3100/multiplayer';
}
