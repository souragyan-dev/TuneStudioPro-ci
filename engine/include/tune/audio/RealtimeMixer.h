#pragma once

#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <string>
#include <vector>

#include "tune/audio/Buffer.h"
#include "tune/core/Time.h"
#include "tune/model/Project.h"

namespace tune
{
struct LivePatch
{
    bool hasVolume = false;   double volumeDb = 0.0;
    bool hasPan = false;      double pan = 0.0;
    bool hasMute = false;     bool mute = false;
    bool hasSolo = false;     bool solo = false;
    bool hasInputGain = false; double inputGainDb = 0.0;
    bool hasPhase = false;    bool phaseInvert = false;
    bool hasHpf = false;      double hpfHz = 0.0;
};

/** ITU-R BS.1770 loudness meter (K-weighting, 100 ms bins, gated integrated value). */
class LoudnessMeter
{
public:
    void prepare (double sampleRate);
    void reset();
    void process (const float* left, const float* right, int numFrames);
    double momentary() const;
    double shortTerm() const;
    double integrated() const;

private:
    struct Biquad
    {
        double b0 = 1.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0, z1 = 0.0, z2 = 0.0;
        double process (double x) noexcept
        {
            const double y = b0 * x + z1;
            z1 = b1 * x - a1 * y + z2;
            z2 = b2 * x - a2 * y;
            return y;
        }
        void clear() noexcept { z1 = z2 = 0.0; }
    };

    void pushBin (double energy);
    double energyFor (int binCount) const;

    double sampleRate = 48000.0;
    int binSamples = 4800;
    int binFill = 0;
    double binEnergy = 0.0;
    Biquad shelfL, shelfR, hpL, hpR;
    std::vector<double> bins;
    std::vector<double> blocks;
};

/**
    Realtime block mixer — the C++ side of ui/js/audio/mixer.js.

    Everything is rendered inside the audio device callback: audio clips with
    sample-accurate starts, gain, fades, envelopes and pitch, instrument notes
    (synth or sampler), internal inserts (EQ / compressor), volume, equal-power
    pan, mute / solo, volume and pan automation, plugin delay compensation,
    plugin chains (through trackProcessor) and metering.
*/
class RealtimeMixer
{
public:
    RealtimeMixer();

    void prepare (double sampleRate);
    void setSource (const std::string& id, std::shared_ptr<const AudioBuffer> buffer);
    void setProject (const Project& project);
    void setLiveParameters (double masterDb, double reverbDbUnused);

    void processBlock (std::int64_t startSample, int numFrames, float* outLeft, float* outRight);

    void noteOn (const std::string& trackId, int pitch, double velocity, std::int64_t position);
    void noteOff (const std::string& trackId, int pitch, std::int64_t position);
    void clearLiveNotes();
    void applyLive (const std::string& trackId, const LivePatch& patch);

    std::vector<float> takeTrackPeaks();
    float takeMasterPeakL();
    float takeMasterPeakR();
    LoudnessMeter& loudness() noexcept { return meter; }
    int trackCount() const noexcept { return static_cast<int> (tracks.size()); }

    /** Plugin chains: called for each audible track between its sources and its fader. */
    std::function<void (int trackIndex, float* left, float* right, int numFrames)> trackProcessor;

private:
    struct Clip
    {
        std::string source;
        double gain = 1.0;
        std::int64_t startSample = 0, lengthSamples = 0, offsetSamples = 0;
        std::int64_t fadeInSamples = 0, fadeOutSamples = 0;
        double rate = 1.0;
        std::vector<std::pair<double, double>> envelope; // (0..1 along the clip, gain)
    };

    struct Note
    {
        int pitch = 60;
        double velocity = 0.8;
        std::int64_t startSample = 0, endSample = 0;
        double cents = 0.0; ///< per-note microtonal pitch bend
    };

