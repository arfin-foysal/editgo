#include "editgo/dsl_executor.hpp"
#include "editgo/json_value.hpp"

#include <algorithm>
#include <cmath>
#include <string>

namespace editgo::dsl {

namespace {

using serialization::JsonValue;

bool applyTrimClip(core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* clipIdVal = cmd.find("clipId");
    if (!clipIdVal || !clipIdVal->isString()) {
        err = "trim_clip requires string 'clipId'";
        return false;
    }
    core::Clip* clip = tl.findClip(clipIdVal->asString());
    if (!clip) {
        err = "trim_clip: clip not found: " + clipIdVal->asString();
        return false;
    }
    if (const auto* s = cmd.find("startUs"); s && s->isNumber()) {
        if (s->asInt64() < 0) {
            err = "trim_clip: startUs must be >= 0";
            return false;
        }
        clip->startUs = s->asInt64();
    }
    if (const auto* d = cmd.find("durationUs"); d && d->isNumber()) {
        if (d->asInt64() <= 0) {
            err = "trim_clip: durationUs must be > 0";
            return false;
        }
        clip->durationUs = d->asInt64();
    }
    if (const auto* si = cmd.find("sourceInUs"); si && si->isNumber()) {
        if (si->asInt64() < 0) {
            err = "trim_clip: sourceInUs must be >= 0";
            return false;
        }
        clip->sourceInUs = si->asInt64();
    }
    if (const auto* so = cmd.find("sourceOutUs"); so && so->isNumber()) {
        if (so->asInt64() <= clip->sourceInUs) {
            err = "trim_clip: sourceOutUs must be > sourceInUs";
            return false;
        }
        clip->sourceOutUs = so->asInt64();
    }
    return true;
}

bool applySplitClip(core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* clipIdVal = cmd.find("clipId");
    const auto* splitAtVal = cmd.find("splitAtUs");
    if (!clipIdVal || !clipIdVal->isString() || !splitAtVal || !splitAtVal->isNumber()) {
        err = "split_clip requires 'clipId' and numeric 'splitAtUs'";
        return false;
    }

    core::Track* track = nullptr;
    core::Clip* clip = tl.findClip(clipIdVal->asString(), &track);
    if (!clip || !track) {
        err = "split_clip: clip not found: " + clipIdVal->asString();
        return false;
    }

    const core::Us splitAtUs = splitAtVal->asInt64();
    const core::Us clipEndUs = clip->startUs + clip->durationUs;
    if (splitAtUs <= clip->startUs || splitAtUs >= clipEndUs) {
        err = "split_clip: splitAtUs must lie strictly inside clip bounds";
        return false;
    }

    const core::Us leftDurUs = splitAtUs - clip->startUs;
    const core::Us rightDurUs = clipEndUs - splitAtUs;
    const double speed = (clip->speed > 0.0) ? clip->speed : 1.0;
    const core::Us splitSourceDelta =
        static_cast<core::Us>(std::llround(static_cast<double>(leftDurUs) * speed));

    core::Clip rightClip = *clip;
    if (const auto* newId = cmd.find("newClipId"); newId && newId->isString() && !newId->asString().empty()) {
        rightClip.id = newId->asString();
    } else {
        rightClip.id = clip->id + "_part2";
    }
    rightClip.startUs = splitAtUs;
    rightClip.durationUs = rightDurUs;
    if (!clip->reverse) {
        rightClip.sourceInUs = clip->sourceInUs + splitSourceDelta;
        clip->sourceOutUs = rightClip.sourceInUs;
    } else {
        const core::Us anchorOut = (clip->sourceOutUs > clip->sourceInUs)
            ? clip->sourceOutUs
            : (clip->sourceInUs + clip->durationUs);
        rightClip.sourceOutUs = std::max<core::Us>(clip->sourceInUs, anchorOut - splitSourceDelta);
        clip->sourceInUs = rightClip.sourceOutUs;
    }
    clip->durationUs = leftDurUs;

    // Shift keyframes into right clip local coordinates and filter out-of-range frames
    for (auto& [prop, frames] : clip->keyframes) {
        (void)prop;
        frames.erase(
            std::remove_if(frames.begin(), frames.end(), [leftDurUs](const core::Keyframe& k) {
                return k.timeUs > leftDurUs;
            }),
            frames.end());
    }
    for (auto& [prop, frames] : rightClip.keyframes) {
        (void)prop;
        std::vector<core::Keyframe> shifted;
        for (auto k : frames) {
            if (k.timeUs >= leftDurUs) {
                k.timeUs -= leftDurUs;
                shifted.push_back(k);
            }
        }
        frames = std::move(shifted);
    }

    const auto it = std::find_if(track->clips.begin(), track->clips.end(),
                                 [&](const core::Clip& c) { return c.id == clip->id; });
    track->clips.insert(it + 1, std::move(rightClip));
    return true;
}

bool applySetClipSpeed(core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* clipIdVal = cmd.find("clipId");
    const auto* speedVal = cmd.find("speed");
    if (!clipIdVal || !clipIdVal->isString() || !speedVal || !speedVal->isNumber()) {
        err = "set_clip_speed requires 'clipId' and numeric 'speed'";
        return false;
    }
    const double speed = speedVal->asDouble();
    if (speed < 0.1 || speed > 100.0) {
        err = "set_clip_speed: speed must be in [0.1, 100.0]";
        return false;
    }
    core::Clip* clip = tl.findClip(clipIdVal->asString());
    if (!clip) {
        err = "set_clip_speed: clip not found: " + clipIdVal->asString();
        return false;
    }
    clip->speed = speed;
    if (const auto* pp = cmd.find("preservePitch"); pp && pp->isBool()) {
        clip->preservePitch = pp->asBool(true);
    }
    return true;
}

bool applyLut(core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* clipIdVal = cmd.find("clipId");
    const auto* lutIdVal = cmd.find("lutId");
    if (!clipIdVal || !clipIdVal->isString() || !lutIdVal || !lutIdVal->isString()) {
        err = "apply_lut requires 'clipId' and 'lutId'";
        return false;
    }
    core::Clip* clip = tl.findClip(clipIdVal->asString());
    if (!clip) {
        err = "apply_lut: clip not found: " + clipIdVal->asString();
        return false;
    }
    double intensity = 1.0;
    if (const auto* intenVal = cmd.find("intensity"); intenVal && intenVal->isNumber()) {
        intensity = std::clamp(intenVal->asDouble(1.0), 0.0, 1.0);
    }

    for (auto& fx : clip->effects) {
        if (fx.type == "lut") {
            fx.id = lutIdVal->asString();
            fx.intensity = intensity;
            return true;
        }
    }
    clip->effects.push_back(core::Effect{"lut", lutIdVal->asString(), intensity});
    return true;
}

bool applyAddAdjustmentLayer(core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* lutIdVal = cmd.find("lutId");
    if (!lutIdVal || !lutIdVal->isString() || lutIdVal->asString().empty()) {
        err = "add_adjustment_layer requires non-empty 'lutId'";
        return false;
    }
    const core::Us startUs = [&]() -> core::Us {
        if (const auto* s = cmd.find("startUs"); s && s->isNumber()) {
            return std::max<core::Us>(0, s->asInt64(0));
        }
        return 0;
    }();

    core::Us durationUs = 0;
    if (const auto* d = cmd.find("durationUs"); d) {
        if (d->isString() && d->asString() == "timeline_end") {
            durationUs = std::max<core::Us>(0, tl.durationUs() - startUs);
        } else if (d->isNumber()) {
            durationUs = std::max<core::Us>(0, d->asInt64(0));
        }
    }
    if (durationUs <= 0) {
        err = "add_adjustment_layer: resolved durationUs must be > 0";
        return false;
    }

    double intensity = 1.0;
    if (const auto* intenVal = cmd.find("intensity"); intenVal && intenVal->isNumber()) {
        intensity = std::clamp(intenVal->asDouble(1.0), 0.0, 1.0);
    }

    core::Track* adjTrack = nullptr;
    if (const auto* tid = cmd.find("trackId"); tid && tid->isString()) {
        adjTrack = tl.findTrack(tid->asString());
    }
    if (!adjTrack) {
        for (auto& tr : tl.tracks) {
            if (tr.kind == core::TrackKind::Adjustment) {
                adjTrack = &tr;
                break;
            }
        }
    }
    if (!adjTrack) {
        core::Track created;
        created.id = "trk_adj1";
        created.kind = core::TrackKind::Adjustment;
        tl.tracks.push_back(std::move(created));
        adjTrack = &tl.tracks.back();
    }

    core::Clip adjClip;
    adjClip.id = "adj_" + std::to_string(adjTrack->clips.size() + 1);
    adjClip.startUs = startUs;
    adjClip.durationUs = durationUs;
    adjClip.sourceInUs = 0;
    adjClip.sourceOutUs = durationUs;
    adjClip.effects.push_back(core::Effect{"lut", lutIdVal->asString(), intensity});
    adjTrack->clips.push_back(std::move(adjClip));
    return true;
}

bool validateDetectAndTrimSilence(const core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* tid = cmd.find("trackId");
    if (!tid || !tid->isString() || !tl.findTrack(tid->asString())) {
        err = "detect_and_trim_silence: valid 'trackId' required";
        return false;
    }
    if (const auto* thresh = cmd.find("thresholdDb"); thresh && thresh->isNumber()) {
        if (thresh->asDouble() < -90.0 || thresh->asDouble() > 0.0) {
            err = "detect_and_trim_silence: thresholdDb out of [-90, 0] range";
            return false;
        }
    }
    if (const auto* minMs = cmd.find("minSilenceMs"); minMs && minMs->isNumber()) {
        if (minMs->asInt64() < 50 || minMs->asInt64() > 30000) {
            err = "detect_and_trim_silence: minSilenceMs out of [50, 30000] range";
            return false;
        }
    }
    return true;
}

bool validateGenerateCaptions(const core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* sid = cmd.find("sourceTrackId");
    if (!sid || !sid->isString() || !tl.findTrack(sid->asString())) {
        err = "generate_captions: valid 'sourceTrackId' required";
        return false;
    }
    const auto* lang = cmd.find("language");
    if (!lang || !lang->isString() || lang->asString().empty()) {
        err = "generate_captions: 'language' required";
        return false;
    }
    return true;
}

bool applyColorGrade(core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* clipIdVal = cmd.find("clipId");
    if (!clipIdVal || !clipIdVal->isString()) {
        err = "apply_color_grade requires string 'clipId'";
        return false;
    }
    core::Clip* clip = tl.findClip(clipIdVal->asString());
    if (!clip) {
        err = "apply_color_grade: clip not found: " + clipIdVal->asString();
        return false;
    }
    clip->colorGrade.hasCustomValues = true;
    if (const auto* v = cmd.find("exposure"); v && v->isNumber()) {
        clip->colorGrade.exposure = std::clamp(v->asDouble(0.0), -1.0, 1.0);
    }
    if (const auto* v = cmd.find("contrast"); v && v->isNumber()) {
        clip->colorGrade.contrast = std::clamp(v->asDouble(1.0), 0.5, 1.5);
    }
    if (const auto* v = cmd.find("temperature"); v && v->isNumber()) {
        clip->colorGrade.temperature = std::clamp(v->asDouble(0.0), -1.0, 1.0);
    }
    if (const auto* v = cmd.find("saturation"); v && v->isNumber()) {
        clip->colorGrade.saturation = std::clamp(v->asDouble(1.0), 0.0, 2.0);
    }
    if (const auto* v = cmd.find("vignette"); v && v->isNumber()) {
        clip->colorGrade.vignette = std::clamp(v->asDouble(0.0), 0.0, 1.0);
    }
    return true;
}

bool applyAddReviewMarker(core::Timeline& tl, const JsonValue& cmd, std::string& err) {
    const auto* commentVal = cmd.find("comment");
    if (!commentVal || !commentVal->isString() || commentVal->asString().empty()) {
        err = "add_review_marker requires non-empty 'comment'";
        return false;
    }
    core::ReviewMarker rm;
    if (const auto* idVal = cmd.find("id"); idVal && idVal->isString() && !idVal->asString().empty()) {
        rm.id = idVal->asString();
    } else {
        rm.id = "rev_" + std::to_string(tl.reviewMarkers.size() + 1);
    }
    if (const auto* tVal = cmd.find("timeUs"); tVal && tVal->isNumber()) {
        if (tVal->asInt64() < 0) {
            err = "add_review_marker: timeUs must be >= 0";
            return false;
        }
        rm.timeUs = tVal->asInt64();
    }
    if (const auto* aVal = cmd.find("author"); aVal && aVal->isString()) {
        rm.author = aVal->asString();
    }
    rm.comment = commentVal->asString();
    tl.reviewMarkers.push_back(std::move(rm));
    return true;
}

}  // namespace

DslExecutionResult executeDslBatchJson(core::TimelineSession& session, const std::string& dslJson) {
    DslExecutionResult result;
    JsonValue root;
    if (!serialization::parseJson(dslJson, root, result.errorMessage)) {
        return result;
    }
    if (!root.isObject()) {
        result.errorMessage = "DSL payload must be a JSON object";
        return result;
    }

    const auto* txId = root.find("transactionId");
    if (!txId || !txId->isString() || txId->asString().empty()) {
        result.errorMessage = "DSL payload missing non-empty 'transactionId'";
        return result;
    }
    result.transactionId = txId->asString();

    if (const auto* sum = root.find("summary"); sum && sum->isString()) {
        result.summary = sum->asString();
    }

    const auto* cmdsVal = root.find("commands");
    if (!cmdsVal || !cmdsVal->isArray() || cmdsVal->asArray().empty()) {
        result.errorMessage = "DSL payload requires non-empty 'commands' array";
        return result;
    }

    const auto& cmds = cmdsVal->asArray();
    std::string execError;
    size_t count = 0;

    const bool committed = session.applyEdit(
        result.summary.empty() ? ("AI DSL " + result.transactionId) : result.summary,
        [&](core::Timeline& working) -> bool {
            for (const auto& cmd : cmds) {
                if (!cmd.isObject()) {
                    execError = "DSL command entry must be an object";
                    return false;
                }
                const auto* opVal = cmd.find("op");
                if (!opVal || !opVal->isString()) {
                    execError = "DSL command missing string 'op'";
                    return false;
                }
                const std::string& op = opVal->asString();
                bool ok = false;
                if (op == "trim_clip") {
                    ok = applyTrimClip(working, cmd, execError);
                } else if (op == "split_clip") {
                    ok = applySplitClip(working, cmd, execError);
                } else if (op == "set_clip_speed") {
                    ok = applySetClipSpeed(working, cmd, execError);
                } else if (op == "apply_lut") {
                    ok = applyLut(working, cmd, execError);
                } else if (op == "add_adjustment_layer") {
                    ok = applyAddAdjustmentLayer(working, cmd, execError);
                } else if (op == "detect_and_trim_silence") {
                    ok = validateDetectAndTrimSilence(working, cmd, execError);
                } else if (op == "generate_captions") {
                    ok = validateGenerateCaptions(working, cmd, execError);
                } else if (op == "apply_color_grade") {
                    ok = applyColorGrade(working, cmd, execError);
                } else if (op == "add_review_marker") {
                    ok = applyAddReviewMarker(working, cmd, execError);
                } else {
                    execError = "Unknown DSL op: " + op;
                    ok = false;
                }

                if (!ok) {
                    return false;
                }
                ++count;
            }
            return true;
        });

    if (!committed) {
        result.ok = false;
        result.errorMessage = execError.empty() ? "Cannot apply DSL during active gesture" : execError;
        result.executedCommandCount = 0;
        return result;
    }

    result.ok = true;
    result.executedCommandCount = count;
    return result;
}

}  // namespace editgo::dsl
