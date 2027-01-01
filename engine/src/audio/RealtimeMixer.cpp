#include "tune/audio/RealtimeMixer.h"

#include <algorithm>
#include <cmath>

namespace tune
{
namespace
{
constexpr double kPiMixer = 3.14159265358979323846;

inline double gainFromDb (double db) noexcept
{
    return db <= -119.0 ? 0.0 : std::pow (10.0, db / 20.0);
}

inline double panSide (double pan, bool rightSide) noexcept
{
    const double p = std::max (-1.0, std::min (1.0, pan));
    const double angle = (p + 1.0) * 0.25 * kPiMixer;
    return rightSide ? std::sin (angle) : std::cos (angle);
}

std::int64_t ticksToSampleCount (Tick ticks, double bpm, double sampleRate) noexcept
{
    const double tempo = bpm > 0.0 ? bpm : 120.0;
    return static_cast<std::int64_t> (std::llround (static_cast<double> (ticks) * sampleRate * 60.0 / (tempo * kTicksPerQuarter)));
}

double automationAt (const std::vector<std::pair<Tick, double>>& points, double tick) noexcept
{
    if (points.empty())
        return 0.0;
    if (tick <= static_cast<double> (points.front().first))
        return points.front().second;
    if (tick >= static_cast<double> (points.back().first))
        return points.back().second;

    for (size_t i = 1; i < points.size(); ++i)
    {
        if (tick <= static_cast<double> (points[i].first))
        {
            const double span = static_cast<double> (points[i].first - points[i - 1].first);
            if (span <= 0.0)
                return points[i].second;
            const double t = (tick - static_cast<double> (points[i - 1].first)) / span;
            return points[i - 1].second + (points[i].second - points[i - 1].second) * t;
        }
    }
    return points.back().second;
}

double envelopeAt (const std::vector<std::pair<double, double>>& points, double u) noexcept
{
    if (points.empty())
        return 1.0;
    if (u <= points.front().first)
        return points.front().second;
    if (u >= points.back().first)
        return points.back().second;

    for (size_t i = 1; i < points.size(); ++i)
    {
        if (u <= points[i].first)
        {
            const double span = points[i].first - points[i - 1].first;
            if (span <= 0.0)
                return points[i].second;
            const double t = (u - points[i - 1].first) / span;
            return points[i - 1].second + (points[i].second - points[i - 1].second) * t;
        }
    }
    return points.back().second;
}

double waveValue (int wave, double phase) noexcept
{
    switch (wave)
    {
        case 1: return std::tanh (std::sin (phase) * 4.0) * 0.72;   // square
        case 2: { const double t = std::fmod (phase / (2.0 * kPiMixer), 1.0); return 1.0 - 4.0 * std::fabs (t - 0.5); } // triangle
        case 3: return std::sin (phase);                            // sine
        default: { const double t = std::fmod (phase / (2.0 * kPiMixer), 1.0); return 2.0 * t - 1.0; } // saw
    }
}

// RBJ biquad coefficients
struct BiquadCoeffs { double b0 = 1.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0; };

BiquadCoeffs lowShelf (double freq, double gainDb, double sampleRate) noexcept
{
    const double A = std::pow (10.0, gainDb / 40.0);
    const double w0 = 2.0 * kPiMixer * freq / sampleRate;
    const double cw = std::cos (w0), sw = std::sin (w0);
    const double alpha = (sw / 2.0) * std::sqrt ((A + 1.0 / A) * (1.0 / 0.9 - 1.0) + 2.0);
    const double two = 2.0 * std::sqrt (A) * alpha;
    const double a0 = (A + 1.0) + (A - 1.0) * cw + two;
    BiquadCoeffs c;
    c.b0 = (A * ((A + 1.0) - (A - 1.0) * cw + two)) / a0;
    c.b1 = (2.0 * A * ((A - 1.0) - (A + 1.0) * cw)) / a0;
    c.b2 = (A * ((A + 1.0) - (A - 1.0) * cw - two)) / a0;
    c.a1 = (-2.0 * ((A - 1.0) + (A + 1.0) * cw)) / a0;
    c.a2 = ((A + 1.0) + (A - 1.0) * cw - two) / a0;
    return c;
}

BiquadCoeffs peaking (double freq, double gainDb, double q, double sampleRate) noexcept
{
    const double A = std::pow (10.0, gainDb / 40.0);
    const double w0 = 2.0 * kPiMixer * freq / sampleRate;
    const double cw = std::cos (w0), sw = std::sin (w0);
    const double alpha = sw / (2.0 * q);
    const double a0 = 1.0 + alpha / A;
    BiquadCoeffs c;
    c.b0 = (1.0 + alpha * A) / a0;
    c.b1 = (-2.0 * cw) / a0;
    c.b2 = (1.0 - alpha * A) / a0;
    c.a1 = (-2.0 * cw) / a0;
    c.a2 = (1.0 - alpha / A) / a0;
    return c;
}

BiquadCoeffs highShelf (double freq, double gainDb, double sampleRate) noexcept
{
    const double A = std::pow (10.0, gainDb / 40.0);
    const double w0 = 2.0 * kPiMixer * freq / sampleRate;
    const double cw = std::cos (w0), sw = std::sin (w0);
    const double alpha = (sw / 2.0) * std::sqrt ((A + 1.0 / A) * (1.0 / 0.9 - 1.0) + 2.0);
    const double two = 2.0 * std::sqrt (A) * alpha;
    const double a0 = (A + 1.0) - (A - 1.0) * cw + two;
    BiquadCoeffs c;
    c.b0 = (A * ((A + 1.0) + (A - 1.0) * cw + two)) / a0;
    c.b1 = (-2.0 * A * ((A - 1.0) + (A + 1.0) * cw)) / a0;
    c.b2 = (A * ((A + 1.0) + (A - 1.0) * cw - two)) / a0;
    c.a1 = (2.0 * ((A - 1.0) - (A + 1.0) * cw)) / a0;
    c.a2 = ((A + 1.0) - (A - 1.0) * cw - two) / a0;
    return c;
}

BiquadCoeffs highpass (double freq, double q, double sampleRate) noexcept
{
    const double w0 = 2.0 * kPiMixer * freq / sampleRate;
    const double cw = std::cos (w0);
    const double sw = std::sin (w0);
    const double alpha = sw / (2.0 * q);
    const double a0 = 1.0 + alpha;
    BiquadCoeffs c;
    c.b0 = ((1.0 + cw) * 0.5) / a0;
    c.b1 = -(1.0 + cw) / a0;
    c.b2 = ((1.0 + cw) * 0.5) / a0;
    c.a1 = (-2.0 * cw) / a0;
    c.a2 = (1.0 - alpha) / a0;
    return c;
}

BiquadCoeffs lowpass (double freq, double q, double sampleRate) noexcept
{
    const double w0 = 2.0 * kPiMixer * freq / sampleRate;
    const double cw = std::cos (w0);
    const double sw = std::sin (w0);
    const double alpha = sw / (2.0 * q);
    const double a0 = 1.0 + alpha;
    BiquadCoeffs c;
    c.b0 = ((1.0 - cw) * 0.5) / a0;
    c.b1 = (1.0 - cw) / a0;
    c.b2 = ((1.0 - cw) * 0.5) / a0;
    c.a1 = (-2.0 * cw) / a0;
    c.a2 = (1.0 - alpha) / a0;
    return c;
}

BiquadCoeffs bandpass (double freq, double q, double sampleRate) noexcept
{
    const double w0 = 2.0 * kPiMixer * freq / sampleRate;
    const double cw = std::cos (w0);
    const double sw = std::sin (w0);
    const double alpha = sw / (2.0 * q);
    const double a0 = 1.0 + alpha;
    BiquadCoeffs c;
    c.b0 = alpha / a0;
    c.b1 = 0.0;
    c.b2 = -alpha / a0;
    c.a1 = (-2.0 * cw) / a0;
    c.a2 = (1.0 - alpha) / a0;
    return c;
}

/** Linear-phase EQ kernel: frequency-sampled RBJ magnitude response, Hann-windowed. */
std::vector<double> designLinearPhaseKernel (double lowDb, double midDb, double highDb, double sampleRate, int taps)
{
    const int half = (taps - 1) / 2;
    const BiquadCoeffs ls = lowShelf (180.0, lowDb, sampleRate);
    const BiquadCoeffs pk = peaking (1000.0, midDb, 0.9, sampleRate);
    const BiquadCoeffs hs = highShelf (6500.0, highDb, sampleRate);
    auto mag = [] (const BiquadCoeffs& bq, double z1r, double z1i, double z2r, double z2i)
    {
        const double nr = bq.b0 + bq.b1 * z1r + bq.b2 * z2r;
        const double ni = bq.b1 * z1i + bq.b2 * z2i;
        const double dr = 1.0 + bq.a1 * z1r + bq.a2 * z2r;
        const double di = bq.a1 * z1i + bq.a2 * z2i;
        return std::sqrt ((nr * nr + ni * ni) / (dr * dr + di * di));
    };
    std::vector<double> h (static_cast<size_t> (taps), 0.0);
    double dc = 1.0;
    for (int n = 0; n < taps; ++n)
    {
        double sum = 0.0;
        for (int k = 0; k <= half; ++k)
        {
            const double w = 2.0 * kPiMixer * k / static_cast<double> (taps);
            const double z1r = std::cos (-w), z1i = std::sin (-w);
            const double z2r = std::cos (-2.0 * w), z2i = std::sin (-2.0 * w);
            const double m = mag (ls, z1r, z1i, z2r, z2i) * mag (pk, z1r, z1i, z2r, z2i) * mag (hs, z1r, z1i, z2r, z2i);
            const double angle = 2.0 * kPiMixer * k * (n - half) / static_cast<double> (taps);
            if (k == 0)
            {
                dc = m;
                sum += m;
            }
            else if (k == half)
            {
                sum += m * std::cos (angle);
            }
            else
            {
                sum += 2.0 * m * std::cos (angle);
            }
        }
        const double win = 0.5 - 0.5 * std::cos (2.0 * kPiMixer * n / static_cast<double> (taps - 1));
        h[static_cast<size_t> (n)] = (sum / static_cast<double> (taps)) * win;
    }
    double sumH = 0.0;
    for (double v : h)
        sumH += v;
    if (std::fabs (sumH) > 1e-9)
    {
        const double scale = dc / sumH;
        for (double& v : h)
            v *= scale;
    }
    return h;
}

inline double biquadProcess (double& z1, double& z2, const double* b, const double* a, double x) noexcept
{
    const double y = b[0] * x + z1;
    z1 = b[1] * x - a[0] * y + z2;
    z2 = b[2] * x - a[1] * y;
    if (std::fabs (z1) < 1e-20 && std::fabs (z2) < 1e-20)
    {
        z1 = 0.0;
        z2 = 0.0;
    }
    return std::fabs (y) < 1e-18 ? 0.0 : y;
}
} // namespace

//==============================================================================
void LoudnessMeter::prepare (double newSampleRate)
{
    sampleRate = newSampleRate > 0.0 ? newSampleRate : 48000.0;
    binSamples = std::max (1, static_cast<int> (std::lround (sampleRate * 0.1)));

    {
        const double f0 = 1681.974450955533;
        const double G = 3.999843853973347;
        const double Q = 0.7071752369554196;
        const double K = std::tan (kPiMixer * f0 / sampleRate);
        const double Vh = std::pow (10.0, G / 20.0);
        const double Vb = std::pow (Vh, 0.4996667741545416);
        const double a0 = 1.0 + K / Q + K * K;
        const double b0 = (Vh + Vb * K / Q + K * K) / a0;
        const double b1 = 2.0 * (K * K - Vh) / a0;
        const double b2 = (Vh - Vb * K / Q + K * K) / a0;
        const double a1 = 2.0 * (K * K - 1.0) / a0;
        const double a2 = (1.0 - K / Q + K * K) / a0;
        Biquad* filters[] = { &shelfL, &shelfR };
        for (auto* f : filters)
        {
            f->b0 = b0; f->b1 = b1; f->b2 = b2; f->a1 = a1; f->a2 = a2;
        }
    }
    {
        const double f0 = 38.13547087602444;
        const double Q = 0.5003270373238773;
        const double K = std::tan (kPiMixer * f0 / sampleRate);
        const double a0 = 1.0 + K / Q + K * K;
        const double a1 = 2.0 * (K * K - 1.0) / a0;
        const double a2 = (1.0 - K / Q + K * K) / a0;
        Biquad* filters[] = { &hpL, &hpR };
        for (auto* f : filters)
        {
            f->b0 = 1.0; f->b1 = -2.0; f->b2 = 1.0; f->a1 = a1; f->a2 = a2;
        }
    }
    reset();
}

void LoudnessMeter::reset()
{
    shelfL.clear(); shelfR.clear(); hpL.clear(); hpR.clear();
    bins.clear();
    blocks.clear();
    binFill = 0;
    binEnergy = 0.0;
}

void LoudnessMeter::process (const float* left, const float* right, int numFrames)
{
    for (int i = 0; i < numFrames; ++i)
    {
        const double l = hpL.process (shelfL.process (static_cast<double> (left[i])));
        const double r = hpR.process (shelfR.process (static_cast<double> (right[i])));
        binEnergy += l * l + r * r;
        if (++binFill >= binSamples)
        {
            pushBin (binEnergy / static_cast<double> (binSamples));
            binEnergy = 0.0;
            binFill = 0;
        }
    }
}

void LoudnessMeter::pushBin (double energy)
{
    bins.push_back (energy);
    if (bins.size() > 40)
        bins.erase (bins.begin());
    if (bins.size() >= 4)
    {
        double sum = 0.0;
        for (size_t i = bins.size() - 4; i < bins.size(); ++i)
            sum += bins[i];
        blocks.push_back (sum / 4.0);
        if (blocks.size() > 4000)
            blocks.erase (blocks.begin());
    }
}

double LoudnessMeter::energyFor (int binCount) const
{
    if (static_cast<int> (bins.size()) < binCount || binCount <= 0)
        return 0.0;
    double sum = 0.0;
    for (size_t i = bins.size() - static_cast<size_t> (binCount); i < bins.size(); ++i)
        sum += bins[i];
    return sum / static_cast<double> (binCount);
}

double LoudnessMeter::momentary() const
{
    if (bins.size() < 4)
        return -1000.0;
    return -0.691 + 10.0 * std::log10 (std::max (energyFor (4), 1e-12));
}

double LoudnessMeter::shortTerm() const
{
    if (bins.size() < 30)
        return -1000.0;
    return -0.691 + 10.0 * std::log10 (std::max (energyFor (30), 1e-12));
}

double LoudnessMeter::integrated() const
{
    if (blocks.empty())
        return -1000.0;

    auto loudnessOf = [] (double energy) { return -0.691 + 10.0 * std::log10 (std::max (energy, 1e-12)); };

    double sumAbs = 0.0;
    int countAbs = 0;
    for (double e : blocks)
    {
        if (loudnessOf (e) > -70.0) { sumAbs += e; ++countAbs; }
    }
    if (countAbs == 0)
        return -1000.0;

    const double relativeThreshold = loudnessOf (sumAbs / countAbs) - 10.0;
    double sumRel = 0.0;
    int countRel = 0;
    for (double e : blocks)
    {
        if (loudnessOf (e) > relativeThreshold) { sumRel += e; ++countRel; }
    }
    if (countRel == 0)
        return -1000.0;
    return loudnessOf (sumRel / countRel);
}

//==============================================================================
RealtimeMixer::RealtimeMixer() = default;

void RealtimeMixer::prepare (double newSampleRate)
{
    sampleRate = newSampleRate > 0.0 ? newSampleRate : 48000.0;
    meter.prepare (sampleRate);
}

void RealtimeMixer::setSource (const std::string& id, std::shared_ptr<const AudioBuffer> buffer)
{
    sources[id] = buffer;
    for (auto& track : tracks)
        if (track.isInstrument && track.samplerSource == id)
            track.sampler = buffer;
}

void RealtimeMixer::setLiveParameters (double masterDb, double)
{
    masterVolume = gainFromDb (masterDb);
}

void RealtimeMixer::setProject (const Project& project)
{
    const double bpm = project.tempo.bpm > 0.0 ? project.tempo.bpm : 120.0;
    ticksPerSample = (bpm * kTicksPerQuarter) / (sampleRate * 60.0);
    referenceHz = project.tuning.referenceHz > 0.0 ? project.tuning.referenceHz : 440.0;
    for (int i = 0; i < 12; ++i)
        tuningOffsets[i] = project.tuning.offsets[i];
    masterVolume = gainFromDb (project.master.volumeDb);
    smoothMaster = -1.0;
    anySolo = false;
    tracks.clear();
    liveNotes.clear();

    for (const auto& src : project.tracks)
    {
        Track track;
        track.id = src.id;
        track.isInstrument = src.kind == TrackKind::Instrument;
        track.isBusLike = src.kind == TrackKind::Bus || src.kind == TrackKind::Group;
        track.isVca = src.kind == TrackKind::Vca;
        track.sendPreFader = src.sendPreFader;
        track.trackDelayMs = std::max (0.0, std::min (500.0, src.trackDelayMs));
        track.outputBus = src.outputBus;
        track.vcaId = src.vcaId;
        track.sidechainId = src.sidechainId;
        track.mute = src.mute;
        track.solo = src.solo;
        anySolo = anySolo || src.solo;
        track.volumeDb = src.volumeDb;
        track.pan = src.pan;
        track.inputGain = gainFromDb (src.inputGainDb);
        track.phaseInvert = src.phaseInvert;
        track.hpfHz = src.hpfHz;
        track.hpfApplied = -1.0;
        track.hpZ1L = track.hpZ2L = track.hpZ1R = track.hpZ2R = 0.0;
        track.smoothInGain = -1.0;
        track.send = src.reverbSend;

        for (const auto& c : src.clips)
        {
            Clip clip;
            clip.source = c.source;
            clip.gain = c.gain;
            clip.startSample = ticksToSampleCount (c.startTicks, bpm, sampleRate);
            clip.lengthSamples = ticksToSampleCount (c.lengthTicks, bpm, sampleRate);
            clip.offsetSamples = ticksToSampleCount (c.offsetTicks, bpm, sampleRate);
            clip.fadeInSamples = ticksToSampleCount (c.fadeInTicks, bpm, sampleRate);
            clip.fadeOutSamples = ticksToSampleCount (c.fadeOutTicks, bpm, sampleRate);
            clip.rate = std::pow (2.0, c.pitchSemitones / 12.0);
            clip.envelope = c.envelope;
            track.clips.push_back (std::move (clip));
        }

        for (const auto& n : src.notes)
        {
            Note note;
            note.pitch = n.pitch;
            note.velocity = n.velocity;
            note.startSample = ticksToSampleCount (n.tick, bpm, sampleRate);
            note.endSample = ticksToSampleCount (n.tick + n.lengthTicks, bpm, sampleRate);
            note.cents = n.cents;
            track.notes.push_back (note);
        }

        track.attack = src.instrument.attack;
        track.sustain = src.instrument.sustain;
        track.release = src.instrument.release;
        track.detune = src.instrument.detune;
        track.level = src.instrument.level;
        track.samplerRootPitch = src.instrument.rootPitch;
        if (src.instrument.wave == "square") track.wave = 1;
        else if (src.instrument.wave == "tri") track.wave = 2;
        else if (src.instrument.wave == "sine") track.wave = 3;
        else track.wave = 0;
        track.samplerSource = src.instrument.source;
        if (! track.samplerSource.empty())
        {
            const auto it = sources.find (track.samplerSource);
            if (it != sources.end())
                track.sampler = it->second;
        }

        for (const auto& slot : src.inserts)
        {
            if (! slot.bypassed && slot.latencySamples > 0)
                track.latency += slot.latencySamples;

            Insert insert;
            if (slot.type == "eq")
            {
                insert.type = 0;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "comp")
            {
                insert.type = 1;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "tilt")
            {
                insert.type = 2;
                insert.p0 = slot.param0;
            }
            else if (slot.type == "gate")
            {
                insert.type = 3;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "delay")
            {
                insert.type = 4;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "chorus")
            {
                insert.type = 5;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "flanger")
            {
                insert.type = 6;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "distortion")
            {
                insert.type = 7;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "bitcrusher")
            {
                insert.type = 8;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "phaser")
            {
                insert.type = 9;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "deesser")
            {
                insert.type = 10;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "transient")
            {
                insert.type = 11;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "expander")
            {
                insert.type = 12;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "multiband")
            {
                insert.type = 13;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "stereodelay")
            {
                insert.type = 14;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "plate")
            {
                insert.type = 15;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "pitchshifter")
            {
                insert.type = 16;
                insert.p0 = slot.param0; insert.p1 = slot.param1;
            }
            else if (slot.type == "dyneq")
            {
                insert.type = 17;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2; insert.p3 = slot.param3;
            }
            else if (slot.type == "lineareq")
            {
                insert.type = 18;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "spring")
            {
                insert.type = 19;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "compo")
            {
                insert.type = 20;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2; insert.p3 = slot.param3;
            }
            else if (slot.type == "compf")
            {
                insert.type = 21;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2; insert.p3 = slot.param3;
            }
            else if (slot.type == "eqa")
            {
                insert.type = 22;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2; insert.p3 = slot.param3;
            }
            else if (slot.type == "tapedelay")
            {
                insert.type = 23;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2; insert.p3 = slot.param3;
            }
            else if (slot.type == "bbdchorus")
            {
                insert.type = 24;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2;
            }
            else if (slot.type == "overdrive")
            {
                insert.type = 25;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2; insert.p3 = slot.param3;
            }
            else if (slot.type == "chroma")
            {
                insert.type = 26;
                insert.p0 = slot.param0; insert.p1 = slot.param1; insert.p2 = slot.param2; insert.p3 = slot.param3;
            }
            else
            {
                continue; // plugin slots are processed through trackProcessor
            }
            insert.p3 = slot.param3;
            insert.bypassed = slot.bypassed;
            insert.sidechainOverride = slot.sidechainOverride;
            insert.sidechainId = slot.sidechainId;
            insert.sidechainTrack = -1;
            insert.scEnv = 1.0;
            for (const auto& entry : slot.automation)
            {
                if (entry.second.mode == "off" || entry.second.points.empty())
                    continue;
                Insert::ParamLane lane;
                lane.index = entry.first;
                lane.points = entry.second.points;
                insert.automation.push_back (std::move (lane));
            }
            track.inserts.push_back (insert);
        }

        track.volAuto = src.volumeAutomation.mode != "off" && ! src.volumeAutomation.points.empty();
        track.panAuto = src.panAutomation.mode != "off" && ! src.panAutomation.points.empty();
        track.volPoints = src.volumeAutomation.points;
        track.panPoints = src.panAutomation.points;

        tracks.push_back (std::move (track));
    }

    int maxLatency = 0;
    for (const auto& track : tracks)
        maxLatency = std::max (maxLatency, track.latency);

    // routing: resolve bus targets, VCA gains and sidechain sources
    for (size_t i = 0; i < tracks.size(); ++i)
    {
        auto& track = tracks[i];
        track.busId.clear();
        if (! track.outputBus.empty() && track.outputBus != track.id)
        {
            for (const auto& other : tracks)
                if (other.id == track.outputBus && other.isBusLike)
                    track.busId = other.id;
        }
        track.vcaGain = 1.0;
        if (! track.vcaId.empty())
        {
            for (const auto& other : tracks)
                if (other.id == track.vcaId && other.isVca)
                    track.vcaGain = gainFromDb (other.volumeDb);
        }
        track.sidechainIndex = -1;
        if (! track.sidechainId.empty() && track.sidechainId != track.id)
        {
            for (size_t j = 0; j < tracks.size(); ++j)
                if (tracks[j].id == track.sidechainId && j != i)
                    track.sidechainIndex = static_cast<int> (j);
        }
    }

    // per-insert sidechain: an explicit sidechain overrides the track source
    for (size_t i = 0; i < tracks.size(); ++i)
    {
        for (auto& insert : tracks[i].inserts)
        {
            insert.sidechainTrack = -1;
            const std::string sourceId = insert.sidechainOverride ? insert.sidechainId : tracks[i].sidechainId;
            if (! sourceId.empty() && sourceId != tracks[i].id)
            {
                for (size_t j = 0; j < tracks.size(); ++j)
                    if (tracks[j].id == sourceId && j != i)
                        insert.sidechainTrack = static_cast<int> (j);
            }
        }
    }

    for (auto& track : tracks)
    {
        const int delay = maxLatency - track.latency;
        if (delay > 0)
        {
            track.delayL.assign (static_cast<size_t> (delay * 2), 0.0);
            track.delayR.assign (static_cast<size_t> (delay * 2), 0.0);
        }
        track.delayPosL = 0;
        track.delayPosR = 0;
    }

    trackPeaks.assign (tracks.size(), 0.0f);
}

void RealtimeMixer::applyDelay (Track& track, double* data, int numFrames, bool rightChannel)
{
    auto& buffer = rightChannel ? track.delayR : track.delayL;
    if (buffer.empty())
        return;
    int& position = rightChannel ? track.delayPosR : track.delayPosL;
    const int size = static_cast<int> (buffer.size());
    const int delay = size / 2;
    for (int i = 0; i < numFrames; ++i)
    {
        int readPos = position - delay;
        if (readPos < 0)
            readPos += size;
        const double delayed = buffer[static_cast<size_t> (readPos)];
        buffer[static_cast<size_t> (position)] = data[i];
        position = (position + 1) % size;
        data[i] = delayed;
    }
}

void RealtimeMixer::renderClip (const Track&, const Clip& clip, std::int64_t from, std::int64_t to,
                                std::int64_t startSample, double* left, double* right) const
{
    const auto it = sources.find (clip.source);
    if (it == sources.end() || it->second == nullptr)
        return;

    const AudioBuffer& source = *it->second;
    if (source.numChannels() <= 0 || source.numSamples() <= 0)
        return;

    const float* srcL = source.channel (0);
    const float* srcR = source.numChannels() > 1 ? source.channel (1) : srcL;
    const int srcLen = source.numSamples();
    const std::int64_t clipEnd = clip.startSample + clip.lengthSamples;
    const double lengthForEnvelope = static_cast<double> (std::max<std::int64_t> (1, clip.lengthSamples));
    const bool hasEnvelope = ! clip.envelope.empty();
    const double envStart = hasEnvelope ? envelopeAt (clip.envelope, static_cast<double> (from - clip.startSample) / lengthForEnvelope) : 1.0;
    const double envEnd = hasEnvelope ? envelopeAt (clip.envelope, static_cast<double> (to - clip.startSample) / lengthForEnvelope) : 1.0;
    const double blockSpan = static_cast<double> (std::max<std::int64_t> (1, to - from));

    for (std::int64_t p = from; p < to; ++p)
    {
        const std::int64_t clipIndex = p - clip.startSample;
        double env = clip.gain;
        if (hasEnvelope)
            env *= envStart + (envEnd - envStart) * (static_cast<double> (p - from) / blockSpan);
        if (clip.fadeInSamples > 0 && clipIndex < clip.fadeInSamples)
            env *= static_cast<double> (clipIndex) / static_cast<double> (clip.fadeInSamples);
        if (clip.fadeOutSamples > 0)
        {
            const std::int64_t remaining = clipEnd - p;
            if (remaining < clip.fadeOutSamples)
                env *= std::max (0.0, static_cast<double> (remaining) / static_cast<double> (clip.fadeOutSamples));
        }

        const double srcPos = static_cast<double> (clip.offsetSamples) + static_cast<double> (clipIndex) * clip.rate;
        const std::int64_t i0 = static_cast<std::int64_t> (std::floor (srcPos));
        if (i0 < 0 || i0 >= srcLen)
            continue;
        const double frac = srcPos - static_cast<double> (i0);
        const std::int64_t i1 = std::min<std::int64_t> (static_cast<std::int64_t> (srcLen) - 1, i0 + 1);
        const int di = static_cast<int> (p - startSample);
        left[di] += (static_cast<double> (srcL[i0]) * (1.0 - frac) + static_cast<double> (srcL[i1]) * frac) * env;
        right[di] += (static_cast<double> (srcR[i0]) * (1.0 - frac) + static_cast<double> (srcR[i1]) * frac) * env;
    }
}

void RealtimeMixer::renderNote (const Track& track, const Note& note, std::int64_t from, std::int64_t to,
                                std::int64_t startSample, double* left, double* right) const
{
    const double sr = sampleRate;
    const double velocity = note.velocity;
    const int pitchClass = ((note.pitch % 12) + 12) % 12;
    const double cents = tuningOffsets[pitchClass] + std::max (-100.0, std::min (100.0, note.cents));

    if (track.isInstrument && track.sampler != nullptr)
    {
        const AudioBuffer& source = *track.sampler;
        if (source.numChannels() <= 0 || source.numSamples() <= 0)
            return;
        const float* sL = source.channel (0);
        const float* sR = source.numChannels() > 1 ? source.channel (1) : sL;
        const int srcLen = source.numSamples();
        const double rate = std::pow (2.0, (static_cast<double> (note.pitch - track.samplerRootPitch) + cents / 100.0) / 12.0);
        const double gain = velocity * 0.9;
        for (std::int64_t p = from; p < to; ++p)
        {
            const double pos = static_cast<double> (p - note.startSample) * rate;
            if (pos < 0.0)
                continue;
            const std::int64_t i0 = static_cast<std::int64_t> (pos);
            if (i0 + 1 >= srcLen)
                break;
            const double frac = pos - static_cast<double> (i0);
            const int di = static_cast<int> (p - startSample);
            left[di] += (static_cast<double> (sL[i0]) * (1.0 - frac) + static_cast<double> (sL[i0 + 1]) * frac) * gain;
            right[di] += (static_cast<double> (sR[i0]) * (1.0 - frac) + static_cast<double> (sR[i0 + 1]) * frac) * gain;
        }
        return;
    }

    const double attack = std::max (0.001, track.attack);
    const double decay = 0.12;
    const double sustain = std::max (0.0, std::min (1.0, track.sustain));
    const double release = std::max (0.005, track.release);
    const double detune = track.detune;
    const double frequency = referenceHz * std::pow (2.0, (static_cast<double> (note.pitch - 69) + cents / 100.0) / 12.0);
    const double level = track.level * velocity;
    const std::int64_t endSample = note.endSample;

    for (std::int64_t p = from; p < to; ++p)
    {
        const double local = static_cast<double> (p - note.startSample) / sr;
        const double remaining = static_cast<double> (endSample - p) / sr;
        double env = 1.0;
        if (local < attack)
            env = local / attack;
        else if (local < attack + decay)
            env *= 1.0 - (1.0 - sustain) * ((local - attack) / decay);
        else
            env *= sustain;
        if (remaining < release)
            env *= std::max (0.0, remaining / release);
        if (env <= 0.0)
            continue;

        const double p1 = 2.0 * kPiMixer * frequency * (1.0 - detune) * local;
        const double p2 = 2.0 * kPiMixer * frequency * (1.0 + detune) * local;
        const double p3 = 2.0 * kPiMixer * frequency * 0.5 * local;
        const double v = (waveValue (track.wave, p1) + 0.55 * waveValue (track.wave, p2) + 0.35 * std::sin (p3)) * level * env;
        const int di = static_cast<int> (p - startSample);
        left[di] += v;
        right[di] += v;
    }
}

void RealtimeMixer::processInserts (Track& track, double* left, double* right, int numFrames, double tickStart)
{
    for (auto& insert : track.inserts)
    {
        if (insert.bypassed)
            continue;
        for (const auto& lane : insert.automation)
        {
            if (lane.points.empty())
                continue;
            const double value = automationAt (lane.points, tickStart);
            if (lane.index == 0) insert.p0 = value;
            else if (lane.index == 1) insert.p1 = value;
            else if (lane.index == 2) insert.p2 = value;
            else if (lane.index == 3) insert.p3 = value;
        }
        double scPeak = -1.0;
        if (insert.sidechainTrack >= 0 && static_cast<size_t> (insert.sidechainTrack) < tracks.size())
            scPeak = tracks[static_cast<size_t> (insert.sidechainTrack)].lastPeak;

        if (insert.type == 0)
        {
            const BiquadCoeffs stages[3] = {
                lowShelf (180.0, insert.p0, sampleRate),
                peaking (1000.0, insert.p1, 0.9, sampleRate),
                highShelf (6500.0, insert.p2, sampleRate),
            };
            for (int channel = 0; channel < 2; ++channel)
            {
                double* data = channel == 0 ? left : right;
                for (int stage = 0; stage < 3; ++stage)
                {
                    double b[3] = { stages[stage].b0, stages[stage].b1, stages[stage].b2 };
                    double a[2] = { stages[stage].a1, stages[stage].a2 };
                    for (int i = 0; i < numFrames; ++i)
                        data[i] = biquadProcess (insert.z1[stage][channel], insert.z2[stage][channel], b, a, data[i]);
                }
            }
        }
        else if (insert.type == 1)
        {
            const double threshold = insert.p0;
            const double ratio = std::max (1.0, insert.p1);
            const double makeup = gainFromDb (insert.p2);
            const double attackMs = std::max (0.1, std::min (200.0, insert.p3 > 0.0 ? insert.p3 : 10.0));
            const double slope = 1.0 / ratio - 1.0;
            const double knee = 6.0;
            const double attackCoeff = 1.0 - std::exp (-1.0 / ((attackMs / 1000.0) * sampleRate));
            const double releaseCoeff = 1.0 - std::exp (-1.0 / (0.12 * sampleRate));
            for (int i = 0; i < numFrames; ++i)
            {
                const double peak = scPeak >= 0.0 ? scPeak : std::max (std::fabs (left[i]), std::fabs (right[i]));
                const double db = peak > 1e-7 ? 20.0 * std::log10 (peak) : -140.0;
                const double over = db - threshold;
                double targetDb;
                if (over <= -knee / 2.0) targetDb = 0.0;
                else if (over >= knee / 2.0) targetDb = over * slope;
                else targetDb = (slope * (over + knee / 2.0) * (over + knee / 2.0)) / (2.0 * knee);
                const double coeff = targetDb < insert.env ? attackCoeff : releaseCoeff;
                insert.env += (targetDb - insert.env) * coeff;
                const double gain = gainFromDb (insert.env) * makeup;
                left[i] *= gain;
                right[i] *= gain;
            }
        }
        else if (insert.type == 2)
        {
            const double tiltDb = insert.p0;
            if (std::fabs (insert.tiltDb - tiltDb) > 1e-9)
            {
                const BiquadCoeffs c0 = lowShelf (1000.0, tiltDb, sampleRate);
                const BiquadCoeffs c1 = highShelf (1000.0, -tiltDb, sampleRate);
                insert.tiltB0[0] = c0.b0; insert.tiltB1[0] = c0.b1; insert.tiltB2[0] = c0.b2;
                insert.tiltA1[0] = c0.a1; insert.tiltA2[0] = c0.a2;
                insert.tiltB0[1] = c1.b0; insert.tiltB1[1] = c1.b1; insert.tiltB2[1] = c1.b2;
                insert.tiltA1[1] = c1.a1; insert.tiltA2[1] = c1.a2;
                insert.tiltDb = tiltDb;
            }
            for (int channel = 0; channel < 2; ++channel)
            {
                double* data = channel == 0 ? left : right;
                for (int stage = 0; stage < 2; ++stage)
                {
                    const double b[3] = { insert.tiltB0[stage], insert.tiltB1[stage], insert.tiltB2[stage] };
                    const double a[2] = { insert.tiltA1[stage], insert.tiltA2[stage] };
                    for (int i = 0; i < numFrames; ++i)
                        data[i] = biquadProcess (insert.z1[stage][channel], insert.z2[stage][channel], b, a, data[i]);
                }
            }
        }
        else if (insert.type == 3)
        {
            const double threshold = insert.p0;
            const double releaseMs = std::max (5.0, std::min (2000.0, insert.p1));
            const double holdMs = std::max (0.0, std::min (1000.0, insert.p2));
            const int holdSamples = static_cast<int> (std::lround ((holdMs / 1000.0) * sampleRate));
            const double attackCoeff = 1.0 - std::exp (-1.0 / (0.001 * sampleRate));
            const double releaseCoeff = 1.0 - std::exp (-1.0 / ((releaseMs / 1000.0) * sampleRate));
            for (int i = 0; i < numFrames; ++i)
            {
                const double peak = scPeak >= 0.0 ? scPeak : std::max (std::fabs (left[i]), std::fabs (right[i]));
                const double db = peak > 1e-7 ? 20.0 * std::log10 (peak) : -140.0;
                double target = 0.0;
                if (db >= threshold)
                {
                    insert.gateHoldLeft = holdSamples;
                    target = 1.0;
                }
                else if (insert.gateHoldLeft > 0)
                {
                    insert.gateHoldLeft -= 1;
                    target = 1.0;
                }
                const double coeff = target > insert.gateGain ? attackCoeff : releaseCoeff;
                insert.gateGain += (target - insert.gateGain) * coeff;
                left[i] *= insert.gateGain;
                right[i] *= insert.gateGain;
            }
        }
        else if (insert.type == 4)
        {
            const double timeMs = std::max (1.0, std::min (2000.0, insert.p0));
            const double feedback = std::max (0.0, std::min (0.95, insert.p1));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            const double tone = std::max (0.0, std::min (1.0, insert.p3 > 0.0 ? insert.p3 : 1.0));
            const double cutoff = 800.0 * std::pow (2.0, tone * 4.3);
            const double lpA = std::exp (-2.0 * kPiMixer * cutoff / sampleRate);
            const int delaySamples = std::max (1, static_cast<int> (std::lround ((timeMs / 1000.0) * sampleRate)));
            const int size = std::max (delaySamples + 1, static_cast<int> (sampleRate * 2.1));
            if (static_cast<int> (insert.delayInL.size()) != size)
            {
                insert.delayInL.assign (static_cast<size_t> (size), 0.0);
                insert.delayInR.assign (static_cast<size_t> (size), 0.0);
                insert.delayInPos = 0;
            }
            for (int i = 0; i < numFrames; ++i)
            {
                int readPos = insert.delayInPos - delaySamples;
                if (readPos < 0)
                    readPos += size;
                const double wetL = insert.delayInL[static_cast<size_t> (readPos)];
                const double wetR = insert.delayInR[static_cast<size_t> (readPos)];
                const double dryL = left[i], dryR = right[i];
                insert.delayLpL = wetL * (1.0 - lpA) + insert.delayLpL * lpA;
                insert.delayLpR = wetR * (1.0 - lpA) + insert.delayLpR * lpA;
                insert.delayInL[static_cast<size_t> (insert.delayInPos)] = dryL + insert.delayLpL * feedback;
                insert.delayInR[static_cast<size_t> (insert.delayInPos)] = dryR + insert.delayLpR * feedback;
                insert.delayInPos = (insert.delayInPos + 1) % size;
                left[i] = dryL * (1.0 - mix) + wetL * mix;
                right[i] = dryR * (1.0 - mix) + wetR * mix;
            }
        }
        else if (insert.type == 5 || insert.type == 6)
        {
            const bool isFlanger = insert.type == 6;
            const double rate = std::max (0.02, std::min (10.0, insert.p0 > 0.0 ? insert.p0 : (isFlanger ? 0.25 : 0.8)));
            const double depthMs = std::max (0.0, std::min (12.0, insert.p1));
            const double feedback = isFlanger ? std::max (0.0, std::min (0.9, insert.p2)) : 0.0;
            const double mix = isFlanger ? 0.5 : std::max (0.0, std::min (1.0, insert.p2));
            const double baseMs = isFlanger ? 1.2 : 14.0;
            const int size = static_cast<int> (std::ceil (((baseMs + depthMs + 2.0) / 1000.0) * sampleRate)) + 4;
            if (static_cast<int> (insert.modBufL.size()) != size)
            {
                insert.modBufL.assign (static_cast<size_t> (size), 0.0);
                insert.modBufR.assign (static_cast<size_t> (size), 0.0);
                insert.modPos = 0;
                insert.lfoPhase = 0.0;
            }
            const double lfoInc = 2.0 * kPiMixer * rate / sampleRate;
            for (int i = 0; i < numFrames; ++i)
            {
                insert.lfoPhase += lfoInc;
                if (insert.lfoPhase > 2.0 * kPiMixer)
                    insert.lfoPhase -= 2.0 * kPiMixer;
                const double msL = baseMs + depthMs * (0.5 + 0.5 * std::sin (insert.lfoPhase));
                const double msR = baseMs + depthMs * (0.5 + 0.5 * std::sin (insert.lfoPhase + kPiMixer * 0.5));
                int readL = insert.modPos - static_cast<int> (std::lround ((msL / 1000.0) * sampleRate));
                int readR = insert.modPos - static_cast<int> (std::lround ((msR / 1000.0) * sampleRate));
                if (readL < 0) readL += size;
                if (readR < 0) readR += size;
                const double wetL = insert.modBufL[static_cast<size_t> (readL)];
                const double wetR = insert.modBufR[static_cast<size_t> (readR)];
                const double dryL = left[i], dryR = right[i];
                insert.modBufL[static_cast<size_t> (insert.modPos)] = dryL + wetL * feedback;
                insert.modBufR[static_cast<size_t> (insert.modPos)] = dryR + wetR * feedback;
                insert.modPos = (insert.modPos + 1) % size;
                left[i] = dryL * (1.0 - mix) + wetL * mix;
                right[i] = dryR * (1.0 - mix) + wetR * mix;
            }
        }
        else if (insert.type == 7)
        {
            const double driveDb = std::max (0.0, std::min (36.0, insert.p0));
            const double tone = std::max (0.0, std::min (1.0, insert.p1));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            const double gain = gainFromDb (driveDb);
            const double cutoff = 800.0 * std::pow (2.0, tone * 4.3);
            const double a = std::exp (-2.0 * kPiMixer * cutoff / sampleRate);
            for (int i = 0; i < numFrames; ++i)
            {
                const double dryL = left[i], dryR = right[i];
                insert.toneLpL = std::tanh (dryL * gain) * (1.0 - a) + insert.toneLpL * a;
                insert.toneLpR = std::tanh (dryR * gain) * (1.0 - a) + insert.toneLpR * a;
                left[i] = dryL * (1.0 - mix) + insert.toneLpL * mix;
                right[i] = dryR * (1.0 - mix) + insert.toneLpR * mix;
            }
        }
        else if (insert.type == 8)
        {
            const int bits = std::max (1, std::min (16, static_cast<int> (std::lround (insert.p0 > 0.0 ? insert.p0 : 8.0))));
            const int downsample = std::max (1, std::min (64, static_cast<int> (std::lround (insert.p1 > 0.0 ? insert.p1 : 1.0))));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            const double steps = std::pow (2.0, bits - 1);
            for (int i = 0; i < numFrames; ++i)
            {
                if (insert.crushCount % downsample == 0)
                {
                    insert.crushHoldL = std::round (left[i] * steps) / steps;
                    insert.crushHoldR = std::round (right[i] * steps) / steps;
                }
                insert.crushCount += 1;
                const double dryL = left[i], dryR = right[i];
                left[i] = dryL * (1.0 - mix) + insert.crushHoldL * mix;
                right[i] = dryR * (1.0 - mix) + insert.crushHoldR * mix;
            }
        }
        else if (insert.type == 9)
        {
            const double rate = std::max (0.02, std::min (10.0, insert.p0 > 0.0 ? insert.p0 : 0.5));
            const double depth = std::max (0.0, std::min (1.0, insert.p1));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            const double feedback = 0.25;
            const double lfoInc = 2.0 * kPiMixer * rate / sampleRate;
            for (int i = 0; i < numFrames; ++i)
            {
                insert.lfoPhase += lfoInc;
                if (insert.lfoPhase > 2.0 * kPiMixer)
                    insert.lfoPhase -= 2.0 * kPiMixer;
                const double sweep = 0.5 + 0.5 * depth * std::sin (insert.lfoPhase);
                const double freq = 200.0 * std::pow (18.0, sweep);
                const double t = std::tan (kPiMixer * freq / sampleRate);
                const double a = (t - 1.0) / (t + 1.0);
                const double dryL = left[i], dryR = right[i];
                double xl = dryL + insert.phFbL * feedback;
                for (int s = 0; s < 4; ++s)
                {
                    const double y = a * xl + insert.phX1[s] - a * insert.phY1[s];
                    insert.phX1[s] = xl;
                    insert.phY1[s] = y;
                    xl = y;
                }
                insert.phFbL = xl;
                double xr = dryR + insert.phFbR * feedback;
                for (int s = 0; s < 4; ++s)
                {
                    const int k = 4 + s;
                    const double y = a * xr + insert.phX1[k] - a * insert.phY1[k];
                    insert.phX1[k] = xr;
                    insert.phY1[k] = y;
                    xr = y;
                }
                insert.phFbR = xr;
                left[i] = dryL * (1.0 - mix) + xl * mix;
                right[i] = dryR * (1.0 - mix) + xr * mix;
            }
        }
        else if (insert.type == 10)
        {
            const double freq = std::max (1500.0, std::min (12000.0, insert.p0 > 0.0 ? insert.p0 : 6000.0));
            const double threshold = insert.p1;
            const double rangeDb = std::max (0.0, std::min (24.0, insert.p2));
            const BiquadCoeffs c = highpass (freq, 0.7071, sampleRate);
            const double b[3] = { c.b0, c.b1, c.b2 };
            const double a[2] = { c.a1, c.a2 };
            const double attackCoeff = 1.0 - std::exp (-1.0 / (0.001 * sampleRate));
            const double releaseCoeff = 1.0 - std::exp (-1.0 / (0.06 * sampleRate));
            for (int i = 0; i < numFrames; ++i)
            {
                const double dryL = left[i], dryR = right[i];
                const double hiL = biquadProcess (insert.z1[0][0], insert.z2[0][0], b, a, dryL);
                const double hiR = biquadProcess (insert.z1[0][1], insert.z2[0][1], b, a, dryR);
                const double peak = scPeak >= 0.0 ? scPeak : std::max (std::fabs (hiL), std::fabs (hiR));
                const double db = peak > 1e-7 ? 20.0 * std::log10 (peak) : -140.0;
                const double over = db - threshold;
                const double targetDb = over > 0.0 ? -std::min (rangeDb, over) : 0.0;
                const double coeff = targetDb < insert.env ? attackCoeff : releaseCoeff;
                insert.env += (targetDb - insert.env) * coeff;
                const double gain = gainFromDb (insert.env);
                left[i] = dryL * gain;
                right[i] = dryR * gain;
            }
        }
        else if (insert.type == 11)
        {
            const double attackDb = std::max (-12.0, std::min (12.0, insert.p0));
            const double sustainDb = std::max (-12.0, std::min (12.0, insert.p1));
            const double attackGain = gainFromDb (attackDb);
            const double sustainGain = gainFromDb (sustainDb);
            const double fastAttack = 1.0 - std::exp (-1.0 / (0.0005 * sampleRate));
            const double fastRelease = 1.0 - std::exp (-1.0 / (0.03 * sampleRate));
            const double slowAttack = 1.0 - std::exp (-1.0 / (0.015 * sampleRate));
            const double slowRelease = 1.0 - std::exp (-1.0 / (0.18 * sampleRate));
            for (int i = 0; i < numFrames; ++i)
            {
                const double peak = scPeak >= 0.0 ? scPeak : std::max (std::fabs (left[i]), std::fabs (right[i]));
                insert.fastEnv += (peak - insert.fastEnv) * (peak > insert.fastEnv ? fastAttack : fastRelease);
                insert.slowEnv += (peak - insert.slowEnv) * (peak > insert.slowEnv ? slowAttack : slowRelease);
                const double denom = std::max (insert.slowEnv, 1e-6);
                const double attackAmt = std::max (0.0, std::min (1.0, ((insert.fastEnv - insert.slowEnv) / denom) * 2.0));
                const double sustainAmt = std::max (0.0, std::min (1.0, ((insert.slowEnv - insert.fastEnv) / denom) * 2.0));
                const double g = std::max (0.05, std::min (4.0, 1.0 + (attackGain - 1.0) * attackAmt + (sustainGain - 1.0) * sustainAmt));
                left[i] *= g;
                right[i] *= g;
            }
        }
        else if (insert.type == 12)
        {
            const double threshold = insert.p0;
            const double ratio = std::max (1.0, std::min (10.0, insert.p1));
            const double releaseMs = std::max (20.0, std::min (1000.0, insert.p2 > 0.0 ? insert.p2 : 120.0));
            const double attackCoeff = 1.0 - std::exp (-1.0 / (0.002 * sampleRate));
            const double releaseCoeff = 1.0 - std::exp (-1.0 / ((releaseMs / 1000.0) * sampleRate));
            for (int i = 0; i < numFrames; ++i)
            {
                const double peak = scPeak >= 0.0 ? scPeak : std::max (std::fabs (left[i]), std::fabs (right[i]));
                const double db = peak > 1e-7 ? 20.0 * std::log10 (peak) : -140.0;
                const double under = threshold - db;
                const double targetDb = under > 0.0 ? -under * (ratio - 1.0) : 0.0;
                const double coeff = targetDb > insert.env ? attackCoeff : releaseCoeff;
                insert.env += (targetDb - insert.env) * coeff;
                const double gain = gainFromDb (insert.env);
                left[i] *= gain;
                right[i] *= gain;
            }
        }
        else if (insert.type == 13)
        {
            const double threshold = insert.p0;
            const double ratio = std::max (1.0, std::min (10.0, insert.p1));
            const double makeup = gainFromDb (insert.p2);
            const double slope = 1.0 / ratio - 1.0;
            const BiquadCoeffs lpC = lowpass (250.0, 0.7071, sampleRate);
            const BiquadCoeffs hpC = highpass (4000.0, 0.7071, sampleRate);
            const double lpB[3] = { lpC.b0, lpC.b1, lpC.b2 };
            const double lpA[2] = { lpC.a1, lpC.a2 };
            const double hpB[3] = { hpC.b0, hpC.b1, hpC.b2 };
            const double hpA[2] = { hpC.a1, hpC.a2 };
            const double attackCoeff = 1.0 - std::exp (-1.0 / (0.005 * sampleRate));
            const double releaseCoeff = 1.0 - std::exp (-1.0 / (0.1 * sampleRate));
            for (int i = 0; i < numFrames; ++i)
            {
                const double l = left[i], r = right[i];
                const double lowL = biquadProcess (insert.z1[0][0], insert.z2[0][0], lpB, lpA, l);
                const double lowR = biquadProcess (insert.z1[0][1], insert.z2[0][1], lpB, lpA, r);
                const double highL = biquadProcess (insert.z1[1][0], insert.z2[1][0], hpB, hpA, l);
                const double highR = biquadProcess (insert.z1[1][1], insert.z2[1][1], hpB, hpA, r);
                const double bandL[3] = { lowL, l - lowL - highL, highL };
                const double bandR[3] = { lowR, r - lowR - highR, highR };
                double outL = 0.0, outR = 0.0;
                for (int b = 0; b < 3; ++b)
                {
                    const double pk = scPeak >= 0.0 ? scPeak : std::max (std::fabs (bandL[b]), std::fabs (bandR[b]));
                    const double db = pk > 1e-7 ? 20.0 * std::log10 (pk) : -140.0;
                    const double over = db - threshold;
                    const double target = over > 0.0 ? over * slope : 0.0;
                    const double coeff = target < insert.mbEnv[b] ? attackCoeff : releaseCoeff;
                    insert.mbEnv[b] += (target - insert.mbEnv[b]) * coeff;
                    const double g = gainFromDb (insert.mbEnv[b]) * makeup;
                    outL += bandL[b] * g;
                    outR += bandR[b] * g;
                }
                left[i] = outL;
                right[i] = outR;
            }
        }
        else if (insert.type == 14)
        {
            const double timeL = std::max (1.0, std::min (2000.0, insert.p0 > 0.0 ? insert.p0 : 375.0));
            const double timeR = std::max (1.0, std::min (2000.0, insert.p1 > 0.0 ? insert.p1 : 500.0));
            const double feedback = std::max (0.0, std::min (0.9, insert.p2));
            const double mix = std::max (0.0, std::min (1.0, insert.p3));
            const int dL = std::max (1, static_cast<int> (std::lround ((timeL / 1000.0) * sampleRate)));
            const int dR = std::max (1, static_cast<int> (std::lround ((timeR / 1000.0) * sampleRate)));
            const int size = std::max (dL + 1, std::max (dR + 1, static_cast<int> (sampleRate * 2.1)));
            if (static_cast<int> (insert.delayInL.size()) != size)
            {
                insert.delayInL.assign (static_cast<size_t> (size), 0.0);
                insert.delayInR.assign (static_cast<size_t> (size), 0.0);
                insert.delayInPos = 0;
            }
            for (int i = 0; i < numFrames; ++i)
            {
                int readL = insert.delayInPos - dL;
                int readR = insert.delayInPos - dR;
                if (readL < 0) readL += size;
                if (readR < 0) readR += size;
                const double wetL = insert.delayInL[static_cast<size_t> (readL)];
                const double wetR = insert.delayInR[static_cast<size_t> (readR)];
                const double dryL = left[i], dryR = right[i];
                insert.delayInL[static_cast<size_t> (insert.delayInPos)] = 0.5 * (dryL + dryR) + wetR * feedback;
                insert.delayInR[static_cast<size_t> (insert.delayInPos)] = wetL * feedback;
                insert.delayInPos = (insert.delayInPos + 1) % size;
                left[i] = dryL * (1.0 - mix) + wetL * mix;
                right[i] = dryR * (1.0 - mix) + wetR * mix;
            }
        }
        else if (insert.type == 15)
        {
            const double size = std::max (0.0, std::min (1.0, insert.p0));
            const double damp = std::max (0.0, std::min (1.0, insert.p1));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            static const int bases[4] = { 1733, 2063, 2477, 2903 };
            const int sizeKey = static_cast<int> (std::lround (size * 1000.0));
            if (insert.plateSize != sizeKey)
            {
                const double scale = 0.5 + size;
                for (int k = 0; k < 4; ++k)
                {
                    const int lenL = std::max (8, static_cast<int> (std::lround ((bases[k] * scale * sampleRate) / 48000.0)));
                    const int lenR = std::max (8, static_cast<int> (std::lround (lenL * 1.03)));
                    if (static_cast<int> (insert.plateL[k].size()) < lenL || static_cast<int> (insert.plateR[k].size()) < lenR)
                    {
                        insert.plateL[k].assign (static_cast<size_t> (lenL), 0.0);
                        insert.plateR[k].assign (static_cast<size_t> (lenR), 0.0);
                        insert.platePosL[k] = 0;
                        insert.platePosR[k] = 0;
                    }
                    insert.plateLenL[k] = lenL;
                    insert.plateLenR[k] = lenR;
                }
                insert.plateSize = sizeKey;
            }
            const double fb = 0.86 + 0.06 * size;
            const double dampCoeff = damp * 0.92;
            for (int i = 0; i < numFrames; ++i)
            {
                const double dryL = left[i], dryR = right[i];
                double aL[4], aR[4];
                for (int k = 0; k < 4; ++k)
                {
                    const double rawL = insert.plateL[k][static_cast<size_t> (insert.platePosL[k])];
                    const double rawR = insert.plateR[k][static_cast<size_t> (insert.platePosR[k])];
                    insert.plateLpL[k] = rawL * (1.0 - dampCoeff) + insert.plateLpL[k] * dampCoeff;
                    insert.plateLpR[k] = rawR * (1.0 - dampCoeff) + insert.plateLpR[k] * dampCoeff;
                    aL[k] = insert.plateLpL[k];
                    aR[k] = insert.plateLpR[k];
                }
                const double hL[4] = {
                    0.5 * (aL[0] + aL[1] + aL[2] + aL[3]),
                    0.5 * (aL[0] - aL[1] + aL[2] - aL[3]),
                    0.5 * (aL[0] + aL[1] - aL[2] - aL[3]),
                    0.5 * (aL[0] - aL[1] - aL[2] + aL[3]),
                };
                const double hR[4] = {
                    0.5 * (aR[0] + aR[1] + aR[2] + aR[3]),
                    0.5 * (aR[0] - aR[1] + aR[2] - aR[3]),
                    0.5 * (aR[0] + aR[1] - aR[2] - aR[3]),
                    0.5 * (aR[0] - aR[1] - aR[2] + aR[3]),
                };
                for (int k = 0; k < 4; ++k)
                {
                    const int pL = insert.platePosL[k];
                    const int pR = insert.platePosR[k];
                    insert.plateL[k][static_cast<size_t> (pL)] = dryL * 0.35 + hL[k] * fb;
                    insert.plateR[k][static_cast<size_t> (pR)] = dryR * 0.35 + hR[k] * fb;
                    insert.platePosL[k] = (pL + 1) % insert.plateLenL[k];
                    insert.platePosR[k] = (pR + 1) % insert.plateLenR[k];
                }
                const double wetL = 0.25 * (aL[0] + aL[1] + aL[2] + aL[3]);
                const double wetR = 0.25 * (aR[0] + aR[1] + aR[2] + aR[3]);
                left[i] = dryL * (1.0 - mix) + wetL * mix;
                right[i] = dryR * (1.0 - mix) + wetR * mix;
            }
        }
        else if (insert.type == 16)
        {
            const double semitones = std::max (-12.0, std::min (12.0, insert.p0));
            const double mix = std::max (0.0, std::min (1.0, insert.p1));
            if (std::fabs (semitones) >= 0.001)
            {
                const int W = std::max (64, static_cast<int> (std::lround (sampleRate * 0.04)));
                const int size = W + 8;
                if (insert.shiftSize != size)
                {
                    insert.shiftBufL.assign (static_cast<size_t> (size), 0.0);
                    insert.shiftBufR.assign (static_cast<size_t> (size), 0.0);
                    insert.shiftPos = 0;
                    insert.shiftPhase = 0.0;
                    insert.shiftSize = size;
                }
                const double rate = std::pow (2.0, semitones / 12.0);
                const double step = (1.0 - rate) / static_cast<double> (W);
                auto readAt = [] (const std::vector<double>& buf, int pos, double d, int n)
                {
                    const double idx = static_cast<double> (pos) - d;
                    const int i0 = static_cast<int> (std::floor (idx));
                    const double frac = idx - static_cast<double> (i0);
                    int a0 = i0 % n;
                    if (a0 < 0) a0 += n;
                    const int a1 = (a0 + 1) % n;
                    return buf[static_cast<size_t> (a0)] * (1.0 - frac) + buf[static_cast<size_t> (a1)] * frac;
                };
                for (int i = 0; i < numFrames; ++i)
                {
                    const double dryL = left[i], dryR = right[i];
                    insert.shiftBufL[static_cast<size_t> (insert.shiftPos)] = dryL;
                    insert.shiftBufR[static_cast<size_t> (insert.shiftPos)] = dryR;
                    const double d1 = 1.0 + insert.shiftPhase * static_cast<double> (W - 1);
                    double ph2 = insert.shiftPhase + 0.5;
                    if (ph2 >= 1.0) ph2 -= 1.0;
                    const double d2 = 1.0 + ph2 * static_cast<double> (W - 1);
                    const double g1 = std::sin (kPiMixer * insert.shiftPhase);
                    const double g2 = std::sin (kPiMixer * ph2);
                    const double wet1L = readAt (insert.shiftBufL, insert.shiftPos, d1, size);
                    const double wet1R = readAt (insert.shiftBufR, insert.shiftPos, d1, size);
                    const double wet2L = readAt (insert.shiftBufL, insert.shiftPos, d2, size);
                    const double wet2R = readAt (insert.shiftBufR, insert.shiftPos, d2, size);
                    const double wetL = g1 * wet1L + g2 * wet2L;
                    const double wetR = g1 * wet1R + g2 * wet2R;
                    left[i] = dryL * (1.0 - mix) + wetL * mix;
                    right[i] = dryR * (1.0 - mix) + wetR * mix;
                    insert.shiftPos = (insert.shiftPos + 1) % size;
                    insert.shiftPhase += step;
                    if (insert.shiftPhase < 0.0) insert.shiftPhase += 1.0;
                    else if (insert.shiftPhase >= 1.0) insert.shiftPhase -= 1.0;
                }
            }
        }
        else if (insert.type == 17)
        {
            const double freq = std::max (80.0, std::min (12000.0, insert.p0 > 0.0 ? insert.p0 : 2500.0));
            const double threshold = insert.p1;
            const double rangeDb = std::max (0.0, std::min (18.0, insert.p2));
            const double q = std::max (0.3, std::min (6.0, insert.p3 > 0.0 ? insert.p3 : 1.4));
            const BiquadCoeffs bpC = bandpass (freq, q, sampleRate);
            const double bpB[3] = { bpC.b0, bpC.b1, bpC.b2 };
            const double bpA[2] = { bpC.a1, bpC.a2 };
            const double attackCoeff = 1.0 - std::exp (-1.0 / (0.003 * sampleRate));
            const double releaseCoeff = 1.0 - std::exp (-1.0 / (0.08 * sampleRate));
            for (int i = 0; i < numFrames; ++i)
            {
                const double dryL = left[i], dryR = right[i];
                const double bl = biquadProcess (insert.z1[0][0], insert.z2[0][0], bpB, bpA, dryL);
                const double br = biquadProcess (insert.z1[0][1], insert.z2[0][1], bpB, bpA, dryR);
                const double pk = scPeak >= 0.0 ? scPeak : std::max (std::fabs (bl), std::fabs (br));
                const double db = pk > 1e-7 ? 20.0 * std::log10 (pk) : -140.0;
                const double over = db - threshold;
                const double targetDb = over > 0.0 ? -std::min (rangeDb, over) : 0.0;
                const double coeff = targetDb < insert.env ? attackCoeff : releaseCoeff;
                insert.env += (targetDb - insert.env) * coeff;
                const double g = gainFromDb (insert.env);
                left[i] = dryL + bl * (g - 1.0);
                right[i] = dryR + br * (g - 1.0);
            }
        }
        else if (insert.type == 18)
        {
            const double lowDb = insert.p0, midDb = insert.p1, highDb = insert.p2;
            const int taps = 255;
            if (std::fabs (insert.firLow - lowDb) > 1e-9 || std::fabs (insert.firMid - midDb) > 1e-9
                || std::fabs (insert.firHigh - highDb) > 1e-9 || static_cast<int> (insert.firKernel.size()) != taps)
            {
                insert.firKernel = designLinearPhaseKernel (lowDb, midDb, highDb, sampleRate, taps);
                insert.firHistL.assign (static_cast<size_t> (taps), 0.0);
                insert.firHistR.assign (static_cast<size_t> (taps), 0.0);
                insert.firPos = 0;
                insert.firLow = lowDb; insert.firMid = midDb; insert.firHigh = highDb;
            }
            const double* k = insert.firKernel.data();
            int pos = insert.firPos;
            for (int i = 0; i < numFrames; ++i)
            {
                insert.firHistL[static_cast<size_t> (pos)] = left[i];
                insert.firHistR[static_cast<size_t> (pos)] = right[i];
                double accL = 0.0, accR = 0.0;
                int idx = pos;
                for (int t = 0; t < taps; ++t)
                {
                    accL += insert.firHistL[static_cast<size_t> (idx)] * k[t];
                    accR += insert.firHistR[static_cast<size_t> (idx)] * k[t];
                    if (--idx < 0) idx = taps - 1;
                }
                left[i] = accL;
                right[i] = accR;
                if (++pos >= taps) pos = 0;
            }
            insert.firPos = pos;
        }
        else if (insert.type == 19)
        {
            const double decay = std::max (0.0, std::min (1.0, insert.p0));
            const double tone = std::max (0.0, std::min (1.0, insert.p1));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            const double fb = 0.4 + 0.52 * decay;
            const double damp = 0.75 - 0.7 * tone;
            const double apG = 0.6;
            const int size = std::max (256, static_cast<int> (std::lround (sampleRate * 0.05)));
            if (insert.springSize != size)
            {
                insert.springL.assign (static_cast<size_t> (size), 0.0);
                insert.springR.assign (static_cast<size_t> (size), 0.0);
                insert.springPos = 0;
                insert.springSize = size;
                static const double apMs[4] = { 5.1, 7.3, 9.7, 12.1 };
                for (int k = 0; k < 4; ++k)
                {
                    const int len = std::max (8, static_cast<int> (std::lround ((apMs[k] / 1000.0) * sampleRate)));
                    insert.springApLen[k] = len;
                    insert.springApL[k].assign (static_cast<size_t> (len), 0.0);
                    insert.springApR[k].assign (static_cast<size_t> (len), 0.0);
                    insert.springApPosL[k] = 0;
                    insert.springApPosR[k] = 0;
                }
            }
            int pos = insert.springPos;
            for (int i = 0; i < numFrames; ++i)
            {
                const double dryL = left[i], dryR = right[i];
                double inL = dryL, inR = dryR;
                for (int k = 0; k < 4; ++k)
                {
                    const int len = insert.springApLen[k];
                    auto& apL = insert.springApL[k];
                    auto& apR = insert.springApR[k];
                    const int pL = insert.springApPosL[k];
                    const double readL = apL[static_cast<size_t> ((pL + 1) % len)];
                    const double outL = -apG * inL + readL;
                    apL[static_cast<size_t> (pL)] = inL + apG * outL;
                    insert.springApPosL[k] = (pL + 1) % len;
                    inL = outL;
                    const int pR = insert.springApPosR[k];
                    const double readR = apR[static_cast<size_t> ((pR + 1) % len)];
                    const double outR = -apG * inR + readR;
                    apR[static_cast<size_t> (pR)] = inR + apG * outR;
                    insert.springApPosR[k] = (pR + 1) % len;
                    inR = outR;
                }
                const double rawL = insert.springL[static_cast<size_t> (pos)];
                const double rawR = insert.springR[static_cast<size_t> (pos)];
                insert.springLpL = rawL * (1.0 - damp) + insert.springLpL * damp;
                insert.springLpR = rawR * (1.0 - damp) + insert.springLpR * damp;
                insert.springL[static_cast<size_t> (pos)] = inL + insert.springLpL * fb;
                insert.springR[static_cast<size_t> (pos)] = inR + insert.springLpR * fb;
                if (++pos >= size) pos = 0;
                left[i] = dryL * (1.0 - mix) + insert.springLpL * mix;
                right[i] = dryR * (1.0 - mix) + insert.springLpR * mix;
            }
            insert.springPos = pos;
        }
        else if (insert.type == 20 || insert.type == 21)
        {
            // Analog compressors: opto (20) program-dependent release vs FET (21) fast/hard
            const bool isFet = insert.type == 21;
            const double threshold = insert.p0;
            const double ratio = std::max (1.0, std::min (20.0, insert.p1));
            const double makeup = gainFromDb (insert.p2);
            const double defaultAttack = isFet ? 1.0 : 10.0;
            const double attackMs = std::max (isFet ? 0.05 : 0.1, std::min (isFet ? 50.0 : 200.0, insert.p3 > 0.0 ? insert.p3 : defaultAttack));
            const double attackCoeff = 1.0 - std::exp (-1.0 / ((attackMs / 1000.0) * sampleRate));
            const double fetRelease = 1.0 - std::exp (-1.0 / (0.08 * sampleRate));
            const double slope = 1.0 / ratio - 1.0;
            const double knee = isFet ? 3.0 : 6.0;
            const double satK = isFet ? 1.6 : 1.1;
            for (int i = 0; i < numFrames; ++i)
            {
                const double peak = scPeak >= 0.0 ? scPeak : std::max (std::fabs (left[i]), std::fabs (right[i]));
                const double db = peak > 1e-7 ? 20.0 * std::log10 (peak) : -140.0;
                const double over = db - threshold;
                double targetDb;
                if (over <= -knee / 2.0) targetDb = 0.0;
                else if (over >= knee / 2.0) targetDb = over * slope;
                else targetDb = (slope * (over + knee / 2.0) * (over + knee / 2.0)) / (2.0 * knee);
                if (isFet)
                {
                    const double coeff = targetDb < insert.env ? attackCoeff : fetRelease;
                    insert.env += (targetDb - insert.env) * coeff;
                }
                else if (targetDb < insert.env)
                {
                    insert.env += (targetDb - insert.env) * attackCoeff;
                }
                else
                {
                    const double releaseMs = 120.0 + 380.0 * std::min (1.0, -insert.env / 12.0);
                    const double releaseCoeff = 1.0 - std::exp (-1.0 / ((releaseMs / 1000.0) * sampleRate));
                    insert.env += (targetDb - insert.env) * releaseCoeff;
                }
                const double g = gainFromDb (insert.env) * makeup;
                left[i] = std::tanh (satK * left[i] * g) / satK;
                right[i] = std::tanh (satK * right[i] * g) / satK;
            }
        }
        else if (insert.type == 22)
        {
            // Analog vintage tube EQ: RBJ curves + drive saturation
            const double lowDb = insert.p0, midDb = insert.p1, highDb = insert.p2;
            const double drive = std::max (0.0, std::min (1.0, insert.p3));
            const BiquadCoeffs stages[3] = {
                lowShelf (180.0, lowDb, sampleRate),
                peaking (1000.0, midDb, 0.9, sampleRate),
                highShelf (6500.0, highDb, sampleRate),
            };
            const double k = 1.0 + 2.0 * drive;
            const bool saturate = drive > 0.0001;
            for (int channel = 0; channel < 2; ++channel)
            {
                double* data = channel == 0 ? left : right;
                for (int stage = 0; stage < 3; ++stage)
                {
                    double b[3] = { stages[stage].b0, stages[stage].b1, stages[stage].b2 };
                    double a[2] = { stages[stage].a1, stages[stage].a2 };
                    for (int i = 0; i < numFrames; ++i)
                        data[i] = biquadProcess (insert.z1[stage][channel], insert.z2[stage][channel], b, a, data[i]);
                }
                if (saturate)
                {
                    for (int i = 0; i < numFrames; ++i)
                        data[i] = std::tanh (k * data[i]) / k;
                }
            }
        }
        else if (insert.type == 23)
        {
            // Analog tape delay: wow & flutter, saturation and HF loss in the loop
            const double timeMs = std::max (1.0, std::min (2000.0, insert.p0));
            const double feedback = std::max (0.0, std::min (0.95, insert.p1));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            const double wow = std::max (0.0, std::min (1.0, insert.p3));
            const double base = (timeMs / 1000.0) * sampleRate;
            const double lpA = std::exp (-2.0 * kPiMixer * 4500.0 / sampleRate);
            const int size = static_cast<int> (sampleRate * 2.1) + 8;
            if (static_cast<int> (insert.delayInL.size()) != size)
            {
                insert.delayInL.assign (static_cast<size_t> (size), 0.0);
                insert.delayInR.assign (static_cast<size_t> (size), 0.0);
                insert.delayInPos = 0;
            }
            const double lfoInc = 2.0 * kPiMixer * 0.5 / sampleRate;
            const double flInc = 2.0 * kPiMixer * 6.3 / sampleRate;
            for (int i = 0; i < numFrames; ++i)
            {
                insert.lfoPhase += lfoInc;
                if (insert.lfoPhase > 2.0 * kPiMixer) insert.lfoPhase -= 2.0 * kPiMixer;
                insert.flutterPhase += flInc;
                if (insert.flutterPhase > 2.0 * kPiMixer) insert.flutterPhase -= 2.0 * kPiMixer;
                const double wob = wow * (0.004 * std::sin (insert.lfoPhase) + 0.0015 * std::sin (insert.flutterPhase));
                const double d = std::max (1.0, base * (1.0 + wob));
                double readF = static_cast<double> (insert.delayInPos) - d + size;
                while (readF < 0.0) readF += size;
                const int i0 = static_cast<int> (readF) % size;
                const double frac = readF - std::floor (readF);
                const int i1 = (i0 + 1) % size;
                const double wetL = insert.delayInL[static_cast<size_t> (i0)] * (1.0 - frac) + insert.delayInL[static_cast<size_t> (i1)] * frac;
                const double wetR = insert.delayInR[static_cast<size_t> (i0)] * (1.0 - frac) + insert.delayInR[static_cast<size_t> (i1)] * frac;
                const double dryL = left[i], dryR = right[i];
                insert.delayLpL = wetL * (1.0 - lpA) + insert.delayLpL * lpA;
                insert.delayLpR = wetR * (1.0 - lpA) + insert.delayLpR * lpA;
                insert.delayInL[static_cast<size_t> (insert.delayInPos)] = dryL + (std::tanh (1.3 * insert.delayLpL) / 1.3) * feedback;
                insert.delayInR[static_cast<size_t> (insert.delayInPos)] = dryR + (std::tanh (1.3 * insert.delayLpR) / 1.3) * feedback;
                insert.delayInPos = (insert.delayInPos + 1) % size;
                left[i] = dryL * (1.0 - mix) + wetL * mix;
                right[i] = dryR * (1.0 - mix) + wetR * mix;
            }
        }
        else if (insert.type == 24)
        {
            // Analog BBD chorus ensemble: three modulated taps, band-limited, saturated
            const double rate = std::max (0.05, std::min (6.0, insert.p0 > 0.0 ? insert.p0 : 0.8));
            const double depthMs = std::max (0.0, std::min (8.0, insert.p1));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            const int size = static_cast<int> (std::ceil ((26.0 / 1000.0) * sampleRate)) + 8;
            if (static_cast<int> (insert.modBufL.size()) != size)
            {
                insert.modBufL.assign (static_cast<size_t> (size), 0.0);
                insert.modBufR.assign (static_cast<size_t> (size), 0.0);
                insert.modPos = 0;
                insert.lfoPhase = 0.0;
            }
            const BiquadCoeffs hpC = highpass (90.0, 0.7071, sampleRate);
            const BiquadCoeffs lpC = lowpass (5500.0, 0.7071, sampleRate);
            const double hpB[3] = { hpC.b0, hpC.b1, hpC.b2 };
            const double hpA[2] = { hpC.a1, hpC.a2 };
            const double lpB[3] = { lpC.b0, lpC.b1, lpC.b2 };
            const double lpA[2] = { lpC.a1, lpC.a2 };
            const double lfoInc = 2.0 * kPiMixer * rate / sampleRate;
            const double baseMs[3] = { 8.0, 11.5, 15.0 };
            const double phases[3] = { 0.0, 2.0 * kPiMixer / 3.0, 4.0 * kPiMixer / 3.0 };
            for (int i = 0; i < numFrames; ++i)
            {
                insert.lfoPhase += lfoInc;
                if (insert.lfoPhase > 2.0 * kPiMixer) insert.lfoPhase -= 2.0 * kPiMixer;
                const double dryL = left[i], dryR = right[i];
                insert.modBufL[static_cast<size_t> (insert.modPos)] = dryL;
                insert.modBufR[static_cast<size_t> (insert.modPos)] = dryR;
                double wetL = 0.0, wetR = 0.0;
                for (int t = 0; t < 3; ++t)
                {
                    const double ph = insert.lfoPhase + phases[t];
                    const double msL = baseMs[t] + depthMs * (0.5 + 0.5 * std::sin (ph));
                    const double msR = baseMs[t] + depthMs * (0.5 + 0.5 * std::sin (ph + kPiMixer));
                    int rL = insert.modPos - static_cast<int> (std::lround ((msL / 1000.0) * sampleRate));
                    int rR = insert.modPos - static_cast<int> (std::lround ((msR / 1000.0) * sampleRate));
                    if (rL < 0) rL += size;
                    if (rR < 0) rR += size;
                    wetL += insert.modBufL[static_cast<size_t> (rL)];
                    wetR += insert.modBufR[static_cast<size_t> (rR)];
                }
                wetL /= 3.0;
                wetR /= 3.0;
                wetL = biquadProcess (insert.z1[0][0], insert.z2[0][0], hpB, hpA, wetL);
                wetR = biquadProcess (insert.z1[0][1], insert.z2[0][1], hpB, hpA, wetR);
                wetL = biquadProcess (insert.z1[1][0], insert.z2[1][0], lpB, lpA, wetL);
                wetR = biquadProcess (insert.z1[1][1], insert.z2[1][1], lpB, lpA, wetR);
                wetL = std::tanh (1.2 * wetL) / 1.2;
                wetR = std::tanh (1.2 * wetR) / 1.2;
                left[i] = dryL * (1.0 - mix) + wetL * mix;
                right[i] = dryR * (1.0 - mix) + wetR * mix;
                insert.modPos = (insert.modPos + 1) % size;
            }
        }
        else if (insert.type == 25)
        {
            // Analog tube overdrive: asymmetric soft clipping + tone + level
            const double driveDb = std::max (0.0, std::min (36.0, insert.p0));
            const double tone = std::max (0.0, std::min (1.0, insert.p1));
            const double level = std::max (0.0, std::min (1.0, insert.p2));
            const double mix = std::max (0.0, std::min (1.0, insert.p3));
            const double gain = gainFromDb (driveDb);
            const double outGain = 0.2 + 1.3 * level;
            const double cutoff = 800.0 * std::pow (2.0, tone * 4.3);
            const double a = std::exp (-2.0 * kPiMixer * cutoff / sampleRate);
            for (int i = 0; i < numFrames; ++i)
            {
                const double dryL = left[i], dryR = right[i];
                const double uL = dryL * gain;
                const double uR = dryR * gain;
                const double cL = uL >= 0.0 ? std::tanh (uL) : std::tanh (uL * 1.3) / 1.3;
                const double cR = uR >= 0.0 ? std::tanh (uR) : std::tanh (uR * 1.3) / 1.3;
                insert.toneLpL = cL * (1.0 - a) + insert.toneLpL * a;
                insert.toneLpR = cR * (1.0 - a) + insert.toneLpR * a;
                left[i] = dryL * (1.0 - mix) + insert.toneLpL * outGain * mix;
                right[i] = dryR * (1.0 - mix) + insert.toneLpR * outGain * mix;
            }
        }
        else if (insert.type == 26)
        {
            // Digital algorithmic reverb: FDN with pre-delay
            const double size = std::max (0.0, std::min (1.0, insert.p0));
            const double damp = std::max (0.0, std::min (1.0, insert.p1));
            const double mix = std::max (0.0, std::min (1.0, insert.p2));
            const double preMs = std::max (0.0, std::min (200.0, insert.p3));
            static const int bases[4] = { 1733, 2063, 2477, 2903 };
            const int sizeKey = static_cast<int> (std::lround (size * 1000.0));
            if (insert.plateSize != sizeKey)
            {
                const double scale = 0.55 + size * 0.9;
                for (int k = 0; k < 4; ++k)
                {
                    const int lenL = std::max (8, static_cast<int> (std::lround ((bases[k] * scale * sampleRate) / 48000.0)));
                    const int lenR = std::max (8, static_cast<int> (std::lround (lenL * 1.03)));
                    if (static_cast<int> (insert.plateL[k].size()) < lenL || static_cast<int> (insert.plateR[k].size()) < lenR)
                    {
                        insert.plateL[k].assign (static_cast<size_t> (lenL), 0.0);
                        insert.plateR[k].assign (static_cast<size_t> (lenR), 0.0);
                        insert.platePosL[k] = 0;
                        insert.platePosR[k] = 0;
                    }
                    insert.plateLenL[k] = lenL;
                    insert.plateLenR[k] = lenR;
                }
                insert.plateSize = sizeKey;
            }
            const int preSize = static_cast<int> (sampleRate * 0.25) + 4;
            if (static_cast<int> (insert.preDelayL.size()) != preSize)
            {
                insert.preDelayL.assign (static_cast<size_t> (preSize), 0.0);
                insert.preDelayR.assign (static_cast<size_t> (preSize), 0.0);
                insert.preDelayPos = 0;
            }
            const int preSamples = std::max (1, static_cast<int> (std::lround ((preMs / 1000.0) * sampleRate)));
            const double fb = 0.84 + 0.1 * size;
            const double dampCoeff = damp * 0.88;
            for (int i = 0; i < numFrames; ++i)
            {
                const double dryL = left[i], dryR = right[i];
                int readPre = insert.preDelayPos - preSamples;
                if (readPre < 0) readPre += preSize;
                const double preL = insert.preDelayL[static_cast<size_t> (readPre)];
                const double preR = insert.preDelayR[static_cast<size_t> (readPre)];
                insert.preDelayL[static_cast<size_t> (insert.preDelayPos)] = dryL;
                insert.preDelayR[static_cast<size_t> (insert.preDelayPos)] = dryR;
                insert.preDelayPos = (insert.preDelayPos + 1) % preSize;
                double aL[4], aR[4];
                for (int k = 0; k < 4; ++k)
                {
                    const double rawL = insert.plateL[k][static_cast<size_t> (insert.platePosL[k])];
                    const double rawR = insert.plateR[k][static_cast<size_t> (insert.platePosR[k])];
                    insert.plateLpL[k] = rawL * (1.0 - dampCoeff) + insert.plateLpL[k] * dampCoeff;
                    insert.plateLpR[k] = rawR * (1.0 - dampCoeff) + insert.plateLpR[k] * dampCoeff;
                    aL[k] = insert.plateLpL[k];
                    aR[k] = insert.plateLpR[k];
                }
                const double hL[4] = {
                    0.5 * (aL[0] + aL[1] + aL[2] + aL[3]),
                    0.5 * (aL[0] - aL[1] + aL[2] - aL[3]),
                    0.5 * (aL[0] + aL[1] - aL[2] - aL[3]),
                    0.5 * (aL[0] - aL[1] - aL[2] + aL[3]),
                };
                const double hR[4] = {
                    0.5 * (aR[0] + aR[1] + aR[2] + aR[3]),
                    0.5 * (aR[0] - aR[1] + aR[2] - aR[3]),
                    0.5 * (aR[0] + aR[1] - aR[2] - aR[3]),
                    0.5 * (aR[0] - aR[1] - aR[2] + aR[3]),
                };
                for (int k = 0; k < 4; ++k)
                {
                    const int pL = insert.platePosL[k];
                    const int pR = insert.platePosR[k];
                    insert.plateL[k][static_cast<size_t> (pL)] = preL * 0.35 + hL[k] * fb;
                    insert.plateR[k][static_cast<size_t> (pR)] = preR * 0.35 + hR[k] * fb;
                    insert.platePosL[k] = (pL + 1) % insert.plateLenL[k];
                    insert.platePosR[k] = (pR + 1) % insert.plateLenR[k];
                }
                const double wetL = 0.25 * (aL[0] + aL[1] + aL[2] + aL[3]);
                const double wetR = 0.25 * (aR[0] + aR[1] + aR[2] + aR[3]);
                left[i] = dryL * (1.0 - mix) + wetL * mix;
                right[i] = dryR * (1.0 - mix) + wetR * mix;
            }
        }
        // Sidechain on every plugin: dynamics use the key as their detector;
        // all remaining effects duck smoothly to the sidechain signal.
        const bool detectorType = insert.type == 1 || insert.type == 3 || insert.type == 10 || insert.type == 11
            || insert.type == 12 || insert.type == 13 || insert.type == 17 || insert.type == 20 || insert.type == 21;
        if (scPeak >= 0.0 && ! detectorType)
        {
            const double target = 1.0 / (1.0 + 2.5 * scPeak);
            const double coeff = target < insert.scEnv ? 0.45 : 0.08;
            insert.scEnv += (target - insert.scEnv) * coeff;
            for (int i = 0; i < numFrames; ++i)
            {
                left[i] *= insert.scEnv;
                right[i] *= insert.scEnv;
            }
        }
    }
}

void RealtimeMixer::processBlock (std::int64_t startSample, int numFrames, float* outLeft, float* outRight)
{
    if (numFrames <= 0 || outLeft == nullptr || outRight == nullptr)
        return;

    if (static_cast<int> (trackLeft.size()) < numFrames)
    {
        trackLeft.assign (static_cast<size_t> (numFrames), 0.0);
        trackRight.assign (static_cast<size_t> (numFrames), 0.0);
    }
    if (static_cast<int> (plugLeft.size()) < numFrames)
    {
        plugLeft.assign (static_cast<size_t> (numFrames), 0.0f);
        plugRight.assign (static_cast<size_t> (numFrames), 0.0f);
    }

    for (int i = 0; i < numFrames; ++i)
    {
        outLeft[i] = 0.0f;
        outRight[i] = 0.0f;
    }

    auto renderTrack = [&] (size_t ti)
    {
        Track& track = tracks[ti];
        if (track.isVca)
            return;
        const bool audible = ! track.mute && (! anySolo || track.solo);
        if (! audible)
            return;

        double* left = trackLeft.data();
        double* right = trackRight.data();
        std::fill (left, left + numFrames, 0.0);
        std::fill (right, right + numFrames, 0.0);

        if (track.isBusLike)
        {
            if (static_cast<int> (track.busL.size()) < numFrames)
            {
                track.busL.assign (static_cast<size_t> (numFrames), 0.0);
                track.busR.assign (static_cast<size_t> (numFrames), 0.0);
            }
            for (int i = 0; i < numFrames; ++i)
            {
                left[i] = track.busL[static_cast<size_t> (i)];
                right[i] = track.busR[static_cast<size_t> (i)];
                track.busL[static_cast<size_t> (i)] = 0.0;
                track.busR[static_cast<size_t> (i)] = 0.0;
            }
        }
        else
        {
        for (const auto& clip : track.clips)
        {
            const std::int64_t from = std::max<std::int64_t> (startSample, clip.startSample);
            const std::int64_t to = std::min<std::int64_t> (startSample + numFrames, clip.startSample + clip.lengthSamples);
            if (to > from)
                renderClip (track, clip, from, to, startSample, left, right);
        }

        if (track.isInstrument)
        {
            for (const auto& note : track.notes)
            {
                const std::int64_t from = std::max<std::int64_t> (startSample, note.startSample);
                const std::int64_t to = std::min<std::int64_t> (startSample + numFrames, note.endSample);
                if (to > from)
                    renderNote (track, note, from, to, startSample, left, right);
            }

            const auto live = liveNotes.find (track.id);
            if (live != liveNotes.end())
            {
                for (const auto& note : live->second)
                {
                    const std::int64_t noteEnd = note.endSample >= 0 ? note.endSample : note.startSample + static_cast<std::int64_t> (sampleRate * 30.0);
                    const std::int64_t from = std::max<std::int64_t> (startSample, note.startSample);
                    const std::int64_t to = std::min<std::int64_t> (startSample + numFrames, noteEnd);
                    if (to <= from)
                        continue;
                    Note rendered;
                    rendered.pitch = note.pitch;
                    rendered.velocity = note.velocity;
                    rendered.startSample = note.startSample;
                    rendered.endSample = noteEnd;
                    renderNote (track, rendered, from, to, startSample, left, right);
                }
            }
        }
        }

        // channel input stage: input gain (de-zippered), polarity, high-pass filter
        {
            const double inCoef = 1.0 - std::exp (-1.0 / (0.005 * sampleRate));
            if (track.smoothInGain < 0.0)
                track.smoothInGain = track.inputGain;
            const double polarity = track.phaseInvert ? -1.0 : 1.0;
            if (track.hpfHz > 0.0 && track.hpfHz < sampleRate * 0.45)
            {
                if (std::fabs (track.hpfApplied - track.hpfHz) > 1e-6)
                {
                    const BiquadCoeffs c = highpass (track.hpfHz, 0.70710678, sampleRate);
                    track.hpB0 = c.b0; track.hpB1 = c.b1; track.hpB2 = c.b2;
                    track.hpA1 = c.a1; track.hpA2 = c.a2;
                    track.hpfApplied = track.hpfHz;
                }
                const double b[3] = { track.hpB0, track.hpB1, track.hpB2 };
                const double a[2] = { track.hpA1, track.hpA2 };
                for (int i = 0; i < numFrames; ++i)
                {
                    track.smoothInGain += (track.inputGain - track.smoothInGain) * inCoef;
                    const double g = track.smoothInGain * polarity;
                    left[i] = biquadProcess (track.hpZ1L, track.hpZ2L, b, a, left[i] * g);
                    right[i] = biquadProcess (track.hpZ1R, track.hpZ2R, b, a, right[i] * g);
                }
            }
            else
            {
                for (int i = 0; i < numFrames; ++i)
                {
                    track.smoothInGain += (track.inputGain - track.smoothInGain) * inCoef;
                    const double g = track.smoothInGain * polarity;
                    left[i] *= g;
                    right[i] *= g;
                }
                track.hpZ1L = track.hpZ2L = track.hpZ1R = track.hpZ2R = 0.0;
                track.hpfApplied = -1.0;
            }
        }

        track.sidechainKey = track.sidechainIndex >= 0 ? tracks[static_cast<size_t> (track.sidechainIndex)].lastPeak : -1.0;
        processInserts (track, left, right, numFrames, static_cast<double> (startSample) * ticksPerSample);

        if (trackProcessor)
        {
            for (int i = 0; i < numFrames; ++i)
            {
                plugLeft[static_cast<size_t> (i)] = static_cast<float> (left[i]);
                plugRight[static_cast<size_t> (i)] = static_cast<float> (right[i]);
            }
            trackProcessor (static_cast<int> (ti), plugLeft.data(), plugRight.data(), numFrames);
            for (int i = 0; i < numFrames; ++i)
            {
                left[i] = plugLeft[static_cast<size_t> (i)];
                right[i] = plugRight[static_cast<size_t> (i)];
            }
        }

        const double tickStart = static_cast<double> (startSample) * ticksPerSample;
        const double tickEnd = static_cast<double> (startSample + numFrames) * ticksPerSample;
        const double volStartDb = track.volAuto ? automationAt (track.volPoints, tickStart) : track.volumeDb;
        const double volEndDb = track.volAuto ? automationAt (track.volPoints, tickEnd) : track.volumeDb;
        const double panStart = track.panAuto ? automationAt (track.panPoints, tickStart) : track.pan;
        const double panEnd = track.panAuto ? automationAt (track.panPoints, tickEnd) : track.pan;
        const double gStart = gainFromDb (volStartDb) * track.vcaGain;
        const double gEnd = gainFromDb (volEndDb) * track.vcaGain;
        const double l0 = panSide (panStart, false), r0 = panSide (panStart, true);
        const double l1 = panSide (panEnd, false), r1 = panSide (panEnd, true);
        const double inv = 1.0 / static_cast<double> (numFrames);
        const double smoothCoef = 1.0 - std::exp (-1.0 / (0.005 * sampleRate));
        if (track.smoothGain < 0.0)
        {
            track.smoothGain = gStart;
            track.smoothPanL = l0;
            track.smoothPanR = r0;
        }

        for (int i = 0; i < numFrames; ++i)
        {
            const double t = static_cast<double> (i) * inv;
            const double targetG = gStart + (gEnd - gStart) * t;
            const double targetL = l0 + (l1 - l0) * t;
            const double targetR = r0 + (r1 - r0) * t;
            track.smoothGain += (targetG - track.smoothGain) * smoothCoef;
            track.smoothPanL += (targetL - track.smoothPanL) * smoothCoef;
            track.smoothPanR += (targetR - track.smoothPanR) * smoothCoef;
            left[i] *= track.smoothPanL * track.smoothGain;
            right[i] *= track.smoothPanR * track.smoothGain;
        }

        applyDelay (track, left, numFrames, false);
        applyDelay (track, right, numFrames, true);

        if (track.trackDelayMs > 0.0)
        {
            const int d = std::max (1, static_cast<int> (std::lround ((track.trackDelayMs / 1000.0) * sampleRate)));
            if (static_cast<int> (track.trackDelayL.size()) != d)
            {
                track.trackDelayL.assign (static_cast<size_t> (d), 0.0);
                track.trackDelayR.assign (static_cast<size_t> (d), 0.0);
                track.trackDelayPos = 0;
            }
            for (int i = 0; i < numFrames; ++i)
            {
                const int read = track.trackDelayPos;
                const double dl = track.trackDelayL[static_cast<size_t> (read)];
                const double dr = track.trackDelayR[static_cast<size_t> (read)];
                track.trackDelayL[static_cast<size_t> (read)] = left[i];
                track.trackDelayR[static_cast<size_t> (read)] = right[i];
                track.trackDelayPos = (read + 1) % d;
                left[i] = dl;
                right[i] = dr;
            }
        }

        float peak = 0.0f;
        Track* busTarget = nullptr;
        if (! track.busId.empty())
        {
            for (auto& other : tracks)
                if (other.id == track.busId && other.isBusLike && &other != &track)
                    busTarget = &other;
        }
        if (busTarget != nullptr)
        {
            if (static_cast<int> (busTarget->busL.size()) < numFrames)
            {
                busTarget->busL.assign (static_cast<size_t> (numFrames), 0.0);
                busTarget->busR.assign (static_cast<size_t> (numFrames), 0.0);
            }
            for (int i = 0; i < numFrames; ++i)
            {
                busTarget->busL[static_cast<size_t> (i)] += left[i];
                busTarget->busR[static_cast<size_t> (i)] += right[i];
                const float a = static_cast<float> (std::fabs (left[i]));
                const float b = static_cast<float> (std::fabs (right[i]));
                if (a > peak) peak = a;
                if (b > peak) peak = b;
            }
        }
        else
        {
            for (int i = 0; i < numFrames; ++i)
            {
                outLeft[i] += static_cast<float> (left[i]);
                outRight[i] += static_cast<float> (right[i]);
                const float a = static_cast<float> (std::fabs (left[i]));
                const float b = static_cast<float> (std::fabs (right[i]));
                if (a > peak) peak = a;
                if (b > peak) peak = b;
            }
        }
        track.lastPeak = peak;
        if (peak > trackPeaks[ti])
            trackPeaks[ti] = peak;
    };

    for (size_t ti = 0; ti < tracks.size(); ++ti)
        if (! tracks[ti].isBusLike && ! tracks[ti].isVca)
            renderTrack (ti);
    for (size_t ti = 0; ti < tracks.size(); ++ti)
        if (tracks[ti].isBusLike && ! tracks[ti].isVca)
            renderTrack (ti);

    const double masterCoef = 1.0 - std::exp (-1.0 / (0.005 * sampleRate));
    if (smoothMaster < 0.0)
        smoothMaster = masterVolume;
    float pkL = 0.0f, pkR = 0.0f;
    for (int i = 0; i < numFrames; ++i)
    {
        smoothMaster += (masterVolume - smoothMaster) * masterCoef;
        const float l = static_cast<float> (outLeft[i] * smoothMaster);
        const float r = static_cast<float> (outRight[i] * smoothMaster);
        outLeft[i] = l;
        outRight[i] = r;
        pkL = std::max (pkL, std::fabs (l));
        pkR = std::max (pkR, std::fabs (r));
    }
    if (pkL > masterPeakL) masterPeakL = pkL;
    if (pkR > masterPeakR) masterPeakR = pkR;

    meter.process (outLeft, outRight, numFrames);
}

//==============================================================================
void RealtimeMixer::noteOn (const std::string& trackId, int pitch, double velocity, std::int64_t pos)
{
    LiveNote note;
    note.pitch = pitch;
    note.velocity = velocity;
    note.startSample = pos;
    note.endSample = -1;
    liveNotes[trackId].push_back (note);
}

void RealtimeMixer::noteOff (const std::string& trackId, int pitch, std::int64_t pos)
{
    const auto it = liveNotes.find (trackId);
    if (it == liveNotes.end())
        return;
    auto& notes = it->second;
    for (auto n = notes.rbegin(); n != notes.rend(); ++n)
    {
        if (n->pitch == pitch && n->endSample < 0)
        {
            n->endSample = std::max (n->startSample + 1, pos);
            return;
        }
    }
}

void RealtimeMixer::clearLiveNotes()
{
    liveNotes.clear();
}

void RealtimeMixer::applyLive (const std::string& trackId, const LivePatch& patch)
{
    for (auto& track : tracks)
    {
        if (track.id != trackId)
            continue;
        if (patch.hasVolume) track.volumeDb = patch.volumeDb;
        if (patch.hasPan) track.pan = patch.pan;
        if (patch.hasInputGain) track.inputGain = gainFromDb (patch.inputGainDb);
        if (patch.hasPhase) track.phaseInvert = patch.phaseInvert;
        if (patch.hasHpf) track.hpfHz = std::max (0.0, patch.hpfHz);
        if (patch.hasMute) track.mute = patch.mute;
        if (patch.hasSolo)
        {
            track.solo = patch.solo;
            anySolo = false;
            for (const auto& other : tracks)
                anySolo = anySolo || other.solo;
        }
        return;
    }
}

std::vector<float> RealtimeMixer::takeTrackPeaks()
{
    std::vector<float> peaks = trackPeaks;
    std::fill (trackPeaks.begin(), trackPeaks.end(), 0.0f);
    return peaks;
}

float RealtimeMixer::takeMasterPeakL()
{
    const float value = masterPeakL;
    masterPeakL = 0.0f;
    return value;
}

float RealtimeMixer::takeMasterPeakR()
{
    const float value = masterPeakR;
    masterPeakR = 0.0f;
    return value;
}
} // namespace tune
