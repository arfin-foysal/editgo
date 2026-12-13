#include "test_harness.hpp"

#include "editgo/evaluator.hpp"
#include "editgo/history.hpp"
#include "editgo/timeline.hpp"
#include "editgo/vfr_clock.hpp"
#include "editgo_c_api.h"

using namespace editgo::core;

EDITGO_TEST("Core: microsecond frame evaluation and keyframes") {
    Timeline tl;
    tl.projectId = "proj_test";

    Track videoTrack;
    videoTrack.id = "trk_main";
    videoTrack.kind = TrackKind::Video;
    videoTrack.isMagnetic = true;

    Clip clip;
    clip.id = "clip_01";
    clip.assetId = "asset_01";
    clip.startUs = 1'000'000;     // 1.0s
    clip.durationUs = 4'000'000;  // 4.0s
    clip.sourceInUs = 500'000;    // 0.5s
    clip.sourceOutUs = 4'500'000; // 4.5s
    clip.effects.push_back(Effect{"lut", "warm_cinema_01", 0.75});
    clip.keyframes[AnimatableProperty::Opacity] = {
        Keyframe{0, 0.0, Easing{EasingType::Linear}},
        Keyframe{2'000'000, 1.0, Easing{EasingType::EaseInOut}}
    };
    clip.keyframes[AnimatableProperty::Scale] = {
        Keyframe{0, 1.0, Easing{EasingType::CubicBezier, 0.25, 0.1, 0.25, 1.0}},
        Keyframe{2'000'000, 2.0, Easing{EasingType::Linear}}
    };

    videoTrack.clips.push_back(clip);
    tl.tracks.push_back(videoTrack);

    FrameEvalResult res;
    evaluateFrame(tl, 500'000, res);
    EXPECT_EQ(res.layerCount, size_t{0});

    evaluateFrame(tl, 2'000'000, res);  // clipLocalUs = 1.0s (50% of 2s keyframe span)
    EXPECT_EQ(res.layerCount, size_t{1});
    EXPECT_EQ(res.layers[0].clipLocalUs, Us{1'000'000});
    EXPECT_EQ(res.layers[0].sourcePtsUs, Us{1'500'000});
    EXPECT_NEAR(res.layers[0].opacity, 0.5, 1e-6);
    EXPECT_TRUE(res.layers[0].scale > 1.5 && res.layers[0].scale < 2.0);  // Ease-out style cubic bezier
    EXPECT_EQ(res.layers[0].effectCount, size_t{1});
    EXPECT_EQ(res.layers[0].effects[0].id, "warm_cinema_01");
    EXPECT_NEAR(res.layers[0].effects[0].intensity, 0.75, 1e-6);
}

EDITGO_TEST("Core: speed and reverse source PTS mapping") {
    Clip fast;
    fast.durationUs = 2'000'000;
    fast.sourceInUs = 1'000'000;
    fast.sourceOutUs = 5'000'000;
    fast.speed = 2.0;
    EXPECT_EQ(mapTimelineToSourceUs(fast, 1'000'000), Us{3'000'000});

    Clip rev;
    rev.durationUs = 2'000'000;
    rev.sourceInUs = 1'000'000;
    rev.sourceOutUs = 3'000'000;
    rev.reverse = true;
    EXPECT_EQ(mapTimelineToSourceUs(rev, 500'000), Us{2'500'000});
}

EDITGO_TEST("Core: VFR PTS lookup and MasterAudioClock") {
    VfrPtsTable table({0, 16'667, 33'333, 66'667, 83'333});
    EXPECT_EQ(table.snapPts(40'000, false), Us{33'333});
    EXPECT_EQ(table.snapPts(60'000, true), Us{66'667});
    EXPECT_EQ(table.frameIndexForPts(66'667), size_t{3});

    MasterAudioClock clock;
    clock.setPlaying(true);
    clock.advanceBySamples(48000, 48000);
    EXPECT_EQ(clock.ptsUs(), Us{1'000'000});
    EXPECT_TRUE(clock.isPlaying());
}

EDITGO_TEST("Core: gesture coalescing produces one Undo entry") {
    Timeline init;
    init.projectId = "proj_gesture";
    Track tr;
    tr.id = "trk_main";
    Clip c1;
    c1.id = "c1";
    c1.assetId = "a1";
    c1.startUs = 0;
    c1.durationUs = 5'000'000;
    c1.sourceInUs = 0;
    c1.sourceOutUs = 5'000'000;
    tr.clips.push_back(std::move(c1));
    init.tracks.push_back(tr);

    TimelineSession session(init);
    EXPECT_TRUE(session.beginGesture("Adjust LUT intensity"));
    for (int i = 1; i <= 30; ++i) {
        EXPECT_TRUE(session.updateGesturePreview([i](Timeline& tl) {
            tl.tracks[0].clips[0].effects = {Effect{"lut", "warm_01", i / 30.0}};
            return true;
        }));
    }
    EXPECT_EQ(session.undoCount(), size_t{0});
    EXPECT_TRUE(session.commitGesture());
    EXPECT_EQ(session.undoCount(), size_t{1});
    EXPECT_EQ(session.snapshot()->revision, int64_t{2});
    EXPECT_NEAR(session.snapshot()->tracks[0].clips[0].effects[0].intensity, 1.0, 1e-6);

    EXPECT_TRUE(session.undo());
    EXPECT_EQ(session.snapshot()->tracks[0].clips[0].effects.size(), size_t{0});
    EXPECT_TRUE(session.redo());
    EXPECT_EQ(session.snapshot()->tracks[0].clips[0].effects.size(), size_t{1});

    // Cancelled gesture restores pre-gesture state without pushing Undo
    EXPECT_TRUE(session.beginGesture("Temp drag"));
    EXPECT_TRUE(session.updateGesturePreview([](Timeline& tl) {
        tl.title = "Modified";
        return true;
    }));
    EXPECT_TRUE(session.cancelGesture());
    EXPECT_EQ(session.undoCount(), size_t{1});
    EXPECT_EQ(session.snapshot()->title, "Untitled Project");
}

EDITGO_TEST("C API: load JSON, evaluate frame, export JSON") {
    EditGoEngine* eng = editgo_engine_create();
    EXPECT_TRUE(eng != nullptr);

    const char* json = R"({
      "schemaVersion": "1.0.0",
      "projectId": "proj_capi",
      "revision": 3,
      "canvas": { "width": 1080, "height": 1920, "fps": 60 },
      "assets": {
        "a1": { "type": "video", "sourceUri": "media/a1.mp4", "durationUs": 5000000 }
      },
      "tracks": [
        {
          "id": "trk_main",
          "kind": "video",
          "isMagnetic": true,
          "clips": [
            {
              "id": "c1",
              "assetId": "a1",
              "startUs": 0,
              "durationUs": 5000000,
              "sourceInUs": 0,
              "sourceOutUs": 5000000,
              "effects": [{ "type": "lut", "id": "warm_cinema_01", "intensity": 0.8 }]
            }
          ]
        }
      ]
    })";

    char err[256]{};
    EXPECT_EQ(editgo_engine_load_json(eng, json, 1, err, sizeof(err)), 1);
    EXPECT_EQ(editgo_engine_revision(eng), int64_t{3});
    EXPECT_EQ(editgo_engine_duration_us(eng), int64_t{5'000'000});

    EditGoFrameEvalC frame{};
    EXPECT_EQ(editgo_engine_evaluate_frame(eng, 2'500'000, &frame), 1);
    EXPECT_EQ(frame.layer_count, uint32_t{1});
    EXPECT_EQ(std::string(frame.layers[0].primary_lut_id), "warm_cinema_01");
    EXPECT_NEAR(frame.layers[0].primary_lut_intensity, 0.8, 1e-6);

    char* outJson = editgo_engine_export_json(eng, 0);
    EXPECT_TRUE(outJson != nullptr);
    editgo_string_free(outJson);
    editgo_engine_destroy(eng);
}
