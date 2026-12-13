export type DeviceTier = 'LOW' | 'MID' | 'HIGH' | 'ULTRA';

export interface WebCapabilities {
  webgpu: boolean;
  webcodecs: boolean;
  sharedArrayBuffer: boolean;
  crossOriginIsolated: boolean;
  opfs: boolean;
  storagePersisted: boolean;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
  tier: DeviceTier;
  previewHeight: number;
}

export async function probeCapabilities(): Promise<WebCapabilities> {
  const webgpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const webcodecs =
    typeof VideoDecoder !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined';
  const crossOriginIsolated =
    typeof self !== 'undefined' && Boolean((self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated);
  const sharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined' && crossOriginIsolated;
  const opfs =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.storage && typeof navigator.storage.getDirectory === 'function');

  let storagePersisted = false;
  if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
    try {
      storagePersisted = await navigator.storage.persisted();
      if (!storagePersisted && navigator.storage.persist) {
        storagePersisted = await navigator.storage.persist();
      }
    } catch {
      storagePersisted = false;
    }
  }

  const hardwareConcurrency = navigator.hardwareConcurrency || 4;
  const deviceMemoryGb =
    (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null;

  let tier: DeviceTier = 'MID';
  let previewHeight = 720;
  if ((deviceMemoryGb !== null && deviceMemoryGb <= 4) || hardwareConcurrency <= 2) {
    tier = 'LOW';
    previewHeight = 540;
  } else if (hardwareConcurrency >= 12 && (deviceMemoryGb === null || deviceMemoryGb >= 8) && webgpu) {
    tier = 'ULTRA';
    previewHeight = 1080;
  } else if (hardwareConcurrency >= 8 && webgpu) {
    tier = 'HIGH';
    previewHeight = 1080;
  }

  return {
    webgpu,
    webcodecs,
    sharedArrayBuffer,
    crossOriginIsolated,
    opfs,
    storagePersisted,
    hardwareConcurrency,
    deviceMemoryGb,
    tier,
    previewHeight,
  };
}
