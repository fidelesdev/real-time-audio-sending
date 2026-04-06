import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import * as mediasoup from "mediasoup";
import type { types as MediasoupTypes } from "mediasoup";

const AUDIO_CODECS: MediasoupTypes.RouterRtpCodecCapability[] = [
  {
    kind: "audio",
    mimeType: "audio/opus",
    clockRate: 48000,
    channels: 2,
  },
];

@Injectable()
export class MediasoupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediasoupService.name);
  private worker: MediasoupTypes.Worker | undefined;

  getListenIps(): MediasoupTypes.TransportListenInfo[] {
    const announcedIp = process.env.MEDIASOUP_ANNOUNCED_IP ?? "127.0.0.1";
    return [
      {
        ip: "0.0.0.0",
        announcedIp,
        protocol: "udp",
      },
      {
        ip: "0.0.0.0",
        announcedIp,
        protocol: "tcp",
      },
    ];
  }

  async onModuleInit(): Promise<void> {
    this.worker = await mediasoup.createWorker({
      logLevel: "warn",
      rtcMinPort: Number(process.env.MEDIASOUP_MIN_PORT ?? 40000),
      rtcMaxPort: Number(process.env.MEDIASOUP_MAX_PORT ?? 49999),
    });
    this.worker.on("died", () => {
      this.logger.error("mediasoup Worker died — exiting process");
      process.exit(1);
    });
    this.logger.log("mediasoup Worker created");
  }

  async onModuleDestroy(): Promise<void> {
    this.worker?.close();
    this.worker = undefined;
  }

  async createRouter(): Promise<MediasoupTypes.Router> {
    if (!this.worker) {
      throw new Error("mediasoup Worker not ready");
    }
    const router = await this.worker.createRouter({
      mediaCodecs: AUDIO_CODECS,
    });
    this.logger.debug(`Router created: ${router.id}`);
    return router;
  }
}
