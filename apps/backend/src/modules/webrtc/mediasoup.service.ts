import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import * as mediasoup from "mediasoup";
import type { types as MediasoupTypes } from "mediasoup";
import * as os from "os";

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

  private getLocalIp(): string {
    const interfaces = os.networkInterfaces();
    for (const devName in interfaces) {
      const iface = interfaces[devName];
      if (!iface) continue;
      for (const alias of iface) {
        if (alias.family === "IPv4" && alias.address !== "127.0.0.1" && !alias.internal) {
          return alias.address;
        }
      }
    }
    return "127.0.0.1";
  }

  getListenIps(): MediasoupTypes.TransportListenInfo[] {
    const announcedIp = process.env.MEDIASOUP_ANNOUNCED_IP ?? this.getLocalIp();
    this.logger.debug(\`Mediasoup using announced IP: \${announcedIp}\`);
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
  }

  async createRouter(): Promise<MediasoupTypes.Router> {
    if (!this.worker) throw new Error("Worker not initialized");
    return this.worker.createRouter({ mediaCodecs: AUDIO_CODECS });
  }
}
