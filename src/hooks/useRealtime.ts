import { useEffect, useRef } from 'react';

export interface RealtimeMessage {
  event: string;
  payload: any;
  ts: number;
}

export function useRealtime(onEvent: (msg: RealtimeMessage) => void) {
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      try {
        ws = new WebSocket(url);
        ws.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(evt.data) as RealtimeMessage;
            handlerRef.current(parsed);
          } catch {
            // ignore non-json frames
          }
        };
        ws.onclose = () => {
          if (!unmounted) {
            reconnectTimer = setTimeout(connect, 3500);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        if (!unmounted) {
          reconnectTimer = setTimeout(connect, 4000);
        }
      }
    };

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);
}
