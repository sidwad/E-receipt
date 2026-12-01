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
  constructor(private root = path.join(process.env.DATA_DIR || path.join(process.cwd(), ".data"), "files")) {}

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

/** Private Supabase Storage bucket; files are only ever read server-side. */
export class SupabaseStorage implements Storage {
  constructor(
    private url: string,
    private serviceKey: string,
    private bucket = process.env.SUPABASE_BUCKET || "receipts",
  ) {}

  private async client() {
    const { createClient } = await import("@supabase/supabase-js");
    return createClient(this.url, this.serviceKey, { auth: { persistSession: false } });
  }

  async put(data: Buffer, opts: { fileName: string; userId: string }): Promise<string> {
    const ext = path.extname(opts.fileName).toLowerCase().replace(/[^.a-z0-9]/g, "");
    const key = `${opts.userId}/${randomUUID()}${ext}`;
    const { error } = await (await this.client()).storage.from(this.bucket).upload(key, data, { upsert: false });
    if (error) throw new Error(`Upload failed: ${error.message}`);
    return key;
  }

  async get(key: string): Promise<Buffer | null> {
    const { data, error } = await (await this.client()).storage.from(this.bucket).download(key);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  }
}

let storage: Storage | undefined;
export function getStorage(): Storage {
  if (!storage) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (url && key) storage = new SupabaseStorage(url, key);
    else if (process.env.VERCEL) {
      throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY: Vercel's disk does not keep files");
    } else if (process.env.RAILWAY_ENVIRONMENT && !process.env.DATA_DIR) {
      throw new Error("Attach a Railway volume and set DATA_DIR to its mount path, or set the SUPABASE_* variables");
    } else storage = new LocalStorage();
  }
  return storage;
}
