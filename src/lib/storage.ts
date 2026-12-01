import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * Receipt file storage. Local disk for development; a Supabase Storage
 * implementation (private bucket, signed URLs) replaces this in production.
 */
export interface Storage {
  put(data: Buffer, opts: { fileName: string; userId: string }): Promise<string>;
  get(key: string): Promise<Buffer | null>;
}

export class LocalStorage implements Storage {
  constructor(private root = path.join(process.cwd(), ".data", "files")) {}

  async put(data: Buffer, opts: { fileName: string; userId: string }): Promise<string> {
    const ext = path.extname(opts.fileName).toLowerCase().replace(/[^.a-z0-9]/g, "");
    const key = `${opts.userId}/${randomUUID()}${ext}`;
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
    return key;
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.resolve(key));
    } catch {
      return null;
    }
  }

  private resolve(key: string): string {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Bad storage key");
    return full;
  }
}

let storage: Storage | undefined;
export function getStorage(): Storage {
  storage ??= new LocalStorage();
  return storage;
}
