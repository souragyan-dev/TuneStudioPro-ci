#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "tune/core/Time.h"
#include "tune/core/Types.h"

namespace tune
{
/** The role of a track. */
enum class TrackKind { Audio, Midi, Instrument, Bus, Group, Vca };

const char* trackKindToString (TrackKind kind) noexcept;
std::optional<TrackKind> trackKindFromString (const std::string& text) noexcept;

/** A placed piece of audio on the timeline. Times are in ticks (960 per quarter note). */
struct Clip
{
    std::string id;
    std::string name;
    std::string source;      ///< key of the audio source (built-in, file or recording)
    Tick startTicks = 0;     ///< timeline position
    Tick lengthTicks = 0;    ///< audible length
    Tick offsetTicks = 0;    ///< read offset into the source
    double gain = 1.0;       ///< linear clip gain
    double pitchSemitones = 0.0;         ///< varispeed pitch shift
    Tick fadeInTicks = 0;
    Tick fadeOutTicks = 0;
    std::vector<std::pair<double, double>> envelope; ///< (0..1 along the clip, gain)
};

/** One MIDI note of an instrument track. */
struct Note
{
    int pitch = 60;
    double velocity = 0.8;
    Tick tick = 0;
    Tick lengthTicks = 240;
    double cents = 0.0; ///< per-note microtonal pitch bend (−100…+100)
};

/** Microtonal tuning of the project: per pitch-class cent offsets + reference pitch. */
struct Tuning
{
    std::string system = "12tet";
    std::string name = "12-TET (standard)";
    double referenceHz = 440.0;
    double bendRange = 2.0;
    double offsets[12] = { 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0 };
};

/** The built-in instrument of an instrument track. */
struct Instrument
{
    std::string type = "synth";   ///< "synth" or "sampler"
    std::string wave = "saw";     ///< saw | square | tri | sine
    std::string source;           ///< sampler source key
    double attack = 0.01;
    double sustain = 0.7;
    double release = 0.25;
    double detune = 0.005;
    double level = 0.22;
    int rootPitch = 60;
};

struct AutomationLane
{
    std::string mode = "off"; ///< off | read | touch | latch | write
    std::vector<std::pair<Tick, double>> points;
};

/** An insert effect on a track. */
struct PluginSlot
{
    std::string id;
    std::string name;
    std::string format;      ///< "CLAP", "VST3", "AU", "internal", "eq", "comp" ...
    std::string type;        ///< "eq" | "comp" | "plugin"
    bool bypassed = false;
    int latencySamples = 0;
    double param0 = 0.0, param1 = 0.0, param2 = 0.0, param3 = 0.0; ///< eq: low/mid/high dB · comp: threshold/ratio/makeup
    std::string sidechainId;      ///< sidechain source track id for this insert
    bool sidechainOverride = false; ///< true when the insert has its own sidechain (even empty = none)
    std::vector<std::pair<int, AutomationLane>> automation; ///< (param index 0..3, lane)
};

/** A track of the arrangement. */
struct Track
{
    std::string id;
    std::string name;
    std::string color;
    TrackKind kind = TrackKind::Audio;
    double volumeDb = 0.0;
    double pan = 0.0;        ///< -1 (left) .. +1 (right)
    double inputGainDb = 0.0;
    bool phaseInvert = false;
    double hpfHz = 0.0;      ///< 0 = high-pass off
    bool mute = false;
    bool solo = false;
    bool armed = false;
    std::vector<Clip> clips;
    std::vector<PluginSlot> inserts;
    Instrument instrument;
    std::vector<Note> notes;
    double reverbSend = 0.0;
    bool sendPreFader = false;
    std::string outputBus;   ///< bus/FX track id this track feeds ("" = master)
    std::string vcaId;       ///< VCA track controlling this track ("" = none)
    std::string sidechainId;
    double trackDelayMs = 0.0;
    AutomationLane volumeAutomation;
    AutomationLane panAutomation;
};

struct Master
{
    double volumeDb = 0.0;
    double reverbReturnDb = -8.0;
};

/**
    A project (one session).

    Stored as a project folder whose project.json is this object, with media kept
    beside it. schemaVersion guards the format: every structural change bumps it
    and projectFromJson migrates older versions.
*/
struct Project
{
    static constexpr int kCurrentSchemaVersion = 1;

    int schemaVersion = kCurrentSchemaVersion;
    std::string name = "Untitled";
    double sampleRate = kDefaultSampleRate;
    TempoMap tempo;
    Master master;
    Tuning tuning;
    std::vector<Track> tracks;

    /** Musical end of the project: the end of the last clip or note (0 for an empty project). */
    Tick endTicks() const noexcept;
};

/** Serialises to the project.json format. */
std::string projectToJson (const Project& project);

/** Parses project.json; std::nullopt on invalid or unsupported data. */
std::optional<Project> projectFromJson (const std::string& text);
} // namespace tune
