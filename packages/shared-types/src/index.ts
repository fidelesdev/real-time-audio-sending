export type PeerRole = "sender" | "panel";

export type TransportDirection = "send" | "recv";

export interface JoinRoomPayload {
  roomId: string;
  role: PeerRole;
}

export interface JoinRoomOk {
  ok: true;
  roomId: string;
  role: PeerRole;
  /** Existing audio producers in the room (panels consume these). */
  producers: ProducerSummary[];
}

export interface ProducerSummary {
  producerId: string;
  /** mediasoup_client_flutter.consume() requires a peerId label. */
  peerId: string;
}

export interface JoinRoomErr {
  ok: false;
  error: string;
}

export type JoinRoomResponse = JoinRoomOk | JoinRoomErr;

export interface GetRtpCapabilitiesPayload {
  roomId: string;
}

export interface GetRtpCapabilitiesOk {
  ok: true;
  rtpCapabilities: unknown;
}

export interface GetRtpCapabilitiesErr {
  ok: false;
  error: string;
}

export type GetRtpCapabilitiesResponse =
  | GetRtpCapabilitiesOk
  | GetRtpCapabilitiesErr;

export interface CreateTransportPayload {
  roomId: string;
  direction: TransportDirection;
}

export interface CreateTransportOk {
  ok: true;
  transport: {
    id: string;
    iceParameters: unknown;
    iceCandidates: unknown[];
    dtlsParameters: unknown;
  };
}

export interface CreateTransportErr {
  ok: false;
  error: string;
}

export type CreateTransportResponse = CreateTransportOk | CreateTransportErr;

export interface ConnectTransportPayload {
  roomId: string;
  transportId: string;
  dtlsParameters: unknown;
}

export interface ConnectTransportOk {
  ok: true;
}

export interface ConnectTransportErr {
  ok: false;
  error: string;
}

export type ConnectTransportResponse = ConnectTransportOk | ConnectTransportErr;

export interface ProducePayload {
  roomId: string;
  transportId: string;
  kind: "audio";
  rtpParameters: unknown;
}

export interface ProduceOk {
  ok: true;
  id: string;
}

export interface ProduceErr {
  ok: false;
  error: string;
}

export type ProduceResponse = ProduceOk | ProduceErr;

export interface ConsumePayload {
  roomId: string;
  transportId: string;
  producerId: string;
  rtpCapabilities: unknown;
}

export interface ConsumeOk {
  ok: true;
  id: string;
  producerId: string;
  kind: "audio";
  rtpParameters: unknown;
  peerId: string;
}

export interface ConsumeErr {
  ok: false;
  error: string;
}

export type ConsumeResponse = ConsumeOk | ConsumeErr;

export interface NewProducerEvent {
  producerId: string;
  peerId: string;
}

export interface ProducerClosedEvent {
  producerId: string;
}
