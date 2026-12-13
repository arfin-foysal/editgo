#include "test_harness.hpp"

#include "editgo/dsl_executor.hpp"

using namespace editgo::core;
using namespace editgo::dsl;

namespace {

Timeline makeSampleTimeline() {
    Timeline tl;
    tl.projectId = "proj_dsl";

    Track mainTrack;
    mainTrack.id = "trk_main";
    mainTrack.kind = TrackKind::Video;
    mainTrack.isMagnetic = true;

    Clip c1;
    c1.id = "clip_01";
    c1.assetId = "asset_01";
    c1.startUs = 0;
    c1.durationUs = 6'000'000;
    c1.sourceInUs = 0;
    c1.sourceOutUs = 6'000'000;
    c1.keyframes[AnimatableProperty::Opacity] = {
        Keyframe{0, 0.0, Easing{EasingType::Linear}},
        Keyframe{4'000'000, 1.0, Easing{EasingType::Linear}}
    };

    mainTrack.clips.push_back(std::move(c1));
    tl.tracks.push_back(std::move(mainTrack));
    return tl;
}

}  // namespace

EDITGO_TEST("DSL: executes multi-command batch as one atomic Undo transaction") {
    TimelineSession session(makeSampleTimeline());

    const std::string dslJson = R"({
      "transactionId": "tx_9821",
      "summary": "Split clip, adjust speed, apply Warm Cinema adjustment layer, and queue captions.",
      "commands": [
        { "op": "detect_and_trim_silence", "trackId": "trk_main", "thresholdDb": -38, "minSilenceMs": 350 },
        { "op": "split_clip", "clipId": "clip_01", "splitAtUs": 2000000, "newClipId": "clip_02" },
        { "op": "set_clip_speed", "clipId": "clip_02", "speed": 2.0, "preservePitch": true },
        { "op": "add_adjustment_layer", "startUs": 0, "durationUs": "timeline_end", "lutId": "warm_cinema_01", "intensity": 0.75 },
        { "op": "generate_captions", "sourceTrackId": "trk_main", "language": "en", "stylePresetId": "bold_yellow_karaoke" }
      ]
    })";

    const DslExecutionResult res = executeDslBatchJson(session, dslJson);
    EXPECT_TRUE(res.ok);
    EXPECT_EQ(res.transactionId, "tx_9821");
    EXPECT_EQ(res.executedCommandCount, size_t{5});
    EXPECT_EQ(session.undoCount(), size_t{1});

    const auto snap = session.snapshot();
    EXPECT_EQ(snap->tracks.size(), size_t{2});
    EXPECT_EQ(snap->tracks[0].clips.size(), size_t{2});
    EXPECT_EQ(snap->tracks[0].clips[0].durationUs, Us{2'000'000});
    EXPECT_EQ(snap->tracks[0].clips[1].id, "clip_02");
    EXPECT_NEAR(snap->tracks[0].clips[1].speed, 2.0, 1e-6);
    EXPECT_EQ(snap->tracks[1].kind, TrackKind::Adjustment);
    EXPECT_EQ(snap->tracks[1].clips[0].durationUs, Us{6'000'000});

    // Single Undo reverts all 5 commands cleanly
    EXPECT_TRUE(session.undo());
    const auto reverted = session.snapshot();
    EXPECT_EQ(reverted->tracks.size(), size_t{1});
    EXPECT_EQ(reverted->tracks[0].clips.size(), size_t{1});
    EXPECT_EQ(reverted->tracks[0].clips[0].durationUs, Us{6'000'000});
}

EDITGO_TEST("DSL: rolls back entire batch if any command fails validation") {
    TimelineSession session(makeSampleTimeline());

    const std::string badBatch = R"({
      "transactionId": "tx_bad",
      "summary": "Should roll back completely",
      "commands": [
        { "op": "apply_lut", "clipId": "clip_01", "lutId": "warm_cinema_01", "intensity": 0.9 },
        { "op": "split_clip", "clipId": "nonexistent_clip", "splitAtUs": 1000000 }
      ]
    })";

    const DslExecutionResult res = executeDslBatchJson(session, badBatch);
    EXPECT_FALSE(res.ok);
    EXPECT_EQ(session.undoCount(), size_t{0});
    EXPECT_EQ(session.snapshot()->revision, int64_t{1});
    EXPECT_EQ(session.snapshot()->tracks[0].clips[0].effects.size(), size_t{0});
}

EDITGO_TEST("DSL: executes Phase 4 apply_color_grade and add_review_marker atomically") {
    TimelineSession session(makeSampleTimeline());
    const std::string dslJson = R"({
      "transactionId": "tx_p4_color",
      "summary": "Match shot color and log client review note",
      "commands": [
        { "op": "apply_color_grade", "clipId": "clip_01", "exposure": 0.18, "contrast": 1.12, "temperature": 0.25 },
        { "op": "add_review_marker", "id": "rev_99", "timeUs": 1200000, "author": "Director", "comment": "Approved grade" }
      ]
    })";

    const DslExecutionResult res = executeDslBatchJson(session, dslJson);
    EXPECT_TRUE(res.ok);
    EXPECT_EQ(res.executedCommandCount, size_t{2});
    EXPECT_NEAR(session.snapshot()->tracks[0].clips[0].colorGrade.exposure, 0.18, 1e-6);
    EXPECT_EQ(session.snapshot()->reviewMarkers.size(), size_t{1});
    EXPECT_EQ(session.snapshot()->reviewMarkers[0].id, "rev_99");

    EXPECT_TRUE(session.undo());
    EXPECT_EQ(session.snapshot()->reviewMarkers.size(), size_t{0});
    EXPECT_FALSE(session.snapshot()->tracks[0].clips[0].colorGrade.hasCustomValues);
}
