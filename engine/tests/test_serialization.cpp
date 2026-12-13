#include "test_harness.hpp"

#include "editgo/timeline_json.hpp"

using namespace editgo::core;
using namespace editgo::serialization;

EDITGO_TEST("Serialization: round-trip Canonical Timeline JSON") {
    const std::string input = R"({
      "schemaVersion": "1.0.0",
      "projectId": "proj_01J",
      "revision": 1,
      "title": "Travel Vlog Reel",
      "canvas": {
        "width": 1080,
        "height": 1920,
        "fps": 60,
        "colorSpace": "rec709",
        "background": { "type": "blur", "intensity": 0.6 }
      },
      "assets": {
        "asset_01": {
          "type": "video",
          "sourceUri": "media/clip_01.mp4",
          "proxyUri": "proxies/clip_01_720p.mp4",
          "sha256": "abc123",
          "durationUs": 15400000,
          "width": 3840,
          "height": 2160,
          "rotationDeg": 90,
          "isVfr": true,
          "colorTransfer": "hlg"
        }
      },
      "tracks": [
        {
          "id": "trk_main",
          "kind": "video",
          "isMagnetic": true,
          "clips": [
            {
              "id": "clip_01",
              "assetId": "asset_01",
              "startUs": 0,
              "durationUs": 5000000,
              "sourceInUs": 1000000,
              "sourceOutUs": 6000000,
              "linkedClipId": "clip_a01",
              "effects": [{ "type": "lut", "id": "warm_cinema_01", "intensity": 0.75 }],
              "keyframes": {}
            }
          ],
          "transitions": [
            { "id": "trn_01", "betweenClipIds": ["clip_01", "clip_02"], "type": "whip_pan", "durationUs": 400000 }
          ]
        }
      ]
    })";

    Timeline parsed;
    std::string err;
    EXPECT_TRUE(parseTimelineJson(input, parsed, err, true));
    EXPECT_EQ(parsed.projectId, "proj_01J");
    EXPECT_EQ(parsed.assets.at("asset_01").durationUs, Us{15'400'000});
    EXPECT_EQ(parsed.assets.at("asset_01").rotationDeg, int32_t{90});
    EXPECT_TRUE(parsed.assets.at("asset_01").isVfr);
    EXPECT_EQ(parsed.tracks[0].clips[0].sourceInUs, Us{1'000'000});
    EXPECT_EQ(parsed.tracks[0].transitions[0].type, "whip_pan");

    const std::string dumped = serializeTimelineJson(parsed, true);
    Timeline reparsed;
    EXPECT_TRUE(parseTimelineJson(dumped, reparsed, err, true));
    EXPECT_EQ(reparsed.durationUs(), Us{5'000'000});
    EXPECT_EQ(reparsed.tracks[0].clips[0].effects[0].id, "warm_cinema_01");
}

EDITGO_TEST("Serialization: rejects unsafe .editgo bundle URIs") {
    EXPECT_TRUE(isSafeBundleUri("media/clip_01.mp4"));
    EXPECT_FALSE(isSafeBundleUri("../secret.mp4"));
    EXPECT_FALSE(isSafeBundleUri("media/../secret.mp4"));
    EXPECT_FALSE(isSafeBundleUri("/etc/passwd"));
    EXPECT_FALSE(isSafeBundleUri("C:\\video\\a.mp4"));
    EXPECT_FALSE(isSafeBundleUri("file:///tmp/a.mp4"));

    const std::string malicious = R"({
      "schemaVersion": "1.0.0",
      "projectId": "proj_bad",
      "assets": {
        "a1": { "type": "video", "sourceUri": "../../etc/passwd", "durationUs": 1000 }
      },
      "tracks": []
    })";

    Timeline tl;
    std::string err;
    EXPECT_FALSE(parseTimelineJson(malicious, tl, err, true));
}

EDITGO_TEST("Serialization: clamps malformed numeric parameters") {
    const std::string extreme = R"({
      "schemaVersion": "1.0.0",
      "projectId": "proj_clamp",
      "revision": -5,
      "canvas": { "width": 999999, "height": -10, "fps": 1000 },
      "assets": {},
      "tracks": []
    })";

    Timeline tl;
    std::string err;
    EXPECT_TRUE(parseTimelineJson(extreme, tl, err, true));
    EXPECT_EQ(tl.revision, int64_t{1});
    EXPECT_EQ(tl.canvas.width, int32_t{16384});
    EXPECT_EQ(tl.canvas.height, int32_t{1});
    EXPECT_NEAR(tl.canvas.fps, 240.0, 1e-6);
}

EDITGO_TEST("Serialization: round-trip Phase 4 reviewMarkers and colorGrade") {
    const std::string input = R"({
      "schemaVersion": "1.0.0",
      "projectId": "proj_p4",
      "revision": 3,
      "canvas": { "width": 1920, "height": 1080, "fps": 60 },
      "assets": {},
      "tracks": [
        {
          "id": "trk_main",
          "kind": "video",
          "isMagnetic": true,
          "clips": [
            {
              "id": "clip_01",
              "assetId": "asset_01",
              "startUs": 0,
              "durationUs": 3000000,
              "sourceInUs": 0,
              "sourceOutUs": 3000000,
              "colorGrade": { "exposure": 0.2, "contrast": 1.15, "temperature": -0.1, "saturation": 1.2, "vignette": 0.3 }
            }
          ]
        }
      ],
      "reviewMarkers": [
        { "id": "rev_1", "timeUs": 1500000, "author": "Client", "comment": "Match shot warmth", "resolved": false }
      ]
    })";

    Timeline parsed;
    std::string err;
    EXPECT_TRUE(parseTimelineJson(input, parsed, err, true));
    EXPECT_EQ(parsed.reviewMarkers.size(), size_t{1});
    EXPECT_EQ(parsed.reviewMarkers[0].timeUs, Us{1'500'000});
    EXPECT_TRUE(parsed.tracks[0].clips[0].colorGrade.hasCustomValues);
    EXPECT_NEAR(parsed.tracks[0].clips[0].colorGrade.contrast, 1.15, 1e-6);

    const std::string dumped = serializeTimelineJson(parsed, false);
    Timeline reparsed;
    EXPECT_TRUE(parseTimelineJson(dumped, reparsed, err, true));
    EXPECT_EQ(reparsed.reviewMarkers.size(), size_t{1});
    EXPECT_EQ(reparsed.reviewMarkers[0].comment, "Match shot warmth");
}
