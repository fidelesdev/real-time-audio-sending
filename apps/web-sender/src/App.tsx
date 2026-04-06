import { useMemo, useState } from "react";
import { useAudioSender } from "./useAudioSender";

export function App() {
  const [roomId, setRoomId] = useState("demo-room");
  const stableRoomId = useMemo(() => roomId.trim() || "demo-room", [roomId]);
  const { status, logLines, startStreaming, stopStreaming } =
    useAudioSender(stableRoomId);

  return (
    <div className="app">
      <h1>Operador — envio de áudio</h1>
      <p className="sub">
        WebRTC via mediasoup (SFU). Use o mesmo <code>roomId</code> nos painéis
        Flutter.
      </p>
      <div className="card">
        <div className="row">
          <div style={{ flex: "1 1 200px" }}>
            <label htmlFor="room">Sala (roomId)</label>
            <input
              id="room"
              type="text"
              value={roomId}
              onChange={(event) => setRoomId(event.target.value)}
              disabled={status === "streaming" || status === "connecting"}
            />
          </div>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn-primary"
            onClick={() => void startStreaming()}
            disabled={status === "connecting" || status === "streaming"}
          >
            Start streaming
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={stopStreaming}
            disabled={status !== "streaming"}
          >
            Parar
          </button>
        </div>
        <div className="status">
          Status: <code>{status}</code>
        </div>
        <div className="log">{logLines.join("\n")}</div>
      </div>
    </div>
  );
}
