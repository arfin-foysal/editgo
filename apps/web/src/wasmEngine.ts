// TypeScript bridge for the compiled C++20 EditGo Core WASM module (`editgo_core.mjs`).
// Uses dynamic import so apps/web still runs cleanly if WASM hasn't been compiled yet.

interface EmscriptenModule {
  _malloc(size: number): number;
  _free(ptr: number): void;
  _wasm_create_engine(): number;
  _wasm_destroy_engine(engine: number): void;
  _wasm_load_json(
    engine: number,
    jsonPtr: number,
    strictBundleUris: number,
    errBuf: number,
    errBufLen: number,
  ): number;
  _wasm_apply_dsl_json(
    engine: number,
    dslPtr: number,
    errBuf: number,
    errBufLen: number,
  ): number;
  _wasm_undo(engine: number): number;
  _wasm_redo(engine: number): number;
  _wasm_get_revision(engine: number): number | bigint;
  _wasm_get_duration_us(engine: number): number | bigint;
  _wasm_export_json(engine: number, pretty: number): number;
  _wasm_free_string(ptr: number): void;
  UTF8ToString(ptr: number): string;
  stringToUTF8(str: string, outPtr: number, maxBytesToWrite: number): void;
  lengthBytesUTF8(str: string): number;
}

export class WasmCoreBridge {
  private mod: EmscriptenModule;
  private ptr: number;
  readonly wasmLoadMs: number;

  private constructor(mod: EmscriptenModule, ptr: number, wasmLoadMs: number) {
    this.mod = mod;
    this.ptr = ptr;
    this.wasmLoadMs = wasmLoadMs;
  }

  static async tryLoad(): Promise<WasmCoreBridge | null> {
    const t0 = performance.now();
    try {
      const modUrl = new URL('./wasm/editgo_core.mjs', import.meta.url).href;
      const factoryModule = (await import(/* @vite-ignore */ modUrl)) as {
        default: (opts?: Record<string, unknown>) => Promise<EmscriptenModule>;
      };
      const wasmUrl = new URL('./wasm/editgo_core.wasm', import.meta.url).href;
      const mod = await factoryModule.default({
        locateFile: (path: string) => (path.endsWith('.wasm') ? wasmUrl : path),
      });
      const ptr = mod._wasm_create_engine();
      if (!ptr) return null;
      return new WasmCoreBridge(mod, ptr, Number((performance.now() - t0).toFixed(1)));
    } catch {
      return null;
    }
  }

  private allocUtf8(str: string): number {
    const bytes = this.mod.lengthBytesUTF8(str) + 1;
    const p = this.mod._malloc(bytes);
    this.mod.stringToUTF8(str, p, bytes);
    return p;
  }

  loadJson(jsonStr: string, strictBundleUris = true): { ok: boolean; error?: string } {
    const jsonPtr = this.allocUtf8(jsonStr);
    const errSize = 512;
    const errPtr = this.mod._malloc(errSize);
    try {
      const ok = this.mod._wasm_load_json(
        this.ptr,
        jsonPtr,
        strictBundleUris ? 1 : 0,
        errPtr,
        errSize,
      );
      if (!ok) {
        return { ok: false, error: this.mod.UTF8ToString(errPtr) };
      }
      return { ok: true };
    } finally {
      this.mod._free(jsonPtr);
      this.mod._free(errPtr);
    }
  }

  applyDslJson(dslJson: string): { ok: boolean; error?: string } {
    const dslPtr = this.allocUtf8(dslJson);
    const errSize = 512;
    const errPtr = this.mod._malloc(errSize);
    try {
      const ok = this.mod._wasm_apply_dsl_json(this.ptr, dslPtr, errPtr, errSize);
      if (!ok) {
        return { ok: false, error: this.mod.UTF8ToString(errPtr) };
      }
      return { ok: true };
    } finally {
      this.mod._free(dslPtr);
      this.mod._free(errPtr);
    }
  }

  undo(): boolean {
    return this.mod._wasm_undo(this.ptr) === 1;
  }

  redo(): boolean {
    return this.mod._wasm_redo(this.ptr) === 1;
  }

  getRevision(): number {
    return Number(this.mod._wasm_get_revision(this.ptr));
  }

  getDurationUs(): number {
    return Number(this.mod._wasm_get_duration_us(this.ptr));
  }

  exportJson(pretty = false): string {
    const strPtr = this.mod._wasm_export_json(this.ptr, pretty ? 1 : 0);
    if (!strPtr) return '{}';
    try {
      return this.mod.UTF8ToString(strPtr);
    } finally {
      this.mod._wasm_free_string(strPtr);
    }
  }

  destroy(): void {
    if (this.ptr) {
      this.mod._wasm_destroy_engine(this.ptr);
      this.ptr = 0;
    }
  }
}
