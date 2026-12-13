#include "editgo/timeline_json.hpp"
#include "editgo/json_value.hpp"

#include <algorithm>
#include <cctype>

namespace editgo::serialization {

namespace {

int32_t normalizeRotation(int64_t deg) noexcept {
    int64_t mod = deg % 360;
    if (mod < 0) mod += 360;
    if (mod == 90 || mod == 180 || mod == 270) {
        return static_cast<int32_t>(mod);
    }
    return 0;
}

bool parseEffect(const JsonValue& val, core::Effect& out, std::string& err) {
    if (!val.isObject()) {
        err = "Effect must be a JSON object";
        return false;
    }
    if (const auto* typeVal = val.find("type"); typeVal && typeVal->isString()) {
        out.type = typeVal->asString();
    }
    if (const auto* idVal = val.find("id"); idVal && idVal->isString()) {
        out.id = idVal->asString();
    }
    if (const auto* intVal = val.find("intensity"); intVal && intVal->isNumber()) {
        out.intensity = std::clamp(intVal->asDouble(1.0), 0.0, 2.0);
    }
    return !out.type.empty() && !out.id.empty();
}

bool parseKeyframe(const JsonValue& val, core::Keyframe& out, std::string& err) {
    if (!val.isObject()) {
        err = "Keyframe must be a JSON object";
        return false;
    }
    if (const auto* tVal = val.find("timeUs"); tVal && tVal->isNumber()) {
        out.timeUs = std::max<int64_t>(0, tVal->asInt64(0));
    }
    if (const auto* vVal = val.find("value"); vVal && vVal->isNumber()) {
        out.value = vVal->asDouble(0.0);
    }
    if (const auto* easingVal = val.find("easing"); easingVal && easingVal->isObject()) {
        if (const auto* typeVal = easingVal->find("type"); typeVal && typeVal->isString()) {
            if (!core::parseEasingType(typeVal->asString(), out.easing.type)) {
                err = "Unknown easing type: " + typeVal->asString();
                return false;
            }
        }
        if (const auto* cp1 = easingVal->find("cp1"); cp1 && cp1->isArray() && cp1->asArray().size() == 2) {
            out.easing.cp1x = std::clamp(cp1->asArray()[0].asDouble(0.25), 0.0, 1.0);
            out.easing.cp1y = cp1->asArray()[1].asDouble(0.1);
        }
        if (const auto* cp2 = easingVal->find("cp2"); cp2 && cp2->isArray() && cp2->asArray().size() == 2) {
            out.easing.cp2x = std::clamp(cp2->asArray()[0].asDouble(0.25), 0.0, 1.0);
            out.easing.cp2y = cp2->asArray()[1].asDouble(1.0);
        }
    }
    return true;
}

bool parseClip(const JsonValue& val, core::Clip& out, std::string& err) {
    if (!val.isObject()) {
        err = "Clip must be a JSON object";
        return false;
    }
    const auto* idVal = val.find("id");
    if (!idVal || !idVal->isString() || idVal->asString().empty()) {
        err = "Clip missing valid string 'id'";
        return false;
    }
    out.id = idVal->asString();

    if (const auto* assetVal = val.find("assetId"); assetVal && assetVal->isString()) {
        out.assetId = assetVal->asString();
    }
    if (const auto* startVal = val.find("startUs"); startVal && startVal->isNumber()) {
        out.startUs = std::max<int64_t>(0, startVal->asInt64(0));
    }
    if (const auto* durVal = val.find("durationUs"); durVal && durVal->isNumber()) {
        out.durationUs = std::max<int64_t>(0, durVal->asInt64(0));
    }
    if (const auto* inVal = val.find("sourceInUs"); inVal && inVal->isNumber()) {
        out.sourceInUs = std::max<int64_t>(0, inVal->asInt64(0));
    }
    if (const auto* outVal = val.find("sourceOutUs"); outVal && outVal->isNumber()) {
        out.sourceOutUs = std::max<int64_t>(0, outVal->asInt64(0));
    }
    if (const auto* speedVal = val.find("speed"); speedVal && speedVal->isNumber()) {
        out.speed = std::clamp(speedVal->asDouble(1.0), 0.05, 100.0);
    }
    if (const auto* pitchVal = val.find("preservePitch"); pitchVal && pitchVal->isBool()) {
        out.preservePitch = pitchVal->asBool(true);
    }
    if (const auto* revVal = val.find("reverse"); revVal && revVal->isBool()) {
        out.reverse = revVal->asBool(false);
    }
    if (const auto* linkedVal = val.find("linkedClipId"); linkedVal && linkedVal->isString()) {
        out.linkedClipId = linkedVal->asString();
    }
    if (const auto* cgVal = val.find("colorGrade"); cgVal && cgVal->isObject()) {
        out.colorGrade.hasCustomValues = true;
        if (const auto* v = cgVal->find("exposure"); v && v->isNumber()) {
            out.colorGrade.exposure = std::clamp(v->asDouble(0.0), -1.0, 1.0);
        }
        if (const auto* v = cgVal->find("contrast"); v && v->isNumber()) {
            out.colorGrade.contrast = std::clamp(v->asDouble(1.0), 0.5, 1.5);
        }
        if (const auto* v = cgVal->find("temperature"); v && v->isNumber()) {
            out.colorGrade.temperature = std::clamp(v->asDouble(0.0), -1.0, 1.0);
        }
        if (const auto* v = cgVal->find("saturation"); v && v->isNumber()) {
            out.colorGrade.saturation = std::clamp(v->asDouble(1.0), 0.0, 2.0);
        }
        if (const auto* v = cgVal->find("vignette"); v && v->isNumber()) {
            out.colorGrade.vignette = std::clamp(v->asDouble(0.0), 0.0, 1.0);
        }
    }
    if (const auto* fxVal = val.find("effects"); fxVal && fxVal->isArray()) {
        for (const auto& item : fxVal->asArray()) {
            core::Effect fx;
            if (!parseEffect(item, fx, err)) return false;
            out.effects.push_back(std::move(fx));
        }
    }
    if (const auto* kfObj = val.find("keyframes"); kfObj && kfObj->isObject()) {
        for (const auto& [propName, arrVal] : kfObj->asObject()) {
            core::AnimatableProperty prop{};
            if (!core::parseAnimatableProperty(propName, prop) || !arrVal.isArray()) {
                continue;
            }
            std::vector<core::Keyframe> frames;
            for (const auto& kfItem : arrVal.asArray()) {
                core::Keyframe kf;
                if (!parseKeyframe(kfItem, kf, err)) return false;
                frames.push_back(kf);
            }
            out.keyframes.emplace(prop, std::move(frames));
        }
    }
    return true;
}

bool parseTransition(const JsonValue& val, core::Transition& out, std::string& err) {
    if (!val.isObject()) {
        err = "Transition must be a JSON object";
        return false;
    }
    if (const auto* idVal = val.find("id"); idVal && idVal->isString()) {
        out.id = idVal->asString();
    }
    if (const auto* typeVal = val.find("type"); typeVal && typeVal->isString()) {
        out.type = typeVal->asString();
    }
    if (const auto* durVal = val.find("durationUs"); durVal && durVal->isNumber()) {
        out.durationUs = std::clamp<int64_t>(durVal->asInt64(0), 0, 10'000'000);
    }
    if (const auto* betweenVal = val.find("betweenClipIds");
        betweenVal && betweenVal->isArray() && betweenVal->asArray().size() == 2) {
        out.clipAId = betweenVal->asArray()[0].asString();
        out.clipBId = betweenVal->asArray()[1].asString();
    }
    if (out.id.empty() || out.clipAId.empty() || out.clipBId.empty()) {
        err = "Transition missing id or betweenClipIds";
        return false;
    }
    return true;
}

}  // namespace

bool isSafeBundleUri(const std::string& uri) noexcept {
    if (uri.empty()) return false;
    if (uri.front() == '/' || uri.front() == '\\') return false;
    if (uri.size() >= 2 && std::isalpha(static_cast<unsigned char>(uri[0])) && uri[1] == ':') {
        return false;  // Windows drive letter
    }
    if (uri.find("://") != std::string::npos) return false;
    if (uri.find('\\') != std::string::npos) return false;

    for (unsigned char c : uri) {
        if (c < 0x20 || c == 0x7F) return false;
    }

    // Check path segments for "." or ".."
    size_t start = 0;
    while (start <= uri.size()) {
        const size_t slash = uri.find('/', start);
        const std::string segment = (slash == std::string::npos)
            ? uri.substr(start)
            : uri.substr(start, slash - start);
        if (segment.empty() || segment == "." || segment == "..") {
            return false;
        }
        if (slash == std::string::npos) break;
        start = slash + 1;
    }
    return true;
}

bool parseTimelineJson(const std::string& jsonStr,
                       core::Timeline& out,
                       std::string& outError,
                       bool strictBundleUris) {
    JsonValue root;
    if (!parseJson(jsonStr, root, outError)) {
        return false;
    }
    if (!root.isObject()) {
        outError = "Timeline root must be a JSON object";
        return false;
    }

    core::Timeline tl;
    if (const auto* sv = root.find("schemaVersion"); sv && sv->isString()) {
        tl.schemaVersion = sv->asString();
    }
    if (const auto* pid = root.find("projectId"); pid && pid->isString()) {
        tl.projectId = pid->asString();
    }
    if (const auto* rev = root.find("revision"); rev && rev->isNumber()) {
        tl.revision = std::max<int64_t>(1, rev->asInt64(1));
    }
    if (const auto* title = root.find("title"); title && title->isString()) {
        tl.title = title->asString();
    }

    if (const auto* canvasVal = root.find("canvas"); canvasVal && canvasVal->isObject()) {
        if (const auto* w = canvasVal->find("width"); w && w->isNumber()) {
            tl.canvas.width = static_cast<int32_t>(std::clamp<int64_t>(w->asInt64(1080), 1, 16384));
        }
        if (const auto* h = canvasVal->find("height"); h && h->isNumber()) {
            tl.canvas.height = static_cast<int32_t>(std::clamp<int64_t>(h->asInt64(1920), 1, 16384));
        }
        if (const auto* fps = canvasVal->find("fps"); fps && fps->isNumber()) {
            tl.canvas.fps = std::clamp(fps->asDouble(60.0), 1.0, 240.0);
        }
        if (const auto* cs = canvasVal->find("colorSpace"); cs && cs->isString()) {
            tl.canvas.colorSpace = cs->asString();
        }
        if (const auto* bg = canvasVal->find("background"); bg && bg->isObject()) {
            if (const auto* t = bg->find("type"); t && t->isString()) {
                tl.canvas.background.type = t->asString();
            }
            if (const auto* inten = bg->find("intensity"); inten && inten->isNumber()) {
                tl.canvas.background.intensity = std::clamp(inten->asDouble(0.0), 0.0, 1.0);
            }
            if (const auto* col = bg->find("color"); col && col->isString()) {
                tl.canvas.background.color = col->asString();
            }
        }
    }

    if (const auto* assetsVal = root.find("assets"); assetsVal && assetsVal->isObject()) {
        for (const auto& [assetId, assetObj] : assetsVal->asObject()) {
            if (!assetObj.isObject()) {
                outError = "Asset entry must be an object: " + assetId;
                return false;
            }
            core::Asset asset;
            asset.id = assetId;
            if (const auto* t = assetObj.find("type"); t && t->isString()) {
                if (!core::parseAssetType(t->asString(), asset.type)) {
                    outError = "Unknown asset type: " + t->asString();
                    return false;
                }
            }
            if (const auto* src = assetObj.find("sourceUri"); src && src->isString()) {
                asset.sourceUri = src->asString();
                if (strictBundleUris && !isSafeBundleUri(asset.sourceUri)) {
                    outError = "Unsafe asset sourceUri rejected: " + asset.sourceUri;
                    return false;
                }
            }
            if (const auto* proxy = assetObj.find("proxyUri"); proxy && proxy->isString()) {
                asset.proxyUri = proxy->asString();
                if (strictBundleUris && !asset.proxyUri.empty() && !isSafeBundleUri(asset.proxyUri)) {
                    outError = "Unsafe asset proxyUri rejected: " + asset.proxyUri;
                    return false;
                }
            }
            if (const auto* sha = assetObj.find("sha256"); sha && sha->isString()) {
                asset.sha256 = sha->asString();
            }
            if (const auto* dur = assetObj.find("durationUs"); dur && dur->isNumber()) {
                asset.durationUs = std::max<int64_t>(0, dur->asInt64(0));
            }
            if (const auto* w = assetObj.find("width"); w && w->isNumber()) {
                asset.width = static_cast<int32_t>(std::clamp<int64_t>(w->asInt64(0), 0, 16384));
            }
            if (const auto* h = assetObj.find("height"); h && h->isNumber()) {
                asset.height = static_cast<int32_t>(std::clamp<int64_t>(h->asInt64(0), 0, 16384));
            }
            if (const auto* rot = assetObj.find("rotationDeg"); rot && rot->isNumber()) {
                asset.rotationDeg = normalizeRotation(rot->asInt64(0));
            }
            if (const auto* vfr = assetObj.find("isVfr"); vfr && vfr->isBool()) {
                asset.isVfr = vfr->asBool(false);
            }
            if (const auto* ct = assetObj.find("colorTransfer"); ct && ct->isString()) {
                asset.colorTransfer = ct->asString();
            }
            if (const auto* cr = assetObj.find("colorRange"); cr && cr->isString()) {
                asset.colorRange = cr->asString();
            }
            if (const auto* cm = assetObj.find("colorMatrix"); cm && cm->isString()) {
                asset.colorMatrix = cm->asString();
            }
            if (const auto* alpha = assetObj.find("hasAlpha"); alpha && alpha->isBool()) {
                asset.hasAlpha = alpha->asBool(false);
            }
            tl.assets.emplace(assetId, std::move(asset));
        }
    }

    if (const auto* tracksVal = root.find("tracks"); tracksVal && tracksVal->isArray()) {
        for (const auto& trackObj : tracksVal->asArray()) {
            if (!trackObj.isObject()) {
                outError = "Track entry must be a JSON object";
                return false;
            }
            core::Track track;
            const auto* idVal = trackObj.find("id");
            if (!idVal || !idVal->isString() || idVal->asString().empty()) {
                outError = "Track missing valid 'id'";
                return false;
            }
            track.id = idVal->asString();
            if (const auto* kindVal = trackObj.find("kind"); kindVal && kindVal->isString()) {
                if (!core::parseTrackKind(kindVal->asString(), track.kind)) {
                    outError = "Unknown track kind: " + kindVal->asString();
                    return false;
                }
            }
            if (const auto* magVal = trackObj.find("isMagnetic"); magVal && magVal->isBool()) {
                track.isMagnetic = magVal->asBool(false);
            }
            if (const auto* clipsVal = trackObj.find("clips"); clipsVal && clipsVal->isArray()) {
                for (const auto& clipObj : clipsVal->asArray()) {
                    core::Clip clip;
                    if (!parseClip(clipObj, clip, outError)) return false;
                    track.clips.push_back(std::move(clip));
                }
            }
            if (const auto* trnVal = trackObj.find("transitions"); trnVal && trnVal->isArray()) {
                for (const auto& trnObj : trnVal->asArray()) {
                    core::Transition trn;
                    if (!parseTransition(trnObj, trn, outError)) return false;
                    track.transitions.push_back(std::move(trn));
                }
            }
            tl.tracks.push_back(std::move(track));
        }
    }

    if (const auto* rmVal = root.find("reviewMarkers"); rmVal && rmVal->isArray()) {
        for (const auto& rmObj : rmVal->asArray()) {
            if (!rmObj.isObject()) {
                outError = "ReviewMarker entry must be a JSON object";
                return false;
            }
            const auto* idVal = rmObj.find("id");
            const auto* commentVal = rmObj.find("comment");
            if (!idVal || !idVal->isString() || idVal->asString().empty() ||
                !commentVal || !commentVal->isString() || commentVal->asString().empty()) {
                outError = "ReviewMarker requires non-empty 'id' and 'comment'";
                return false;
            }
            core::ReviewMarker rm;
            rm.id = idVal->asString();
            rm.comment = commentVal->asString();
            if (const auto* tVal = rmObj.find("timeUs"); tVal && tVal->isNumber()) {
                rm.timeUs = std::max<int64_t>(0, tVal->asInt64(0));
            }
            if (const auto* aVal = rmObj.find("author"); aVal && aVal->isString()) {
                rm.author = aVal->asString();
            }
            if (const auto* rVal = rmObj.find("resolved"); rVal && rVal->isBool()) {
                rm.resolved = rVal->asBool(false);
            }
            if (const auto* cVal = rmObj.find("createdAt"); cVal && cVal->isString()) {
                rm.createdAt = cVal->asString();
            }
            tl.reviewMarkers.push_back(std::move(rm));
        }
    }

    tl.normalizeKeyframes();
    out = std::move(tl);
    return true;
}

std::string serializeTimelineJson(const core::Timeline& timeline, bool pretty) {
    JsonObject root;
    root["schemaVersion"] = JsonValue(timeline.schemaVersion);
    root["projectId"] = JsonValue(timeline.projectId);
    root["revision"] = JsonValue(timeline.revision);
    root["title"] = JsonValue(timeline.title);

    JsonObject bgObj;
    bgObj["type"] = JsonValue(timeline.canvas.background.type);
    bgObj["intensity"] = JsonValue(timeline.canvas.background.intensity);
    bgObj["color"] = JsonValue(timeline.canvas.background.color);

    JsonObject canvasObj;
    canvasObj["width"] = JsonValue(static_cast<int64_t>(timeline.canvas.width));
    canvasObj["height"] = JsonValue(static_cast<int64_t>(timeline.canvas.height));
    canvasObj["fps"] = JsonValue(timeline.canvas.fps);
    canvasObj["colorSpace"] = JsonValue(timeline.canvas.colorSpace);
    canvasObj["background"] = JsonValue(std::move(bgObj));
    root["canvas"] = JsonValue(std::move(canvasObj));

    JsonObject assetsObj;
    for (const auto& [id, a] : timeline.assets) {
        JsonObject aObj;
        aObj["type"] = JsonValue(core::toString(a.type));
        aObj["sourceUri"] = JsonValue(a.sourceUri);
        aObj["proxyUri"] = JsonValue(a.proxyUri);
        aObj["sha256"] = JsonValue(a.sha256);
        aObj["durationUs"] = JsonValue(a.durationUs);
        aObj["width"] = JsonValue(static_cast<int64_t>(a.width));
        aObj["height"] = JsonValue(static_cast<int64_t>(a.height));
        aObj["rotationDeg"] = JsonValue(static_cast<int64_t>(a.rotationDeg));
        aObj["isVfr"] = JsonValue(a.isVfr);
        aObj["colorTransfer"] = JsonValue(a.colorTransfer);
        aObj["colorRange"] = JsonValue(a.colorRange);
        aObj["colorMatrix"] = JsonValue(a.colorMatrix);
        aObj["hasAlpha"] = JsonValue(a.hasAlpha);
        assetsObj[id] = JsonValue(std::move(aObj));
    }
    root["assets"] = JsonValue(std::move(assetsObj));

    JsonArray tracksArr;
    for (const auto& track : timeline.tracks) {
        JsonObject tObj;
        tObj["id"] = JsonValue(track.id);
        tObj["kind"] = JsonValue(core::toString(track.kind));
        tObj["isMagnetic"] = JsonValue(track.isMagnetic);

        JsonArray clipsArr;
        for (const auto& clip : track.clips) {
            JsonObject cObj;
            cObj["id"] = JsonValue(clip.id);
            cObj["assetId"] = JsonValue(clip.assetId);
            cObj["startUs"] = JsonValue(clip.startUs);
            cObj["durationUs"] = JsonValue(clip.durationUs);
            cObj["sourceInUs"] = JsonValue(clip.sourceInUs);
            cObj["sourceOutUs"] = JsonValue(clip.sourceOutUs);
            cObj["speed"] = JsonValue(clip.speed);
            cObj["preservePitch"] = JsonValue(clip.preservePitch);
            cObj["reverse"] = JsonValue(clip.reverse);
            if (!clip.linkedClipId.empty()) {
                cObj["linkedClipId"] = JsonValue(clip.linkedClipId);
            }
            if (clip.colorGrade.hasCustomValues) {
                JsonObject cgObj;
                cgObj["exposure"] = JsonValue(clip.colorGrade.exposure);
                cgObj["contrast"] = JsonValue(clip.colorGrade.contrast);
                cgObj["temperature"] = JsonValue(clip.colorGrade.temperature);
                cgObj["saturation"] = JsonValue(clip.colorGrade.saturation);
                cgObj["vignette"] = JsonValue(clip.colorGrade.vignette);
                cObj["colorGrade"] = JsonValue(std::move(cgObj));
            }

            JsonArray fxArr;
            for (const auto& fx : clip.effects) {
                JsonObject fxObj;
                fxObj["type"] = JsonValue(fx.type);
                fxObj["id"] = JsonValue(fx.id);
                fxObj["intensity"] = JsonValue(fx.intensity);
                fxArr.push_back(JsonValue(std::move(fxObj)));
            }
            cObj["effects"] = JsonValue(std::move(fxArr));

            JsonObject kfObj;
            for (const auto& [prop, frames] : clip.keyframes) {
                JsonArray fArr;
                for (const auto& kf : frames) {
                    JsonObject kObj;
                    kObj["timeUs"] = JsonValue(kf.timeUs);
                    kObj["value"] = JsonValue(kf.value);

                    JsonObject eObj;
                    eObj["type"] = JsonValue(core::toString(kf.easing.type));
                    if (kf.easing.type == core::EasingType::CubicBezier) {
                        eObj["cp1"] = JsonValue(JsonArray{JsonValue(kf.easing.cp1x), JsonValue(kf.easing.cp1y)});
                        eObj["cp2"] = JsonValue(JsonArray{JsonValue(kf.easing.cp2x), JsonValue(kf.easing.cp2y)});
                    }
                    kObj["easing"] = JsonValue(std::move(eObj));
                    fArr.push_back(JsonValue(std::move(kObj)));
                }
                kfObj[core::toString(prop)] = JsonValue(std::move(fArr));
            }
            cObj["keyframes"] = JsonValue(std::move(kfObj));
            clipsArr.push_back(JsonValue(std::move(cObj)));
        }
        tObj["clips"] = JsonValue(std::move(clipsArr));

        JsonArray trnArr;
        for (const auto& trn : track.transitions) {
            JsonObject trObj;
            trObj["id"] = JsonValue(trn.id);
            trObj["betweenClipIds"] = JsonValue(JsonArray{JsonValue(trn.clipAId), JsonValue(trn.clipBId)});
            trObj["type"] = JsonValue(trn.type);
            trObj["durationUs"] = JsonValue(trn.durationUs);
            trnArr.push_back(JsonValue(std::move(trObj)));
        }
        tObj["transitions"] = JsonValue(std::move(trnArr));

        tracksArr.push_back(JsonValue(std::move(tObj)));
    }
    root["tracks"] = JsonValue(std::move(tracksArr));

    if (!timeline.reviewMarkers.empty()) {
        JsonArray rmArr;
        for (const auto& rm : timeline.reviewMarkers) {
            JsonObject rmObj;
            rmObj["id"] = JsonValue(rm.id);
            rmObj["timeUs"] = JsonValue(rm.timeUs);
            rmObj["author"] = JsonValue(rm.author);
            rmObj["comment"] = JsonValue(rm.comment);
            rmObj["resolved"] = JsonValue(rm.resolved);
            if (!rm.createdAt.empty()) {
                rmObj["createdAt"] = JsonValue(rm.createdAt);
            }
            rmArr.push_back(JsonValue(std::move(rmObj)));
        }
        root["reviewMarkers"] = JsonValue(std::move(rmArr));
    }

    return stringifyJson(JsonValue(std::move(root)), pretty);
}

}  // namespace editgo::serialization
