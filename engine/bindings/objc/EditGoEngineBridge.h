#pragma once

#import <Foundation/Foundation.h>
#include "editgo_c_api.h"

NS_ASSUME_NONNULL_BEGIN

/**
 * Objective-C++ wrapper around the C++20 EditGo Engine C ABI for iOS AVFoundation / Metal.
 */
@interface EditGoEngineBridge : NSObject

@property(nonatomic, readonly) int64_t revision;
@property(nonatomic, readonly) int64_t durationUs;

- (BOOL)loadJson:(NSString *)jsonStr
    strictBundleUris:(BOOL)strictBundleUris
               error:(NSError * _Nullable * _Nullable)error;

- (BOOL)applyDslJson:(NSString *)dslJson
               error:(NSError * _Nullable * _Nullable)error;

/// Zero-allocation frame evaluation into caller-owned EditGoFrameEvalC buffer.
- (BOOL)evaluateFrameAtPtsUs:(int64_t)timelinePtsUs
                   outFrame:(EditGoFrameEvalC *)outFrame;

- (BOOL)undo;
- (BOOL)redo;
- (NSString *)exportJsonPretty:(BOOL)pretty;

@end

NS_ASSUME_NONNULL_END

