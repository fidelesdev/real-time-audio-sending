import { Injectable, Logger } from "@nestjs/common";
import type {
  ConsumeResponse,
  CreateTransportResponse,
  JoinRoomResponse,
  NewProducerEvent,
  PeerRole,
  ProducerSummary,
  ProduceResponse,
  TransportDirection,
} from "@rtc/shared-types";
import type { types as MediasoupTypes } from "mediasoup";
import { MediasoupService } from "./mediasoup.service";

interface PeerRecord {
  role: PeerRole;
  transports: Map<string, MediasoupTypes.WebRtcTransport>;
  producers: Map<string, MediasoupTypes.Producer>;
  consumers: Map<string, MediasoupTypes.Consumer>;
}

interface RoomRecord {
  router: MediasoupTypes.Router;
  peers: Map<string, PeerRecord>;
  /** First active audio producer id in the room (single-operator model). */
  activeAudioProducerId: string | undefined;
  activeAudioProducerPeerId: string | undefined;
}

@Injectable()
export class RoomManager {
  private readonly logger = new Logger(RoomManager.name);
  private readonly rooms = new Map<string, RoomRecord>();

  constructor(private readonly mediasoupService: MediasoupService) {}

  private roomHasSenderPeer(room: RoomRecord): boolean {
    for (const peer of room.peers.values()) {
      if (peer.role === "sender") {
        return true;
      }
    }
    return false;
  }

  private async getOrCreateRoom(roomId: string): Promise<RoomRecord> {
    let room = this.rooms.get(roomId);
    if (room) {
      return room;
    }
    const router = await this.mediasoupService.createRouter();
    room = {
      router,
      peers: new Map(),
      activeAudioProducerId: undefined,
      activeAudioProducerPeerId: undefined,
    };
    this.rooms.set(roomId, room);
    this.logger.log(`Room created: ${roomId} (router ${router.id})`);
    return room;
  }

