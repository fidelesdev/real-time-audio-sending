import type { Socket } from "socket.io-client";

export async function emitAck<T>(
  socket: Socket,
  event: string,
  payload: object,
  timeoutMs = 20000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${event} timeout (${timeoutMs}ms)`));
    }, timeoutMs);

    socket.emit(event, payload, (response: T) => {
      window.clearTimeout(timer);
      if (
        response !== null &&
        typeof response === "object" &&
        "ok" in response &&
        (response as { ok: boolean }).ok === false
      ) {
        const message =
          "error" in response &&
          typeof (response as { error?: string }).error === "string"
            ? (response as { error: string }).error
            : `${event} failed`;
        reject(new Error(message));
        return;
      }
      resolve(response);
    });
  });
}
