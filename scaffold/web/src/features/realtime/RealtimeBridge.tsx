import { useEffect, useRef } from 'react';
import { baseApi } from '../../services/baseApi';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { selectRealtimeLastSequence } from '../../store/selectors';
import {
  connectionStatusChanged,
  sequenceAdvanced,
} from './realtimeSlice';

interface WorkspaceEventFrame {
  seq: number;
  type: string;
}

const relevantEventTypes = new Set([
  'conversation.created',
  'conversation.updated',
  'conversation.assigned',
  'conversation.closed',
  'conversation.reopened',
  'message.inbound',
  'message.outbound',
  'message.status',
]);

function parseFrame(data: unknown): WorkspaceEventFrame | null {
  if (typeof data !== 'string') return null;
  let decoded: unknown;
  try {
    decoded = JSON.parse(data) as unknown;
  } catch {
    return null;
  }
  if (
    decoded === null
    || typeof decoded !== 'object'
    || !('seq' in decoded)
    || !('type' in decoded)
    || typeof decoded.seq !== 'number'
    || !Number.isSafeInteger(decoded.seq)
    || decoded.seq < 1
    || typeof decoded.type !== 'string'
  ) {
    return null;
  }
  return { seq: decoded.seq, type: decoded.type };
}

function socketUrl(workspaceId: string, after: number): string {
  const url = new URL('/ws', window.location.href);
  url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('workspace', workspaceId);
  url.searchParams.set('after', String(after));
  return url.toString();
}

export function RealtimeBridge({ workspaceId }: { workspaceId: string }) {
  const dispatch = useAppDispatch();
  const storedSequence = useAppSelector((state) => (
    selectRealtimeLastSequence(state, workspaceId)
  ));
  const initialSequenceRef = useRef(storedSequence);

  useEffect(() => {
    initialSequenceRef.current = storedSequence;
  }, [storedSequence]);

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let attempts = 0;
    let lastSequence = initialSequenceRef.current;

    const clearReconnectTimer = () => {
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
    };

    const setStatus = (status: 'connecting' | 'connected' | 'reconnecting' | 'disconnected') => {
      dispatch(connectionStatusChanged({ workspaceId, status }));
    };

    const connect = () => {
      if (disposed || navigator.onLine === false) {
        setStatus('disconnected');
        return;
      }
      setStatus(attempts === 0 ? 'connecting' : 'reconnecting');
      const currentSocket = new WebSocket(socketUrl(workspaceId, lastSequence));
      socket = currentSocket;

      currentSocket.onopen = () => {
        if (disposed || socket !== currentSocket) return;
        attempts = 0;
        setStatus('connected');
      };

      currentSocket.onmessage = (event: MessageEvent) => {
        if (disposed || socket !== currentSocket) return;
        const frame = parseFrame(event.data);
        if (!frame || frame.seq <= lastSequence) return;

        if (frame.seq > lastSequence + 1) {
          dispatch(baseApi.util.invalidateTags([
            { type: 'Conversation', id: `workspace:${workspaceId}` },
            { type: 'Message', id: `workspace:${workspaceId}` },
          ]));
        } else if (relevantEventTypes.has(frame.type)) {
          dispatch(baseApi.util.invalidateTags([
            { type: 'Conversation', id: `workspace:${workspaceId}` },
            { type: 'Message', id: `workspace:${workspaceId}` },
          ]));
        }

        lastSequence = frame.seq;
        dispatch(sequenceAdvanced({ workspaceId, sequence: frame.seq }));
      };

      currentSocket.onclose = () => {
        if (disposed || socket !== currentSocket) return;
        socket = null;
        if (navigator.onLine === false) {
          setStatus('disconnected');
          return;
        }
        attempts += 1;
        setStatus('reconnecting');
        const delay = Math.min(500 * (2 ** Math.min(attempts - 1, 5)), 15_000);
        reconnectTimer = window.setTimeout(connect, delay);
      };

      currentSocket.onerror = () => currentSocket.close();
    };

    const handleOffline = () => {
      clearReconnectTimer();
      socket?.close();
      setStatus('disconnected');
    };

    const handleOnline = () => {
      if (
        disposed
        || socket?.readyState === WebSocket.OPEN
        || socket?.readyState === WebSocket.CONNECTING
      ) return;
      clearReconnectTimer();
      attempts = 0;
      connect();
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    connect();

    return () => {
      disposed = true;
      clearReconnectTimer();
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      socket?.close(1000, 'Workspace or session changed');
      setStatus('disconnected');
    };
  }, [dispatch, workspaceId]);

  return null;
}
