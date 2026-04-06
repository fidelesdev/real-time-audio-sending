import { Module } from "@nestjs/common";
import { WebrtcModule } from "./modules/webrtc/webrtc.module";

@Module({
  imports: [WebrtcModule],
})
export class AppModule {}
