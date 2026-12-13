#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct EditGoEngine EditGoEngine;

typedef struct EditGoEvaluatedLayerC {
    char track_id[64];
    char clip_id[64];
    char asset_id[64];
    int32_t track_kind;
    int64_t clip_local_us;
    int64_t source_pts_us;
    double pos_x;
    double pos_y;
    double scale;
    double rotation_deg;
    double opacity;
    double volume;
    char primary_lut_id[64];
    double primary_lut_intensity;
} EditGoEvaluatedLayerC;

typedef struct EditGoFrameEvalC {
    int64_t timeline_pts_us;
    uint32_t layer_count;
    EditGoEvaluatedLayerC layers[16];
} EditGoFrameEvalC;

EditGoEngine* editgo_engine_create(void);
void editgo_engine_destroy(EditGoEngine* engine);

// Returns 1 on success, 0 on error (error written to err_buf if provided).
int32_t editgo_engine_load_json(EditGoEngine* engine,
                                const char* json_str,
                                int32_t strict_bundle_uris,
                                char* err_buf,
                                size_t err_buf_len);

// Zero-allocation evaluation into caller-owned struct.
int32_t editgo_engine_evaluate_frame(const EditGoEngine* engine,
                                     int64_t timeline_pts_us,
                                     EditGoFrameEvalC* out_frame);

int32_t editgo_engine_apply_dsl_json(EditGoEngine* engine,
                                     const char* dsl_json,
                                     char* err_buf,
                                     size_t err_buf_len);

int32_t editgo_engine_undo(EditGoEngine* engine);
int32_t editgo_engine_redo(EditGoEngine* engine);
int64_t editgo_engine_revision(const EditGoEngine* engine);
int64_t editgo_engine_duration_us(const EditGoEngine* engine);

// Caller must free returned string with editgo_string_free().
char* editgo_engine_export_json(const EditGoEngine* engine, int32_t pretty);
void editgo_string_free(char* ptr);

#ifdef __cplusplus
}
#endif
