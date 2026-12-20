type Listener = (msg: Record<string, unknown>) => void;

class RealtimeSocketClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private queue: string[] = [];
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private statusListeners = new Set<(connected: boolean) => void>();
  private reconnectListeners = new Set<() => void>();
  private reconnectAttempts = 0;
  private hasConnectedOnce = false;
  public connected = false;

  private resolveUrl(): string | null {
    if (typeof window === 'undefined') return null;
    const configured = (import.meta.env.VITE_WS_URL || '').trim();
    if (configured) return configured;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const url = this.resolveUrl();
    if (!url) return;

    try {
      this.ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      const isReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.reconnectAttempts = 0;
      this.connected = true;
      this.notifyStatus();
      while (this.queue.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(this.queue.shift()!);
      }
      if (isReconnect) {
        for (const fn of this.reconnectListeners) fn();
      }
    };

    this.ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as Record<string, unknown>;
        for (const fn of this.listeners) fn(parsed);
      } catch {
        // Ignore malformed payloads
      }
    };

    this.ws.onclose = () => {
      this.connected = false;
      this.notifyStatus();
      this.scheduleReconnect();
    };

    this.ws.onerror = () => {
      this.connected = false;
      this.notifyStatus();
    };
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    const delay = Math.min(30000, 1500 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 6);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private notifyStatus() {
    for (const fn of this.statusListeners) fn(this.connected);
  }

  onStatus(fn: (connected: boolean) => void): () => void {
    this.statusListeners.add(fn);
    fn(this.connected);
    return () => this.statusListeners.delete(fn);
  }

  onReconnect(fn: () => void): () => void {
    this.reconnectListeners.add(fn);
    return () => this.reconnectListeners.delete(fn);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    this.connect();
    return () => this.listeners.delete(fn);
  }

  send(payload: Record<string, unknown>) {
    const raw = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else {
      this.queue.push(raw);
      this.connect();
    }
  }
}

export const gameSocket = new RealtimeSocketClient();
