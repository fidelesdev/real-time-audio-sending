import { Logger } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import type {
  ConnectTransportPayload,
  ConsumePayload,
  CreateTransportPayload,
  GetRtpCapabilitiesPayload,
  JoinRoomPayload,
  ProducePayload,
} from "@rtc/shared-types";
import type { Server, Socket } from "socket.io";
import type { types as MediasoupTypes } from "mediasoup";
import { RoomManager } from "./room.manager";

interface SocketSession {
  roomId?: string;
  audioProducerId?: string;
}

@WebSocketGateway({
  cors: { origin: "*" },
  transports: ["websocket", "polling"],
})
export class WebrtcGateway implements OnGatewayDisconnect {
  private readonly logger = new Logger(WebrtcGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(private readonly roomManager: RoomManager) {}

  handleDisconnect(client: Socket): void {
    const session = client.data as SocketSession;
    const roomId = session.roomId;
    const producerId = session.audioProducerId;
    this.roomManager.removePeer(client.id);
    if (roomId && producerId) {
      this.logger.log(
        `Signaling: producer-closed broadcast | room=${roomId} producer=${producerId}`,
      );
      this.server.to(roomId).emit("producer-closed", { producerId });
    }
    this.logger.debug(`Socket disconnected: ${client.id}`);
  }

  @SubscribeMessage("join-room")
  async handleJoinRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: JoinRoomPayload,
  ): Promise<unknown> {
    const { roomId, role } = body;
    this.logger.log(
      `WS join-room | socket=${client.id} room=${roomId} role=${role}`,
    );
    const result = await this.roomManager.joinRoom(client.id, roomId, role);
    if (result.ok) {
      void client.join(roomId);
      const session = client.data as SocketSession;
      session.roomId = roomId;
    }
    return result;
  }

  @SubscribeMessage("get-rtp-capabilities")
  handleGetRtpCapabilities(
    @MessageBody() body: GetRtpCapabilitiesPayload,
  ): unknown {
    try {
      const caps = this.roomManager.getRouterRtpCapabilities(body.roomId);
      this.logger.debug(`get-rtp-capabilities | room=${body.roomId}`);
      return { ok: true, rtpCapabilities: caps };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "get-rtp-capabilities failed";
      return { ok: false, error: message };
    }
  }

  @SubscribeMessage("create-transport")
  async handleCreateTransport(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: CreateTransportPayload,
  ): Promise<unknown> {
    this.logger.debug(
      `create-transport | socket=${client.id} room=${body.roomId} dir=${body.direction}`,
    );
    return this.roomManager.createTransport(
      client.id,
      body.roomId,
      body.direction,
    );
  }

  @SubscribeMessage("connect-transport")
  async handleConnectTransport(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: ConnectTransportPayload,
  ): Promise<unknown> {
    this.logger.debug(
      `connect-transport | socket=${client.id} transport=${body.transportId}`,
    );
    return this.roomManager.connectTransport(
      client.id,
      body.roomId,
      body.transportId,
      body.dtlsParameters as MediasoupTypes.DtlsParameters,
    );
  }

  @SubscribeMessage("produce")
  async handleProduce(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: ProducePayload,
  ): Promise<unknown> {
    this.logger.log(
      `produce request | socket=${client.id} transport=${body.transportId}`,
    );
    const result = await this.roomManager.produce(
      client.id,
      body.roomId,
      body.transportId,
      body.kind as MediasoupTypes.MediaKind,
      body.rtpParameters as MediasoupTypes.RtpParameters,
    );
    if (result.ok) {
      const session = client.data as SocketSession;
      session.audioProducerId = result.id;
      const payload = this.roomManager.getNewProducerEvent(body.roomId);
      if (payload) {
        this.logger.log(
          `Signaling: new-producer | room=${body.roomId} producer=${payload.producerId}`,
        );
        client.to(body.roomId).emit("new-producer", payload);
      }
    }
    return result;
  }

  @SubscribeMessage("consume")
  async handleConsume(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: ConsumePayload,
  ): Promise<unknown> {
    this.logger.debug(
      `consume request | socket=${client.id} producer=${body.producerId}`,
    );
    return this.roomManager.consume(
      client.id,
      body.roomId,
      body.transportId,
      body.producerId,
      body.rtpCapabilities as MediasoupTypes.RtpCapabilities,
    );
  }
}
