import { useEffect, useRef, useState } from "react";
import type { RoomView } from "../shared/view";
import { Replay, type ReplayProps } from "./Replay";
import type { useRoom } from "./useRoom";

let nextMessage = 1;

/**
 * A replay of a game the players are still connected to. In the shared view, everyone sees the same position and can move it.
 * Outside it, each player moves by themselves.
 */
export function RoomReplay({ live, room, userId, ...props }: Omit<ReplayProps, "shared"> & {
  live: ReturnType<typeof useRoom>; room: RoomView; userId: string;
}) {
  const { connected, error, send, replayAck } = live;
  const replay = room.replay;
  const [on, setOn] = useState(false);
  const [step, setStep] = useState(props.history.length - 1);
  const sent = useRef(0);
  const tell = (type: "replay-join" | "replay-go", to: number) => {
    sent.current = nextMessage++;
    send({ type, step: to, n: sent.current });
  };
  const leave = () => { if (on && connected) send({ type: "replay-leave" }); };

  // Also joins again after a lost connection. If nobody else is there, the shared view starts from this position.
  useEffect(() => {
    if (on && connected) tell("replay-join", step);
  }, [on, connected]);
  // Our own moves show at once. Until the server has handled the latest one, its position is out of date.
  useEffect(() => {
    if (on && replay && replayAck >= sent.current) setStep(replay.step);
  }, [replay, replayAck]);

  return (
    <Replay {...props} onClose={() => { leave(); props.onClose(); }}
      shared={{
        on,
        onToggle: (join) => { if (!join) leave(); setOn(join); },
        step,
        onStep: (to) => { setStep(to); if (on) tell("replay-go", to); },
        others: room.members.filter((m) => m.id !== userId && replay?.viewers.includes(m.id)).map((m) => m.name),
        connected,
        error: error?.message ?? null,
      }} />
  );
}
