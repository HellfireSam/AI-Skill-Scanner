/**
 * ClamAV scanner over the clamd TCP protocol (INSTREAM).
 *
 * A production-compatible scanner without a native dependency: connect to clamd,
 * stream `zINSTREAM\0` followed by length-prefixed chunks and a zero-length
 * terminator, and read the reply (`stream: OK`, `stream: ... FOUND`, anything else
 * is an error). A scanner outage times out and rejects the upload rather than
 * letting an unscanned file through.
 */

import net from "node:net";
import type { MalwareScanner, ScanInput, ScanResult } from "./types";

export interface ClamAvOptions {
  host: string;
  port: number;
  timeoutMs: number;
}

const CHUNK_SIZE = 64 * 1024;

export class ClamAvScanner implements MalwareScanner {
  readonly kind = "clamav" as const;
  private readonly options: ClamAvOptions;

  constructor(options: ClamAvOptions) {
    this.options = options;
  }

  async scan(input: ScanInput): Promise<ScanResult> {
    try {
      const reply = await this.streamToClamAv(input.bytes);
      const normalised = reply.trim();
      if (normalised.endsWith("OK")) return { status: "clean", detail: null };
      if (normalised.includes("FOUND")) {
        return { status: "infected", detail: normalised.slice(0, 500) };
      }
      return { status: "error", detail: `Unexpected ClamAV reply: ${normalised.slice(0, 500)}` };
    } catch (error) {
      return {
        status: "error",
        detail: `ClamAV scan failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  private streamToClamAv(bytes: Uint8Array): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const socket = net.connect({ host: this.options.host, port: this.options.port });
      let reply = "";
      let settled = false;
      const finish = (error: Error | null, value?: string): void => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (error) reject(error);
        else resolve(value ?? "");
      };
      const timer = setTimeout(() => finish(new Error("scanner timed out")), this.options.timeoutMs);
      timer.unref?.();
      socket.on("connect", () => {
        socket.write("zINSTREAM\0");
        for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
          const chunk = bytes.subarray(offset, offset + CHUNK_SIZE);
          const header = Buffer.alloc(4);
          header.writeUInt32BE(chunk.length, 0);
          socket.write(header);
          socket.write(chunk);
        }
        const end = Buffer.alloc(4);
        end.writeUInt32BE(0, 0);
        socket.write(end);
      });
      socket.on("data", (chunk: Buffer) => {
        reply += chunk.toString("utf8");
        if (reply.includes("\0") || reply.includes("\n")) {
          clearTimeout(timer);
          finish(null, reply.replace(/\0/g, "").trim());
        }
      });
      socket.on("error", (error) => {
        clearTimeout(timer);
        finish(error);
      });
      socket.on("close", () => {
        clearTimeout(timer);
        if (!settled) finish(null, reply.replace(/\0/g, "").trim());
      });
    });
  }
}
