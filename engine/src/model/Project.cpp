#include "tune/model/Project.h"

#include <algorithm>

#include "tune/json/Json.h"

namespace tune
{
const char* trackKindToString (TrackKind kind) noexcept
{
    switch (kind)
    {
        case TrackKind::Audio:      return "audio";
        case TrackKind::Midi:       return "midi";
        case TrackKind::Instrument: return "instrument";
        case TrackKind::Bus:        return "bus";
        case TrackKind::Group:      return "group";
        case TrackKind::Vca:        return "vca";
    }
    return "audio";
}

std::optional<TrackKind> trackKindFromString (const std::string& text) noexcept
{
    if (text == "audio")      return TrackKind::Audio;
    if (text == "midi")       return TrackKind::Midi;
    if (text == "instrument") return TrackKind::Instrument;
    if (text == "bus")        return TrackKind::Bus;
    if (text == "group")      return TrackKind::Group;
    if (text == "vca")        return TrackKind::Vca;
    return std::nullopt;
}

Tick Project::endTicks() const noexcept
{
    Tick end = 0;
    for (const auto& track : tracks)
    {
        for (const auto& clip : track.clips)
            end = std::max (end, clip.startTicks + clip.lengthTicks);
        for (const auto& note : track.notes)
            end = std::max (end, note.tick + note.lengthTicks);
        for (const auto& point : track.volumeAutomation.points)
            end = std::max (end, point.first);
        for (const auto& point : track.panAutomation.points)
            end = std::max (end, point.first);
    }
    return end;
}

namespace
{
using json::Value;

double readDouble (const Value& parent, const char* key, double fallback)
{
    const auto* v = parent.find (key);
    return v != nullptr ? v->asNumber (fallback) : fallback;
}

bool readBool (const Value& parent, const char* key, bool fallback)
{
    const auto* v = parent.find (key);
    return v != nullptr ? v->asBool (fallback) : fallback;
}

std::string readString (const Value& parent, const char* key, const std::string& fallback = {})
{
    const auto* v = parent.find (key);
    return v != nullptr ? v->asString (fallback) : fallback;
}

Value clipToJson (const Clip& clip)
{
    auto envelope = Value::array();
    for (const auto& point : clip.envelope)
    {
        auto p = Value::object();
        p.set ("t", Value::number (point.first)).set ("gain", Value::number (point.second));
        envelope.append (std::move (p));
    }
    return Value::object()
        .set ("id", Value::string (clip.id))
        .set ("name", Value::string (clip.name))
        .set ("source", Value::string (clip.source))
        .set ("startTicks", Value::number (static_cast<double> (clip.startTicks)))
        .set ("lengthTicks", Value::number (static_cast<double> (clip.lengthTicks)))
        .set ("offsetTicks", Value::number (static_cast<double> (clip.offsetTicks)))
        .set ("gain", Value::number (clip.gain))
        .set ("pitchSemitones", Value::number (clip.pitchSemitones))
        .set ("fadeInTicks", Value::number (static_cast<double> (clip.fadeInTicks)))
        .set ("fadeOutTicks", Value::number (static_cast<double> (clip.fadeOutTicks)))
        .set ("envelope", std::move (envelope));
}

Clip clipFromJson (const Value& v)
{
    Clip clip;
    clip.id = readString (v, "id");
    clip.name = readString (v, "name");
    clip.source = readString (v, "source");
    clip.startTicks = static_cast<Tick> (readDouble (v, "startTicks", 0.0));
    clip.lengthTicks = static_cast<Tick> (readDouble (v, "lengthTicks", 0.0));
    clip.offsetTicks = static_cast<Tick> (readDouble (v, "offsetTicks", 0.0));
    clip.gain = readDouble (v, "gain", 1.0);
    clip.pitchSemitones = readDouble (v, "pitchSemitones", 0.0);
    clip.fadeInTicks = static_cast<Tick> (readDouble (v, "fadeInTicks", 0.0));
    clip.fadeOutTicks = static_cast<Tick> (readDouble (v, "fadeOutTicks", 0.0));
    if (const auto* env = v.find ("envelope"); env != nullptr && env->isArray())
    {
        for (const auto& e : env->items())
        {
            if (! e.isObject())
                continue;
            clip.envelope.emplace_back (readDouble (e, "t", 0.0), readDouble (e, "gain", 1.0));
        }
    }
    return clip;
}

Value laneToJson (const AutomationLane& lane);
AutomationLane laneFromJson (const Value& v);

/** Parameter names of the internal Tune plugins, in slot param order. */
const std::vector<std::string>* paramNamesFor (const std::string& type)
{
    static const std::vector<std::pair<std::string, std::vector<std::string>>> table = {
        { "eq", { "lowDb", "midDb", "highDb" } },
        { "comp", { "thresholdDb", "ratio", "makeupDb" } },
        { "gate", { "thresholdDb", "releaseMs" } },
        { "tilt", { "tiltDb" } },
        { "delay", { "timeMs", "feedback", "mix" } },
        { "chorus", { "rateHz", "depthMs", "mix" } },
        { "flanger", { "rateHz", "depthMs", "feedback" } },
        { "distortion", { "driveDb", "tone", "mix" } },
        { "bitcrusher", { "bits", "downsample", "mix" } },
        { "phaser", { "rateHz", "depth", "mix" } },
        { "deesser", { "freqHz", "thresholdDb", "rangeDb" } },
        { "transient", { "attackDb", "sustainDb" } },
        { "expander", { "thresholdDb", "ratio", "releaseMs" } },
        { "multiband", { "thresholdDb", "ratio", "makeupDb" } },
        { "stereodelay", { "timeLeftMs", "timeRightMs", "feedback", "mix" } },
        { "plate", { "size", "damp", "mix" } },
        { "pitchshifter", { "semitones", "mix" } },
        { "dyneq", { "freqHz", "thresholdDb", "rangeDb", "q" } },
        { "lineareq", { "lowDb", "midDb", "highDb" } },
        { "spring", { "decay", "tone", "mix" } },
    };
    for (const auto& entry : table)
        if (entry.first == type)
            return &entry.second;
    return nullptr;
}

int insertParamIndex (const std::string& type, const std::string& name)
{
    const auto* names = paramNamesFor (type);
    if (names == nullptr)
        return -1;
    for (size_t i = 0; i < names->size(); ++i)
        if ((*names)[i] == name)
            return static_cast<int> (i);
    return -1;
}

std::string insertParamName (const std::string& type, int index)
{
    const auto* names = paramNamesFor (type);
    if (names == nullptr || index < 0 || static_cast<size_t> (index) >= names->size())
        return {};
    return (*names)[static_cast<size_t> (index)];
}

Value slotToJson (const PluginSlot& slot)
{
    Value result = Value::object()
        .set ("id", Value::string (slot.id))
        .set ("name", Value::string (slot.name))
        .set ("format", Value::string (slot.format))
        .set ("type", Value::string (slot.type))
        .set ("bypassed", Value::boolean (slot.bypassed))
        .set ("latencySamples", Value::number (static_cast<double> (slot.latencySamples)))
        .set ("param0", Value::number (slot.param0))
        .set ("param1", Value::number (slot.param1))
        .set ("param2", Value::number (slot.param2))
        .set ("param3", Value::number (slot.param3));
    if (slot.sidechainOverride)
        result.set ("sidechainId", Value::string (slot.sidechainId))
              .set ("sidechainOverride", Value::boolean (true));
    if (! slot.automation.empty())
    {
        auto automation = Value::object();
        for (const auto& entry : slot.automation)
        {
            const std::string name = insertParamName (slot.type, entry.first);
            if (! name.empty())
                automation.set (name, laneToJson (entry.second));
        }
        result.set ("automation", std::move (automation));
    }
    return result;
}

PluginSlot slotFromJson (const Value& v)
{
    PluginSlot slot;
    slot.id = readString (v, "id");
    slot.name = readString (v, "name");
    slot.format = readString (v, "format");
    slot.type = readString (v, "type");
    slot.bypassed = readBool (v, "bypassed", false);
    slot.latencySamples = static_cast<int> (readDouble (v, "latencySamples", 0.0));
    slot.param0 = readDouble (v, "param0", 0.0);
    slot.param1 = readDouble (v, "param1", 0.0);
    slot.param2 = readDouble (v, "param2", 0.0);
    slot.param3 = readDouble (v, "param3", 0.0);
    slot.sidechainOverride = readBool (v, "sidechainOverride", false);
    slot.sidechainId = readString (v, "sidechainId");
    if (const auto* params = v.find ("params"); params != nullptr && params->isObject())
    {
        // The web UI stores named parameters; map them onto the three slot params.
        if (slot.type == "eq")
        {
            slot.param0 = readDouble (*params, "lowDb", slot.param0);
            slot.param1 = readDouble (*params, "midDb", slot.param1);
            slot.param2 = readDouble (*params, "highDb", slot.param2);
        }
        else if (slot.type == "comp")
        {
            slot.param0 = readDouble (*params, "thresholdDb", slot.param0);
            slot.param1 = readDouble (*params, "ratio", slot.param1);
            slot.param2 = readDouble (*params, "makeupDb", slot.param2);
            slot.param3 = readDouble (*params, "attackMs", slot.param3);
        }
        else if (slot.type == "gate")
        {
            slot.param0 = readDouble (*params, "thresholdDb", slot.param0);
            slot.param1 = readDouble (*params, "releaseMs", slot.param1);
            slot.param2 = readDouble (*params, "holdMs", slot.param2);
        }
        else if (slot.type == "tilt")
        {
            slot.param0 = readDouble (*params, "tiltDb", slot.param0);
        }
        else if (slot.type == "delay")
        {
            slot.param0 = readDouble (*params, "timeMs", slot.param0);
            slot.param1 = readDouble (*params, "feedback", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
            slot.param3 = readDouble (*params, "tone", slot.param3);
        }
        else if (slot.type == "chorus")
        {
            slot.param0 = readDouble (*params, "rateHz", slot.param0);
            slot.param1 = readDouble (*params, "depthMs", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
        }
        else if (slot.type == "flanger")
        {
            slot.param0 = readDouble (*params, "rateHz", slot.param0);
            slot.param1 = readDouble (*params, "depthMs", slot.param1);
            slot.param2 = readDouble (*params, "feedback", slot.param2);
        }
        else if (slot.type == "distortion")
        {
            slot.param0 = readDouble (*params, "driveDb", slot.param0);
            slot.param1 = readDouble (*params, "tone", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
        }
        else if (slot.type == "bitcrusher")
        {
            slot.param0 = readDouble (*params, "bits", slot.param0);
            slot.param1 = readDouble (*params, "downsample", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
        }
        else if (slot.type == "phaser")
        {
            slot.param0 = readDouble (*params, "rateHz", slot.param0);
            slot.param1 = readDouble (*params, "depth", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
        }
        else if (slot.type == "deesser")
        {
            slot.param0 = readDouble (*params, "freqHz", slot.param0);
            slot.param1 = readDouble (*params, "thresholdDb", slot.param1);
            slot.param2 = readDouble (*params, "rangeDb", slot.param2);
        }
        else if (slot.type == "transient")
        {
            slot.param0 = readDouble (*params, "attackDb", slot.param0);
            slot.param1 = readDouble (*params, "sustainDb", slot.param1);
        }
        else if (slot.type == "expander")
        {
            slot.param0 = readDouble (*params, "thresholdDb", slot.param0);
            slot.param1 = readDouble (*params, "ratio", slot.param1);
            slot.param2 = readDouble (*params, "releaseMs", slot.param2);
        }
        else if (slot.type == "multiband")
        {
            slot.param0 = readDouble (*params, "thresholdDb", slot.param0);
            slot.param1 = readDouble (*params, "ratio", slot.param1);
            slot.param2 = readDouble (*params, "makeupDb", slot.param2);
        }
        else if (slot.type == "stereodelay")
        {
            slot.param0 = readDouble (*params, "timeLeftMs", slot.param0);
            slot.param1 = readDouble (*params, "timeRightMs", slot.param1);
            slot.param2 = readDouble (*params, "feedback", slot.param2);
            slot.param3 = readDouble (*params, "mix", slot.param3);
        }
        else if (slot.type == "plate")
        {
            slot.param0 = readDouble (*params, "size", slot.param0);
            slot.param1 = readDouble (*params, "damp", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
        }
        else if (slot.type == "pitchshifter")
        {
            slot.param0 = readDouble (*params, "semitones", slot.param0);
            slot.param1 = readDouble (*params, "mix", slot.param1);
        }
        else if (slot.type == "dyneq")
        {
            slot.param0 = readDouble (*params, "freqHz", slot.param0);
            slot.param1 = readDouble (*params, "thresholdDb", slot.param1);
            slot.param2 = readDouble (*params, "rangeDb", slot.param2);
            slot.param3 = readDouble (*params, "q", slot.param3);
        }
        else if (slot.type == "lineareq")
        {
            slot.param0 = readDouble (*params, "lowDb", slot.param0);
            slot.param1 = readDouble (*params, "midDb", slot.param1);
            slot.param2 = readDouble (*params, "highDb", slot.param2);
        }
        else if (slot.type == "spring")
        {
            slot.param0 = readDouble (*params, "decay", slot.param0);
            slot.param1 = readDouble (*params, "tone", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
        }
        else if (slot.type == "compo" || slot.type == "compf")
        {
            slot.param0 = readDouble (*params, "thresholdDb", slot.param0);
            slot.param1 = readDouble (*params, "ratio", slot.param1);
            slot.param2 = readDouble (*params, "makeupDb", slot.param2);
            slot.param3 = readDouble (*params, "attackMs", slot.param3);
        }
        else if (slot.type == "eqa")
        {
            slot.param0 = readDouble (*params, "lowDb", slot.param0);
            slot.param1 = readDouble (*params, "midDb", slot.param1);
            slot.param2 = readDouble (*params, "highDb", slot.param2);
            slot.param3 = readDouble (*params, "drive", slot.param3);
        }
        else if (slot.type == "tapedelay")
        {
            slot.param0 = readDouble (*params, "timeMs", slot.param0);
            slot.param1 = readDouble (*params, "feedback", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
            slot.param3 = readDouble (*params, "wow", slot.param3);
        }
        else if (slot.type == "bbdchorus")
        {
            slot.param0 = readDouble (*params, "rateHz", slot.param0);
            slot.param1 = readDouble (*params, "depthMs", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
        }
        else if (slot.type == "overdrive")
        {
            slot.param0 = readDouble (*params, "driveDb", slot.param0);
            slot.param1 = readDouble (*params, "tone", slot.param1);
            slot.param2 = readDouble (*params, "level", slot.param2);
            slot.param3 = readDouble (*params, "mix", slot.param3);
        }
        else if (slot.type == "chroma")
        {
            slot.param0 = readDouble (*params, "size", slot.param0);
            slot.param1 = readDouble (*params, "damp", slot.param1);
            slot.param2 = readDouble (*params, "mix", slot.param2);
            slot.param3 = readDouble (*params, "predelayMs", slot.param3);
        }
    }
    if (const auto* automation = v.find ("automation"); automation != nullptr && automation->isObject())
    {
        for (const auto& member : automation->members())
        {
            const int index = insertParamIndex (slot.type, member.first);
            if (index < 0 || ! member.second.isObject())
                continue;
            slot.automation.emplace_back (index, laneFromJson (member.second));
        }
    }
    return slot;
}

Value noteToJson (const Note& note)
{
    return Value::object()
        .set ("pitch", Value::number (note.pitch))
        .set ("velocity", Value::number (note.velocity))
        .set ("tick", Value::number (static_cast<double> (note.tick)))
        .set ("lengthTicks", Value::number (static_cast<double> (note.lengthTicks)))
        .set ("cents", Value::number (note.cents));
}

Note noteFromJson (const Value& v)
{
    Note note;
    note.pitch = static_cast<int> (readDouble (v, "pitch", 60.0));
    note.velocity = readDouble (v, "velocity", 0.8);
    note.tick = static_cast<Tick> (readDouble (v, "tick", 0.0));
    note.lengthTicks = static_cast<Tick> (readDouble (v, "lengthTicks", 240.0));
    note.cents = std::max (-100.0, std::min (100.0, readDouble (v, "cents", 0.0)));
    return note;
}

Value laneToJson (const AutomationLane& lane)
{
    auto points = Value::array();
    for (const auto& point : lane.points)
    {
        auto p = Value::object();
        p.set ("tick", Value::number (static_cast<double> (point.first))).set ("value", Value::number (point.second));
        points.append (std::move (p));
    }
    return Value::object().set ("mode", Value::string (lane.mode)).set ("points", std::move (points));
}

AutomationLane laneFromJson (const Value& v)
{
    AutomationLane lane;
    lane.mode = readString (v, "mode", "off");
    if (const auto* points = v.find ("points"); points != nullptr && points->isArray())
    {
        for (const auto& p : points->items())
        {
            if (! p.isObject())
                continue;
            lane.points.emplace_back (static_cast<Tick> (readDouble (p, "tick", 0.0)), readDouble (p, "value", 0.0));
        }
    }
    return lane;
}
} // namespace

std::string projectToJson (const Project& project)
{
    auto root = Value::object();
    root.set ("schemaVersion", Value::number (project.schemaVersion))
        .set ("name", Value::string (project.name))
        .set ("sampleRate", Value::number (project.sampleRate));

    auto tempo = Value::object();
    tempo.set ("bpm", Value::number (project.tempo.bpm))
         .set ("timeNumerator", Value::number (project.tempo.signature.numerator))
         .set ("timeDenominator", Value::number (project.tempo.signature.denominator));
    root.set ("tempo", std::move (tempo));

    auto master = Value::object();
    master.set ("volumeDb", Value::number (project.master.volumeDb))
          .set ("reverbReturnDb", Value::number (project.master.reverbReturnDb));
    root.set ("master", std::move (master));

    auto tuning = Value::object();
    auto offsets = Value::array();
    for (int i = 0; i < 12; ++i)
        offsets.append (Value::number (project.tuning.offsets[i]));
    tuning.set ("system", Value::string (project.tuning.system))
          .set ("name", Value::string (project.tuning.name))
          .set ("referenceHz", Value::number (project.tuning.referenceHz))
          .set ("bendRange", Value::number (project.tuning.bendRange))
          .set ("offsets", std::move (offsets));
    root.set ("tuning", std::move (tuning));

    auto tracks = Value::array();
    for (const auto& track : project.tracks)
    {
        auto t = Value::object();
        t.set ("id", Value::string (track.id))
         .set ("name", Value::string (track.name))
         .set ("color", Value::string (track.color))
         .set ("kind", Value::string (trackKindToString (track.kind)))
         .set ("volumeDb", Value::number (track.volumeDb))
         .set ("pan", Value::number (track.pan))
         .set ("inputGainDb", Value::number (track.inputGainDb))
         .set ("phaseInvert", Value::boolean (track.phaseInvert))
         .set ("hpfHz", Value::number (track.hpfHz))
         .set ("mute", Value::boolean (track.mute))
         .set ("solo", Value::boolean (track.solo))
         .set ("armed", Value::boolean (track.armed))
         .set ("outputBus", Value::string (track.outputBus))
         .set ("vcaId", Value::string (track.vcaId))
         .set ("sidechainId", Value::string (track.sidechainId))
         .set ("delayMs", Value::number (track.trackDelayMs));

        auto clips = Value::array();
        for (const auto& clip : track.clips)
            clips.append (clipToJson (clip));
        t.set ("clips", std::move (clips));

        auto slots = Value::array();
        for (const auto& slot : track.inserts)
            slots.append (slotToJson (slot));
        t.set ("inserts", std::move (slots));

        auto sends = Value::object();
        sends.set ("reverb", Value::number (track.reverbSend))
             .set ("preFader", Value::boolean (track.sendPreFader));
        t.set ("sends", std::move (sends));

        auto notes = Value::array();
        for (const auto& note : track.notes)
            notes.append (noteToJson (note));
        t.set ("notes", std::move (notes));

        auto instrument = Value::object();
        instrument.set ("type", Value::string (track.instrument.type))
                  .set ("wave", Value::string (track.instrument.wave))
                  .set ("source", Value::string (track.instrument.source))
                  .set ("attack", Value::number (track.instrument.attack))
                  .set ("sustain", Value::number (track.instrument.sustain))
                  .set ("release", Value::number (track.instrument.release))
                  .set ("detune", Value::number (track.instrument.detune))
                  .set ("level", Value::number (track.instrument.level))
                  .set ("rootPitch", Value::number (track.instrument.rootPitch));
        t.set ("instrument", std::move (instrument));

        auto automation = Value::object();
        automation.set ("volume", laneToJson (track.volumeAutomation))
                  .set ("pan", laneToJson (track.panAutomation));
        t.set ("automation", std::move (automation));

        tracks.append (std::move (t));
    }
    root.set ("tracks", std::move (tracks));

    return root.dump (2) + "\n";
}

std::optional<Project> projectFromJson (const std::string& text)
{
    const auto parsed = json::parse (text);
    if (! parsed.has_value() || ! parsed->isObject())
        return std::nullopt;

    const Value& root = *parsed;
    const int version = static_cast<int> (readDouble (root, "schemaVersion", 0.0));
    if (version <= 0 || version > Project::kCurrentSchemaVersion)
        return std::nullopt;

    Project project;
    project.schemaVersion = Project::kCurrentSchemaVersion;
    project.name = readString (root, "name", "Untitled");
    project.sampleRate = readDouble (root, "sampleRate", kDefaultSampleRate);

    if (const auto* tempo = root.find ("tempo"); tempo != nullptr && tempo->isObject())
    {
        project.tempo.bpm = readDouble (*tempo, "bpm", kDefaultTempo);
        project.tempo.signature.numerator = static_cast<int> (readDouble (*tempo, "timeNumerator", 4.0));
        project.tempo.signature.denominator = static_cast<int> (readDouble (*tempo, "timeDenominator", 4.0));
    }

    if (const auto* master = root.find ("master"); master != nullptr && master->isObject())
    {
        project.master.volumeDb = readDouble (*master, "volumeDb", 0.0);
        project.master.reverbReturnDb = readDouble (*master, "reverbReturnDb", -8.0);
    }

    if (const auto* tuning = root.find ("tuning"); tuning != nullptr && tuning->isObject())
    {
        project.tuning.system = readString (*tuning, "system", "12tet");
        project.tuning.name = readString (*tuning, "name", "12-TET (standard)");
        project.tuning.referenceHz = std::max (400.0, std::min (480.0, readDouble (*tuning, "referenceHz", 440.0)));
        project.tuning.bendRange = std::max (0.5, std::min (24.0, readDouble (*tuning, "bendRange", 2.0)));
        if (const auto* offsets = tuning->find ("offsets"); offsets != nullptr && offsets->isArray())
        {
            const auto& items = offsets->items();
            for (size_t i = 0; i < 12 && i < items.size(); ++i)
                project.tuning.offsets[i] = std::max (-100.0, std::min (100.0, items[i].asNumber (0.0)));
        }
    }

    if (const auto* tracks = root.find ("tracks"); tracks != nullptr && tracks->isArray())
    {
        for (const auto& t : tracks->items())
        {
            if (! t.isObject())
                continue;

            Track track;
            track.id = readString (t, "id");
            track.name = readString (t, "name");
            track.color = readString (t, "color");
            track.kind = trackKindFromString (readString (t, "kind", "audio")).value_or (TrackKind::Audio);
            track.volumeDb = readDouble (t, "volumeDb", 0.0);
            track.pan = readDouble (t, "pan", 0.0);
            track.inputGainDb = readDouble (t, "inputGainDb", 0.0);
            track.phaseInvert = readBool (t, "phaseInvert", false);
            track.hpfHz = readDouble (t, "hpfHz", 0.0);
            track.mute = readBool (t, "mute", false);
            track.solo = readBool (t, "solo", false);
            track.armed = readBool (t, "armed", false);
            track.outputBus = readString (t, "outputBus");
            track.vcaId = readString (t, "vcaId");
            track.sidechainId = readString (t, "sidechainId");
            track.trackDelayMs = std::max (0.0, std::min (500.0, readDouble (t, "delayMs", 0.0)));

            if (const auto* clips = t.find ("clips"); clips != nullptr && clips->isArray())
                for (const auto& c : clips->items())
                    if (c.isObject())
                        track.clips.push_back (clipFromJson (c));

            if (const auto* slots = t.find ("inserts"); slots != nullptr && slots->isArray())
                for (const auto& s : slots->items())
                    if (s.isObject())
                        track.inserts.push_back (slotFromJson (s));

            if (const auto* sends = t.find ("sends"); sends != nullptr && sends->isObject())
            {
                track.reverbSend = readDouble (*sends, "reverb", 0.0);
                track.sendPreFader = readBool (*sends, "preFader", false);
            }

            if (const auto* notes = t.find ("notes"); notes != nullptr && notes->isArray())
                for (const auto& n : notes->items())
                    if (n.isObject())
                        track.notes.push_back (noteFromJson (n));

            if (const auto* instrument = t.find ("instrument"); instrument != nullptr && instrument->isObject())
            {
                track.instrument.type = readString (*instrument, "type", "synth");
                track.instrument.wave = readString (*instrument, "wave", "saw");
                track.instrument.source = readString (*instrument, "source");
                track.instrument.attack = readDouble (*instrument, "attack", 0.01);
                track.instrument.sustain = readDouble (*instrument, "sustain", 0.7);
                track.instrument.release = readDouble (*instrument, "release", 0.25);
                track.instrument.detune = readDouble (*instrument, "detune", 0.005);
                track.instrument.level = readDouble (*instrument, "level", 0.22);
                track.instrument.rootPitch = static_cast<int> (readDouble (*instrument, "rootPitch", 60.0));
            }

            if (const auto* automation = t.find ("automation"); automation != nullptr && automation->isObject())
            {
                if (const auto* vol = automation->find ("volume"); vol != nullptr && vol->isObject())
                    track.volumeAutomation = laneFromJson (*vol);
                if (const auto* pan = automation->find ("pan"); pan != nullptr && pan->isObject())
                    track.panAutomation = laneFromJson (*pan);
            }

            project.tracks.push_back (std::move (track));
        }
    }

    return project;
}
} // namespace tune
