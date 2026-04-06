import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const logger = new Logger("Bootstrap");
  const app = await NestFactory.create(AppModule, {
    logger: ["log", "error", "warn", "debug", "verbose"],
  });
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  logger.log(`HTTP + Socket.IO listening on port ${port}`);
}

void bootstrap();
