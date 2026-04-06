import * as mediasoupClient from "mediasoup-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { emitAck } from "./signaling";

export type SenderStatus =
  | "idle"
  | "connecting"
  | "joined"
  | "streaming"
  | "error";

function getSignalUrl(): string {
  const fromEnv = import.meta.env.VITE_SIGNAL_URL?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  return window.location.origin;
}

export function useAudioSender(roomId: string) {
  const [status, setStatus] = useState<SenderStatus>("idle");
  const [logLines, setLogLines] = useState<string[]>([]);
  const socketRef = useRef<Socket | undefined>(undefined);
  const deviceRef = useRef<mediasoupClient.types.Device | undefined>(undefined);
  const sendTransportRef = useRef<
    mediasoupClient.types.Transport | undefined
  >(undefined);
  const localStreamRef = useRef<MediaStream | undefined>(undefined);
  const producerRef = useRef<mediasoupClient.types.Producer | undefined>(
    undefined,
  );

  const appendLog = useCallback((line: string) => {
    const stamp = new Date().toISOString().slice(11, 23);
    setLogLines((previous) => [...previous.slice(-80), `[${stamp}] ${line}`]);
  }, []);

  const disconnectSocket = useCallback(() => {
    socketRef.current?.removeAllListeners();
    socketRef.current?.disconnect();
    socketRef.current = undefined;
  }, []);

  const teardownMedia = useCallback(() => {
    producerRef.current?.close();
    producerRef.current = undefined;
    sendTransportRef.current?.close();
    sendTransportRef.current = undefined;
    deviceRef.current = undefined;
    for (const track of localStreamRef.current?.getTracks() ?? []) {
      track.stop();
    }
    localStreamRef.current = undefined;
  }, []);

  useEffect(() => {
    return () => {
      teardownMedia();
      disconnectSocket();
    };
  }, [disconnectSocket, teardownMedia]);

  const ensureSocket = useCallback((): Socket => {
    let socket = socketRef.current;
    if (socket?.connected) {
      return socket;
    }
    disconnectSocket();
    const url = getSignalUrl();
    appendLog(`Socket: connecting → ${url}`);
    socket = io(url, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      appendLog(`Socket: connected (id=${socket?.id ?? "?"})`);
    });
    socket.on("disconnect", (reason) => {
      appendLog(`Socket: disconnected (${reason})`);
      setStatus((previous) =>
        previous === "streaming" || previous === "joined" ? "error" : previous,
      );
    });
    socket.io.on("reconnect", () => {
      appendLog("Socket: reconnected — re-join necessário para voltar a enviar");
    });
    return socket;
  }, [appendLog, disconnectSocket]);

  const startStreaming = useCallback(async () => {
    teardownMedia();
    setStatus("connecting");
    try {
      const socket = ensureSocket();
      if (!socket.connected) {
        await new Promise<void>((resolve, reject) => {
          const onOk = (): void => {
            socket.off("connect_error", onErr);
            resolve();
          };
          const onErr = (error: Error): void => {
            socket.off("connect", onOk);
            reject(error);
          };
          socket.once("connect", onOk);
          socket.once("connect_error", onErr);
          socket.connect();
        });
      }

      appendLog(`join-room: roomId=${roomId} role=sender`);
      await emitAck(socket, "join-room", { roomId, role: "sender" });

      appendLog("get-rtp-capabilities");
      const capsResponse = await emitAck<{ ok: true; rtpCapabilities: unknown }>(
        socket,
        "get-rtp-capabilities",
        { roomId },
      );

      const device = new mediasoupClient.Device();
      await device.load({
        routerRtpCapabilities:
          capsResponse.rtpCapabilities as mediasoupClient.types.RtpCapabilities,
      });
      deviceRef.current = device;
      appendLog("Device.load OK (router capabilities aplicadas)");

      appendLog("create-transport (send)");
      const transportResponse = await emitAck<{
        ok: true;
        transport: {
          id: string;
          iceParameters: mediasoupClient.types.IceParameters;
          iceCandidates: mediasoupClient.types.IceCandidate[];
          dtlsParameters: mediasoupClient.types.DtlsParameters;
        };
      }>(socket, "create-transport", { roomId, direction: "send" });

      const rawTransport = transportResponse.transport;
      const sendTransport = device.createSendTransport({
        id: rawTransport.id,
        iceParameters: rawTransport.iceParameters,
        iceCandidates: rawTransport.iceCandidates,
        dtlsParameters: rawTransport.dtlsParameters,
      });
      sendTransportRef.current = sendTransport;

      sendTransport.on("connect", ({ dtlsParameters }, callback, errback) => {
        void (async () => {
          try {
            appendLog("transport → connect (DTLS)");
            await emitAck(socket, "connect-transport", {
              roomId,
              transportId: sendTransport.id,
              dtlsParameters,
            });
            callback();
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            appendLog(`connect-transport erro: ${message}`);
            errback(error instanceof Error ? error : new Error(message));
          }
        })();
      });

      sendTransport.on("produce", ({ kind, rtpParameters }, callback, errback) => {
        void (async () => {
          try {
            appendLog(`transport → produce (${kind})`);
            const produced = await emitAck<{ ok: true; id: string }>(
              socket,
              "produce",
              {
                roomId,
                transportId: sendTransport.id,
                kind,
                rtpParameters,
              },
            );
            callback({ id: produced.id });
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            appendLog(`produce erro: ${message}`);
            errback(error instanceof Error ? error : new Error(message));
          }
        })();
      });

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      localStreamRef.current = stream;
      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) {
        throw new Error("Nenhuma faixa de áudio obtida");
      }

      const producer = await sendTransport.produce({ track: audioTrack });
      producerRef.current = producer;
      appendLog(`Producer criado: ${producer.id} (SFU)`);
      setStatus("streaming");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendLog(`Falha: ${message}`);
      setStatus("error");
      teardownMedia();
    }
  }, [appendLog, ensureSocket, roomId, teardownMedia]);

  const stopStreaming = useCallback(() => {
    teardownMedia();
    setStatus("idle");
    appendLog("Streaming parado (tracks fechados)");
  }, [appendLog, teardownMedia]);

  return { status, logLines, startStreaming, stopStreaming };
}
