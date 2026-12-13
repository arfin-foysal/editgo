#import "EditGoEngineBridge.h"

@implementation EditGoEngineBridge {
    EditGoEngine *_engine;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _engine = editgo_engine_create();
    }
    return self;
}

- (void)dealloc {
    if (_engine) {
        editgo_engine_destroy(_engine);
        _engine = nullptr;
    }
}

- (int64_t)revision {
    return _engine ? editgo_engine_revision(_engine) : 0;
}

- (int64_t)durationUs {
    return _engine ? editgo_engine_duration_us(_engine) : 0;
}

- (BOOL)loadJson:(NSString *)jsonStr
    strictBundleUris:(BOOL)strictBundleUris
               error:(NSError * _Nullable * _Nullable)error {
    if (!_engine || !jsonStr) return NO;
    char errBuf[512] = {};
    const int32_t ok = editgo_engine_load_json(
        _engine, jsonStr.UTF8String, strictBundleUris ? 1 : 0, errBuf, sizeof(errBuf));
    if (!ok && error) {
        NSString *msg = errBuf[0] ? [NSString stringWithUTF8String:errBuf] : @"Timeline JSON load failed";
        *error = [NSError errorWithDomain:@"app.editgo.engine"
                                     code:1001
                                 userInfo:@{NSLocalizedDescriptionKey : msg}];
    }
    return ok == 1;
}

- (BOOL)applyDslJson:(NSString *)dslJson error:(NSError * _Nullable * _Nullable)error {
    if (!_engine || !dslJson) return NO;
    char errBuf[512] = {};
    const int32_t ok = editgo_engine_apply_dsl_json(_engine, dslJson.UTF8String, errBuf, sizeof(errBuf));
    if (!ok && error) {
        NSString *msg = errBuf[0] ? [NSString stringWithUTF8String:errBuf] : @"DSL execution failed";
        *error = [NSError errorWithDomain:@"app.editgo.engine"
                                     code:1002
                                 userInfo:@{NSLocalizedDescriptionKey : msg}];
    }
    return ok == 1;
}

- (BOOL)evaluateFrameAtPtsUs:(int64_t)timelinePtsUs outFrame:(EditGoFrameEvalC *)outFrame {
    if (!_engine || !outFrame) return NO;
    return editgo_engine_evaluate_frame(_engine, timelinePtsUs, outFrame) == 1;
}

- (BOOL)undo {
    return _engine && editgo_engine_undo(_engine) == 1;
}

- (BOOL)redo {
    return _engine && editgo_engine_redo(_engine) == 1;
}

- (NSString *)exportJsonPretty:(BOOL)pretty {
    if (!_engine) return @"{}";
    char *raw = editgo_engine_export_json(_engine, pretty ? 1 : 0);
    if (!raw) return @"{}";
    NSString *res = [NSString stringWithUTF8String:raw] ?: @"{}";
    editgo_string_free(raw);
    return res;
}

@end