    struct Insert
    {
        int type = 0;          // 0 = EQ, 1 = comp, 2 = tilt, 3 = gate, 4 = delay, 5 = chorus, 6 = flanger, 7 = distortion, 8 = bit crusher, 9 = phaser, 10 = de-esser, 11 = transient, 12 = expander, 13 = multiband, 14 = stereo delay, 15 = plate, 16 = pitch shifter, 17 = dynamic EQ, 18 = linear-phase EQ, 19 = spring reverb
        bool bypassed = false;
        double p0 = 0.0, p1 = 0.0, p2 = 0.0, p3 = 0.0; // EQ: low/mid/high dB · Comp: threshold/ratio/makeup
        std::string sidechainId;
        bool sidechainOverride = false;
        int sidechainTrack = -1;
        double scEnv = 1.0;
        double z1[3][2], z2[3][2];             // three biquad stages, two channels
        double env = 0.0;
        double gateGain = 1.0;
        int gateHoldLeft = 0;
        double tiltDb = 1e9;
        double tiltB0[2] = { 1.0, 1.0 }, tiltB1[2] = { 0.0, 0.0 }, tiltB2[2] = { 0.0, 0.0 };
        double tiltA1[2] = { 0.0, 0.0 }, tiltA2[2] = { 0.0, 0.0 };
        std::vector<double> delayInL, delayInR;
        int delayInPos = 0;
        double delayLpL = 0.0, delayLpR = 0.0;
        std::vector<double> modBufL, modBufR;
        int modPos = 0;
        double lfoPhase = 0.0;
        double toneLpL = 0.0, toneLpR = 0.0;
        double crushHoldL = 0.0, crushHoldR = 0.0;
        int crushCount = 0;
        double phX1[8], phY1[8];
        double phFbL = 0.0, phFbR = 0.0;
        double fastEnv = 0.0, slowEnv = 0.0;
        double mbEnv[3];
        int plateSize = -1;
        int plateLenL[4] = { 0, 0, 0, 0 }, plateLenR[4] = { 0, 0, 0, 0 };
        int platePosL[4] = { 0, 0, 0, 0 }, platePosR[4] = { 0, 0, 0, 0 };
        std::vector<double> plateL[4], plateR[4];
        double plateLpL[4] = { 0, 0, 0, 0 }, plateLpR[4] = { 0, 0, 0, 0 };
        std::vector<double> shiftBufL, shiftBufR;
        int shiftPos = 0, shiftSize = 0;
        double shiftPhase = 0.0;
        struct ParamLane
        {
            int index = 0;
            std::vector<std::pair<Tick, double>> points;
        };
        std::vector<ParamLane> automation;
        std::vector<double> firKernel;
        std::vector<double> firHistL, firHistR;
        int firPos = 0;
        double firLow = 1e9, firMid = 0.0, firHigh = 0.0;
        std::vector<double> springL, springR;
        int springSize = 0, springPos = 0;
        std::vector<double> springApL[4], springApR[4];
        int springApLen[4] = { 0, 0, 0, 0 };
        int springApPosL[4] = { 0, 0, 0, 0 }, springApPosR[4] = { 0, 0, 0, 0 };
        double springLpL = 0.0, springLpR = 0.0;
        std::vector<double> preDelayL, preDelayR;
        int preDelayPos = 0;
        double flutterPhase = 0.0;
        Insert()
        {
            for (int stage = 0; stage < 3; ++stage)
                for (int c = 0; c < 2; ++c)
                    z1[stage][c] = z2[stage][c] = 0.0;
            for (int i = 0; i < 8; ++i)
                phX1[i] = phY1[i] = 0.0;
            for (int b = 0; b < 3; ++b)
                mbEnv[b] = 0.0;
        }
    };

    struct Track
    {
        std::string id;
        bool isInstrument = false;
        bool mute = false, solo = false;
        double volumeDb = 0.0, pan = 0.0, send = 0.0;
        std::vector<Clip> clips;
        std::vector<Note> notes;
        double attack = 0.01, sustain = 0.7, release = 0.25, detune = 0.005, level = 0.22;
        int wave = 0;
        int samplerRootPitch = 60;
        std::string samplerSource;
        std::shared_ptr<const AudioBuffer> sampler;
        std::vector<Insert> inserts;
        std::vector<std::pair<Tick, double>> volPoints; // (tick, value)
        std::vector<std::pair<Tick, double>> panPoints;
        bool volAuto = false, panAuto = false;
        int latency = 0;
        std::vector<double> delayL, delayR;
        int delayPosL = 0, delayPosR = 0;
        // de-zipper: gain / pan glide toward their targets (~5 ms)
        double smoothGain = -1.0, smoothPanL = 0.0, smoothPanR = 0.0;
        // channel input stage
        double inputGain = 1.0;
        bool phaseInvert = false;
        double hpfHz = 0.0, hpfApplied = -1.0;
        double hpB0 = 1.0, hpB1 = 0.0, hpB2 = 0.0, hpA1 = 0.0, hpA2 = 0.0;
        double hpZ1L = 0.0, hpZ2L = 0.0, hpZ1R = 0.0, hpZ2R = 0.0;
        double smoothInGain = -1.0;
        // routing: bus/FX tracks, VCA control, sidechain key, track delay
        bool isBusLike = false, isVca = false;
        std::string busId;
        std::string outputBus;
        std::string vcaId;
        std::string sidechainId;
        std::vector<double> busL, busR;
        double vcaGain = 1.0;
        bool sendPreFader = false;
        double trackDelayMs = 0.0;
        std::vector<double> trackDelayL, trackDelayR;
        int trackDelayPos = 0;
        int sidechainIndex = -1;
        double sidechainKey = -1.0;
        double lastPeak = 0.0;
    };

    struct LiveNote
    {
        int pitch = 60;
        double velocity = 0.8;
        std::int64_t startSample = 0;
        std::int64_t endSample = -1; // -1 while held
    };

    void renderClip (const Track& track, const Clip& clip, std::int64_t from, std::int64_t to,
                     std::int64_t startSample, double* left, double* right) const;
    void renderNote (const Track& track, const Note& note, std::int64_t from, std::int64_t to,
                     std::int64_t startSample, double* left, double* right) const;
    void processInserts (Track& track, double* left, double* right, int numFrames, double tickStart);
    void applyDelay (Track& track, double* data, int numFrames, bool rightChannel);

    double sampleRate = 48000.0;
    double ticksPerSample = 960.0 / (48000.0 * 0.5);
    double referenceHz = 440.0;
    double tuningOffsets[12] = { 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0 };
    std::map<std::string, std::shared_ptr<const AudioBuffer>> sources;
    std::vector<Track> tracks;
    bool anySolo = false;
    double masterVolume = 1.0;
    double smoothMaster = -1.0;
    std::vector<float> trackPeaks;
    float masterPeakL = 0.0f, masterPeakR = 0.0f;
    std::vector<double> trackLeft, trackRight;
    std::vector<float> plugLeft, plugRight;
    std::map<std::string, std::vector<LiveNote>> liveNotes;
    LoudnessMeter meter;
};
} // namespace tune
