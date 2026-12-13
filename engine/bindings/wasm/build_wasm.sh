#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
OUT_REL="apps/web/src/wasm"

EMCC_FLAGS=(
  -std=c++20 -O3 -flto -msimd128
  -Iengine/core/include
  -Iengine/serialization/include
  -Iengine/dsl/include
  -Iengine/bindings/c_api
  engine/bindings/wasm/wasm_bridge.cpp
  engine/bindings/c_api/editgo_c_api.cpp
  engine/core/src/timeline.cpp
  engine/core/src/evaluator.cpp
  engine/core/src/vfr_clock.cpp
  engine/core/src/history.cpp
  engine/serialization/src/json_value.cpp
  engine/serialization/src/timeline_json.cpp
  engine/dsl/src/dsl_executor.cpp
  -sMODULARIZE=1
  -sEXPORT_ES6=1
  -sENVIRONMENT=web,worker
  -sALLOW_MEMORY_GROWTH=1
  -sFILESYSTEM=0
  -sEXPORTED_FUNCTIONS='["_malloc","_free","_wasm_create_engine","_wasm_destroy_engine","_wasm_load_json","_wasm_evaluate_frame","_wasm_apply_dsl_json","_wasm_undo","_wasm_redo","_wasm_get_revision","_wasm_get_duration_us","_wasm_export_json","_wasm_free_string"]'
  -sEXPORTED_RUNTIME_METHODS='["UTF8ToString","stringToUTF8","lengthBytesUTF8","HEAP32","HEAPU32","HEAPF64","HEAPU8"]'
  -o "$OUT_REL/editgo_core.mjs"
)

mkdir -p "$REPO_ROOT/$OUT_REL"

if command -v em++ >/dev/null 2>&1; then
  (cd "$REPO_ROOT" && em++ "${EMCC_FLAGS[@]}")
elif command -v docker >/dev/null 2>&1; then
  echo "Using docker emscripten/emsdk..."
  docker run --rm --user "$(id -u):$(id -g)" -v "$REPO_ROOT:/src" -w /src emscripten/emsdk \
    em++ "${EMCC_FLAGS[@]}"
else
  echo "ERROR: Neither em++ nor docker found." >&2
  exit 1
fi

WASM_RAW_BYTES=$(wc -c < "$REPO_ROOT/$OUT_REL/editgo_core.wasm")
WASM_GZIP_BYTES=$(gzip -c "$REPO_ROOT/$OUT_REL/editgo_core.wasm" | wc -c)
echo "Built $OUT_REL/editgo_core.wasm (raw: $WASM_RAW_BYTES bytes, gzipped: $WASM_GZIP_BYTES bytes)"
