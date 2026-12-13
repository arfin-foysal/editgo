export interface StoredAssetHandle {
  uri: string;
  name: string;
  sizeBytes: number;
  sha256: string;
  storedInOpfs: boolean;
  readArrayBuffer: () => Promise<ArrayBuffer>;
}

const memoryFallback = new Map<string, ArrayBuffer>();

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (!crypto?.subtle) {
    return 'unavailable';
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function writeOpfsRelative(relUri: string, buffer: ArrayBuffer): Promise<boolean> {
  if (!navigator.storage?.getDirectory) return false;
  const parts = relUri.split('/').filter(Boolean);
  if (parts.length < 1) return false;
  try {
    let dir = await navigator.storage.getDirectory();
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: true });
    }
    const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(buffer);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function readOpfsRelative(relUri: string): Promise<ArrayBuffer | null> {
  if (!relUri) return null;
  if (memoryFallback.has(relUri)) {
    return memoryFallback.get(relUri)!;
  }
  if (!navigator.storage?.getDirectory) return null;
  const parts = relUri.split('/').filter(Boolean);
  if (parts.length < 1) return null;
  try {
    let dir = await navigator.storage.getDirectory();
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: false });
    }
    const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: false });
    const file = await fileHandle.getFile();
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}

export async function importMediaToOpfs(file: File | Blob, fileName: string): Promise<StoredAssetHandle> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uri = `media/${safeName}`;
  const buffer = await file.arrayBuffer();
  const sha256 = await computeSha256Hex(buffer);

  const storedInOpfs = await writeOpfsRelative(uri, buffer);
  if (!storedInOpfs) {
    memoryFallback.set(uri, buffer);
  }

  return {
    uri,
    name: safeName,
    sizeBytes: buffer.byteLength,
    sha256,
    storedInOpfs,
    readArrayBuffer: async () => {
      const data = await readOpfsRelative(uri);
      if (!data) throw new Error(`Missing media buffer for ${uri}`);
      return data;
    },
  };
}

export async function saveProxyToOpfs(
  sha256: string,
  targetHeight: number,
  buffer: ArrayBuffer,
): Promise<{ proxyUri: string; storedInOpfs: boolean }> {
  const shortHash = sha256.slice(0, 16) || String(Date.now());
  const proxyUri = `proxies/${shortHash}_${targetHeight}p.mp4`;
  const storedInOpfs = await writeOpfsRelative(proxyUri, buffer);
  if (!storedInOpfs) {
    memoryFallback.set(proxyUri, buffer);
  }
  return { proxyUri, storedInOpfs };
}
