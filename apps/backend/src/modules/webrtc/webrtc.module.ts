import { Module } from "@nestjs/common";
import { MediasoupService } from "./mediasoup.service";
import { RoomManager } from "./room.manager";
import { WebrtcGateway } from "./webrtc.gateway";

@Module({
  providers: [MediasoupService, RoomManager, WebrtcGateway],
})
export class WebrtcModule {}
