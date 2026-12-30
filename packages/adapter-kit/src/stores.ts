import type { ListedObject } from "./interfaces.js";
import type { AdapterContext, AdapterDescriptor } from "./types.js";

export interface SecretRecord {
  id: string;
  /** Opaque reference; persisted in the existing ciphertext column. */
  ref: string;
  ciphertext: string;
}

export type SecretContext = string | { recordId: string; signal?: AbortSignal };
export interface SecretPutOptions {
  recordId?: string;
  ephemeral?: boolean;
  /**
   * A store that keeps entries remotely calls this with the new entry before writing it, and does
   * not write when it rejects, so a backup can name the entry before it exists.
   */
  beforeWrite?: (entry: { recordId: string; ref: string }) => Promise<void>;
}
/** Receives the changed secret ref, or its `sha256:` digest on cross-process signals. */
export type SecretChangeListener = (ref: string) => void;

export interface ArtifactPut {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface ArtifactStreamPut {
  name: string;
  mimeType: string;
  bytes: AsyncIterable<Uint8Array>;
}

/**
 * A bucket of opaque objects on an S3-compatible service (or a test fake). Only the API and
 * worker hold one; sandboxes never receive its credentials or object URLs.
 */
export interface ObjectStorage {
  /** Writes the whole stream as one object, replacing any object with that key. */
  put(key: string, body: AsyncIterable<Uint8Array>, signal?: AbortSignal): Promise<void>;
  /** Throws when the object does not exist. */
  get(key: string, signal?: AbortSignal): AsyncIterable<Uint8Array>;
  list(prefix: string, signal?: AbortSignal): AsyncIterable<ListedObject>;
  /** Missing keys are not an error. */
  delete(keys: readonly string[], signal?: AbortSignal): Promise<void>;
}

/** Identifies the data key being wrapped; implementations bind it into the wrap. */
export interface KeyWrapContext {
  spaceId: string;
  version: number;
}

export interface WrappedDataKey {
  masterKeyId: string;
  wrappedKey: string;
}

/**
 * Wraps per-space data keys under master keys it never reveals. The local
 * implementation reads master keys from the environment; a KMS or secret
 * manager adapter implements the same contract.
 */
export interface KeyProvider {
  describe(): AdapterDescriptor<{ rotate: boolean }>;
  /** Master key that new wraps use. Older ids stay valid for unwrap. */
  activeKeyId(): string;
  readonly wrapTimeoutMs?: number;
  wrap(dataKey: Uint8Array, context: KeyWrapContext): Promise<WrappedDataKey>;
  unwrap(wrapped: WrappedDataKey, context: KeyWrapContext): Promise<Uint8Array>;
}

export interface ArtifactStore {
  describe(): AdapterDescriptor<{ stream: boolean }>;
  put(artifact: ArtifactPut, context: AdapterContext): Promise<{ id: string; hash: string }>;
  /** Store bytes from an async stream without buffering the full artifact in memory. */
  putStream(
    artifact: ArtifactStreamPut,
    context: AdapterContext,
  ): Promise<{ id: string; hash: string }>;
  get(id: string, context: AdapterContext): Promise<Uint8Array>;
  /** Stream decrypted plaintext bytes without buffering the full artifact in memory. */
  getStream(id: string, context: AdapterContext): AsyncIterable<Uint8Array>;
  /** Read the complete original within the plaintext byte limit, or reject. */
  getBounded?(id: string, context: AdapterContext, maxBytes: number): Promise<Uint8Array>;
  remove(id: string, context: AdapterContext): Promise<void>;
}

export interface SecretStore {
  describe(): AdapterDescriptor<{ rotate: boolean; degraded?: boolean }>;
  put(
    plaintext: string,
    context: AdapterContext,
    options?: SecretPutOptions,
  ): Promise<SecretRecord>;
  load(ref: string, context: SecretContext): Promise<string>;
  /** Inline encrypted refs have no remote resource; removal is owned by persistence. */
  delete(ref: string, context: SecretContext): Promise<void>;
  /** Whether the ref names a remote resource, which stays until `delete` removes it. */
  isRemote(ref: string): boolean;
  redact(value: string): string;
  onChange(listener: SecretChangeListener): () => void;
  start(): Promise<void>;
  close(): Promise<void>;
}
