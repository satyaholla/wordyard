import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomView, ServerMessage } from "../shared/view";

/** Live connection to a room. Reconnects by itself, and the server resends the full state each time. */
export function useRoom(id: string, onClosed: () => void) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<{ message: string; key: number } | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [replayAck, setReplayAck] = useState(0);
  const socket = useRef<WebSocket | null>(null);
  const closed = useRef(onClosed);
  closed.current = onClosed;

  useEffect(() => {
    let stopped = false;
    let attempts = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let lastHeard = 0;

    const connect = () => {
      clearTimeout(retry);
      const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/games/${id}/ws`);
      socket.current = ws;
      lastHeard = Date.now();
      ws.onmessage = (e) => {
        if (socket.current !== ws) return;
        lastHeard = Date.now();
        if (e.data === "pong") return;
        const message: ServerMessage = JSON.parse(e.data);
        if (message.type === "room") {
          attempts = 0;
          setConnected(true);
          setClockOffset(message.room.serverNow - Date.now());
          setRoom(message.room);
        } else if (message.type === "replay") {
          const { replay, ack } = message;
          setRoom((r) => r && { ...r, replay });
          if (ack) setReplayAck(ack);
        } else if (message.type === "error") setError({ message: message.message, key: Date.now() });
        else { stopped = true; closed.current(); }
      };
      ws.onclose = (e) => {
        if (socket.current !== ws || stopped) return;
        setConnected(false);
        if (e.code === 4004) { stopped = true; closed.current(); return; }
        retry = setTimeout(connect, Math.min(10_000, 500 * 2 ** attempts++));
      };
    };
    const reconnect = () => {
      const old = socket.current;
      socket.current = null;
      old?.close();
      setConnected(false);
      connect();
    };
    // A dropped network doesn't always close the socket, so check that the server still answers.
    const heartbeat = setInterval(() => {
      const ws = socket.current;
      if (ws?.readyState === WebSocket.OPEN) {
        if (Date.now() - lastHeard > 25_000) reconnect();
        else ws.send("ping");
      }
    }, 10_000);
    const wake = () => {
      if (!document.hidden && !stopped && socket.current?.readyState !== WebSocket.OPEN) reconnect();
    };
    connect();
    addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      clearInterval(heartbeat);
      clearTimeout(retry);
      removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      const ws = socket.current;
      socket.current = null;
      ws?.close();
    };
  }, [id]);

  const send = useCallback((message: object) => {
    setError(null);
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
    else setError({ message: "You're offline. Reconnecting…", key: Date.now() });
  }, []);

  return { room, connected, error, send, clockOffset, replayAck };
}