  private getRoomOrThrow(roomId: string): RoomRecord {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new Error(`Room not found: ${roomId}`);
    }
    return room;
  }

  private getPeerOrThrow(room: RoomRecord, socketId: string): PeerRecord {
    const peer = room.peers.get(socketId);
    if (!peer) {
      throw new Error(`Peer not in room`);
    }
    return peer;
  }

  listProducers(room: RoomRecord): ProducerSummary[] {
    if (!room.activeAudioProducerId || !room.activeAudioProducerPeerId) {
      return [];
    }
    return [
      {
        producerId: room.activeAudioProducerId,
        peerId: room.activeAudioProducerPeerId,
      },
    ];
  }

  async joinRoom(
    socketId: string,
    roomId: string,
    role: PeerRole,
  ): Promise<JoinRoomResponse> {
    try {
      const room = await this.getOrCreateRoom(roomId);
      if (room.peers.has(socketId)) {
        throw new Error("Peer already joined");
      }
      if (role === "sender" && this.roomHasSenderPeer(room)) {
        throw new Error(
          "This room already has a sender connected (one operator per room).",
        );
      }
      room.peers.set(socketId, {
        role,
        transports: new Map(),
        producers: new Map(),
        consumers: new Map(),
      });
      this.logger.log(
        `join-room | socket=${socketId} room=${roomId} role=${role}`,
      );
      const producers = role === "panel" ? this.listProducers(room) : [];
      return {
        ok: true,
        roomId,
        role,
        producers,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "join failed";
      this.logger.warn(`join-room failed: ${message}`);
      return { ok: false, error: message };
    }
  }

  getRouterRtpCapabilities(roomId: string): unknown {
    const room = this.getRoomOrThrow(roomId);
    return room.router.rtpCapabilities;
  }

  async createTransport(
    socketId: string,
    roomId: string,
    direction: TransportDirection,
  ): Promise<CreateTransportResponse> {
    try {
      const room = this.getRoomOrThrow(roomId);
      const peer = this.getPeerOrThrow(room, socketId);
      if (direction === "send" && peer.role !== "sender") {
        throw new Error("Only senders may create send transports");
      }
      if (direction === "recv" && peer.role !== "panel") {
        throw new Error("Only panels may create recv transports");
      }
      const transport = await room.router.createWebRtcTransport({
        listenInfos: this.mediasoupService.getListenIps(),
        enableUdp: true,
        enableTcp: true,
        preferUdp: true,
      });
      peer.transports.set(transport.id, transport);
      transport.on("dtlsstatechange", (dtlsState) => {
        if (dtlsState === "closed") {
          transport.close();
        }
      });
      transport.on("@close", () => {
        peer.transports.delete(transport.id);
      });
      this.logger.debug(
        `create-transport | ${direction} transport=${transport.id} socket=${socketId}`,
      );
      return {
        ok: true,
        transport: {
          id: transport.id,
          iceParameters: transport.iceParameters,
          iceCandidates: transport.iceCandidates,
          dtlsParameters: transport.dtlsParameters,
        },
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "createTransport failed";
      this.logger.warn(`create-transport failed: ${message}`);
      return { ok: false, error: message };
    }
  }

  async connectTransport(
    socketId: string,
    roomId: string,
    transportId: string,
    dtlsParameters: MediasoupTypes.DtlsParameters,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const room = this.getRoomOrThrow(roomId);
      const peer = this.getPeerOrThrow(room, socketId);
      const transport = peer.transports.get(transportId);
      if (!transport) {
        throw new Error("Transport not found for peer");
      }
      await transport.connect({ dtlsParameters });
      this.logger.debug(
        `connect-transport | transport=${transportId} socket=${socketId}`,
      );
      return { ok: true };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "connectTransport failed";
      this.logger.warn(`connect-transport failed: ${message}`);
      return { ok: false, error: message };
    }
  }

  async produce(
    socketId: string,
    roomId: string,
    transportId: string,
    kind: MediasoupTypes.MediaKind,
    rtpParameters: MediasoupTypes.RtpParameters,
  ): Promise<ProduceResponse> {
    try {
      const room = this.getRoomOrThrow(roomId);
      const peer = this.getPeerOrThrow(room, socketId);
      if (peer.role !== "sender") {
        throw new Error("Only senders can produce");
      }
      const transport = peer.transports.get(transportId);
      if (!transport) {
        throw new Error("Transport not found");
      }
      if (kind !== "audio") {
        throw new Error("Only audio is supported in this demo");
      }
      const producer = await transport.produce({
        kind,
        rtpParameters,
        appData: { peerId: socketId },
      });
      peer.producers.set(producer.id, producer);
      room.activeAudioProducerId = producer.id;
      room.activeAudioProducerPeerId = socketId;
      producer.on("transportclose", () => {
        peer.producers.delete(producer.id);
        if (room.activeAudioProducerId === producer.id) {
          room.activeAudioProducerId = undefined;
          room.activeAudioProducerPeerId = undefined;
        }
      });
      this.logger.log(
        `produce | producer=${producer.id} socket=${socketId} room=${roomId}`,
      );
      return { ok: true, id: producer.id };
    } catch (error) {
      const message = error instanceof Error ? error.message : "produce failed";
      this.logger.warn(`produce failed: ${message}`);
      return { ok: false, error: message };
    }
  }

  async consume(
    socketId: string,
    roomId: string,
    transportId: string,
    producerId: string,
    rtpCapabilities: MediasoupTypes.RtpCapabilities,
  ): Promise<ConsumeResponse> {
    try {
      const room = this.getRoomOrThrow(roomId);
      const peer = this.getPeerOrThrow(room, socketId);
      if (peer.role !== "panel") {
        throw new Error("Only panels can consume");
      }
      const transport = peer.transports.get(transportId);
      if (!transport) {
        throw new Error("Transport not found");
      }
      if (!room.router.canConsume({ producerId, rtpCapabilities })) {
        throw new Error("Cannot consume this producer with given capabilities");
      }
      const producerPeerId = room.activeAudioProducerPeerId ?? "sender";
      const consumer = await transport.consume({
        producerId,
        rtpCapabilities,
        paused: false,
      });
      peer.consumers.set(consumer.id, consumer);
      consumer.on("transportclose", () => {
        peer.consumers.delete(consumer.id);
      });
      this.logger.log(
        `consume | consumer=${consumer.id} producer=${producerId} socket=${socketId}`,
      );
      return {
        ok: true,
        id: consumer.id,
        producerId,
        kind: "audio",
        rtpParameters: consumer.rtpParameters,
        peerId: producerPeerId,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "consume failed";
      this.logger.warn(`consume failed: ${message}`);
      return { ok: false, error: message };
    }
  }

  removePeer(socketId: string): void {
    for (const [roomId, room] of this.rooms) {
      const peer = room.peers.get(socketId);
      if (!peer) {
        continue;
      }
      for (const transport of peer.transports.values()) {
        transport.close();
      }
      peer.transports.clear();
      peer.producers.clear();
      peer.consumers.clear();
      room.peers.delete(socketId);
      if (room.activeAudioProducerPeerId === socketId) {
        room.activeAudioProducerId = undefined;
        room.activeAudioProducerPeerId = undefined;
      }
      this.logger.log(`peer left | socket=${socketId} room=${roomId}`);
      if (room.peers.size === 0) {
        room.router.close();
        this.rooms.delete(roomId);
        this.logger.log(`Room destroyed (empty): ${roomId}`);
      }
    }
  }

  buildNewProducerPayload(room: RoomRecord): NewProducerEvent | undefined {
    if (!room.activeAudioProducerId || !room.activeAudioProducerPeerId) {
      return undefined;
    }
    return {
      producerId: room.activeAudioProducerId,
      peerId: room.activeAudioProducerPeerId,
    };
  }

  getNewProducerEvent(roomId: string): NewProducerEvent | undefined {
    const room = this.rooms.get(roomId);
    if (!room) {
      return undefined;
    }
    return this.buildNewProducerPayload(room);
  }
}
