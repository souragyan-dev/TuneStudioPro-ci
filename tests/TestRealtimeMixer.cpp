#include <algorithm>
#include <cmath>
#include <vector>

#include "TestHarness.h"

#include "tune/audio/RealtimeMixer.h"

using namespace tune;

namespace
{
AudioBuffer makeConst (int channels, int samples, float value)
{
    AudioBuffer buffer (channels, samples);
    for (int c = 0; c < channels; ++c)
        for (int i = 0; i < samples; ++i)
            buffer.channel (c)[i] = value;
    return buffer;
}

Project makePlaybackProject (double bpm = 120.0)
{
    Project project;
    project.sampleRate = 48000.0;
    project.tempo.bpm = bpm;
    return project;
}

constexpr double kCenter = 0.7071067811865476;
} // namespace

TEST (realtime_mixer_clip_start_and_gain)
{
    Project project = makePlaybackProject();
    Track track;
    track.name = "Tone";
    Clip clip;
    clip.source = "dc";
    clip.startTicks = 4 * static_cast<Tick> (kTicksPerQuarter); // 2 s
    clip.lengthTicks = 2 * static_cast<Tick> (kTicksPerQuarter); // 1 s
    track.clips.push_back (clip);
    project.tracks.push_back (track);

    RealtimeMixer mixer;
    mixer.prepare (project.sampleRate);
    mixer.setSource ("dc", std::make_shared<const AudioBuffer> (makeConst (1, 48000, 0.5f)));
    mixer.setProject (project);

    const int block = 512;
    const int total = 144000;
    std::vector<float> left (static_cast<size_t> (total), 0.0f), right (static_cast<size_t> (total), 0.0f);
    for (int pos = 0; pos < total; pos += block)
    {
        const int n = std::min (block, total - pos);
        mixer.processBlock (pos, n, left.data() + pos, right.data() + pos);
    }

    CHECK_NEAR (left[95999], 0.0, 1e-6);
    CHECK_NEAR (left[96000], 0.5 * kCenter, 1e-4);
    CHECK_NEAR (left[143999], 0.5 * kCenter, 1e-4);
    CHECK_NEAR (right[96000], left[96000], 1e-5);
}

TEST (realtime_mixer_synth_notes_and_pan)
{
    Project project = makePlaybackProject();
    Track track;
    track.kind = TrackKind::Instrument;
    track.pan = -1.0;
    Note note;
    note.pitch = 69;             // A4 = 440 Hz
    note.lengthTicks = static_cast<Tick> (kTicksPerQuarter);
    note.velocity = 1.0;
    track.notes.push_back (note);
    track.instrument.level = 0.5;
    project.tracks.push_back (track);

    RealtimeMixer mixer;
    mixer.prepare (project.sampleRate);
    mixer.setProject (project);

    const int block = 512;
    const int total = 48000;
    std::vector<float> left (static_cast<size_t> (total), 0.0f), right (static_cast<size_t> (total), 0.0f);
    for (int pos = 0; pos < total; pos += block)
    {
        const int n = std::min (block, total - pos);
        mixer.processBlock (pos, n, left.data() + pos, right.data() + pos);
    }

    float peakLeft = 0.0f, peakRight = 0.0f;
    for (int i = 2000; i < 20000; ++i)
    {
        peakLeft = std::max (peakLeft, std::fabs (left[static_cast<size_t> (i)]));
        peakRight = std::max (peakRight, std::fabs (right[static_cast<size_t> (i)]));
    }
    CHECK (peakLeft > 0.05f);
    CHECK (peakRight < peakLeft * 0.05f); // hard left pan
}

TEST (realtime_mixer_volume_pan_and_mute)
{
    Project project = makePlaybackProject();
    Track audible;
    audible.volumeDb = -6.0;
    audible.pan = -1.0;
    Clip clip;
    clip.source = "dc";
    clip.lengthTicks = 2 * static_cast<Tick> (kTicksPerQuarter);
    audible.clips.push_back (clip);

    Track muted = audible;
    muted.mute = true;
    project.tracks = { audible, muted };

    RealtimeMixer mixer;
    mixer.prepare (project.sampleRate);
    mixer.setSource ("dc", std::make_shared<const AudioBuffer> (makeConst (1, 48000, 0.5f)));
    mixer.setProject (project);

    std::vector<float> left (256, 0.0f), right (256, 0.0f);
    mixer.processBlock (0, 256, left.data(), right.data());

    CHECK_NEAR (left[100], 0.5 * dbToGain (-6.0), 1e-4);
    CHECK_NEAR (right[100], 0.0, 1e-6);
}

TEST (realtime_mixer_automation_and_metering)
{
    Project project = makePlaybackProject();
    Track track;
    Clip clip;
    clip.source = "dc";
    clip.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
    track.clips.push_back (clip);
    track.volumeAutomation.mode = "read";
    track.volumeAutomation.points = { { 0, -60.0 }, { 4 * static_cast<Tick> (kTicksPerQuarter), 0.0 } };
    project.tracks = { track };

    RealtimeMixer mixer;
    mixer.prepare (project.sampleRate);
    mixer.setSource ("dc", std::make_shared<const AudioBuffer> (makeConst (1, 96000, 0.5f)));
    mixer.setProject (project);

    const int total = 96000;
    std::vector<float> left (static_cast<size_t> (total), 0.0f), right (static_cast<size_t> (total), 0.0f);
    const int block = 512;
    for (int pos = 0; pos < total; pos += block)
    {
        const int n = std::min (block, total - pos);
        mixer.processBlock (pos, n, left.data() + pos, right.data() + pos);
    }

    // the automation rises from silence to unity, so the end is clearly louder than the start
    const float early = std::fabs (left[2000]);
    const float late = std::fabs (left[90000]);
    CHECK (late > early * 4.0f);
    CHECK (mixer.loudness().integrated() < 0.0);
    CHECK (mixer.takeMasterPeakL() > 0.1f);
    CHECK (mixer.takeTrackPeaks().size() == 1);
}


TEST (realtime_mixer_volume_change_is_click_free)
{
    Project project = makePlaybackProject();
    Track track;
    track.name = "DC";
    Clip clip;
    clip.source = "dc";
    clip.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
    track.clips.push_back (clip);
    project.tracks.push_back (track);

    RealtimeMixer mixer;
    mixer.prepare (project.sampleRate);
    mixer.setSource ("dc", std::make_shared<const AudioBuffer> (makeConst (1, 48000, 0.5f)));
    mixer.setProject (project);

    const int block = 512;
    const int blocks = 8;
    std::vector<float> left (block * blocks, 0.0f), right (block * blocks, 0.0f);
    int pos = 0;
    for (int b = 0; b < 4; ++b, pos += block)
        mixer.processBlock (pos, block, left.data() + b * block, right.data() + b * block);
    const float before = left[3 * block + block - 1];

    LivePatch patch;
    patch.hasVolume = true;
    patch.volumeDb = -20.0;
    mixer.applyLive (track.id, patch);
    for (int b = 4; b < blocks; ++b, pos += block)
        mixer.processBlock (pos, block, left.data() + b * block, right.data() + b * block);

    float maxStep = 0.0f;
    for (int i = 1; i < block * blocks; ++i)
        maxStep = std::max (maxStep, std::fabs (left[i] - left[i - 1]));

    CHECK (before > 0.3f);
    CHECK (left[blocks * block - 1] < before * 0.4f);
    CHECK (maxStep < 0.02f);
}


TEST (realtime_mixer_input_gain_phase_and_highpass)
{
    Project project = makePlaybackProject();
    Track track;
    track.name = "Tone";
    track.inputGainDb = 6.0; // x2
    Clip clip;
    clip.source = "dc";
    clip.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
    track.clips.push_back (clip);
    project.tracks.push_back (track);

    RealtimeMixer mixer;
    mixer.prepare (project.sampleRate);
    mixer.setSource ("dc", std::make_shared<const AudioBuffer> (makeConst (1, 48000, 0.25f)));
    mixer.setProject (project);

    const int block = 512;
    const int total = 48000;
    std::vector<float> left (total, 0.0f), right (total, 0.0f);
    auto runAll = [&]
    {
        std::fill (left.begin(), left.end(), 0.0f);
        std::fill (right.begin(), right.end(), 0.0f);
        for (int pos = 0; pos < total; pos += block)
            mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
    };

    runAll();
    CHECK_NEAR (left[total - 1], 0.25 * 2.0 * kCenter, 1e-3);

    project.tracks[0].phaseInvert = true;
    mixer.setProject (project);
    runAll();
    CHECK_NEAR (left[total - 1], -0.25 * 2.0 * kCenter, 1e-3);

    Project hp = makePlaybackProject();
    Track ht;
    ht.name = "low";
    ht.hpfHz = 200.0;
    Clip hc;
    hc.source = "sine50";
    hc.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
    ht.clips.push_back (hc);
    hp.tracks.push_back (ht);

    AudioBuffer sine (1, 48000);
    for (int i = 0; i < 48000; ++i)
        sine.channel (0)[i] = 0.5f * static_cast<float> (std::sin (2.0 * 3.14159265358979323846 * 50.0 * i / 48000.0));
    mixer.setSource ("sine50", std::make_shared<const AudioBuffer> (sine));
    mixer.setProject (hp);
    runAll();

    float peak = 0.0f;
    for (int i = 24000; i < total; ++i)
        peak = std::max (peak, std::fabs (left[i]));
    CHECK (peak > 0.005f);
    CHECK (peak < 0.6f * 0.5f * kCenter);
}


TEST (realtime_mixer_tilt_gate_and_delay_inserts)
{
    // Gate: a −40 dB threshold closes on a quiet −50 dB DC signal
    Project gateProject = makePlaybackProject();
    Track gt;
    gt.name = "quiet";
    PluginSlot gateSlot;
    gateSlot.type = "gate"; gateSlot.param0 = -30.0; gateSlot.param1 = 20.0;
    gt.inserts.push_back (gateSlot);
    Clip gc; gc.source = "quiet"; gc.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
    gt.clips.push_back (gc);
    gateProject.tracks.push_back (gt);

    RealtimeMixer mixer;
    mixer.prepare (gateProject.sampleRate);
    mixer.setSource ("quiet", std::make_shared<const AudioBuffer> (makeConst (1, 24000, 0.00316f))); // −50 dB
    mixer.setProject (gateProject);

    const int block = 512;
    const int total = 24000;
    std::vector<float> left (total, 0.0f), right (total, 0.0f);
    auto runAll = [&]
    {
        std::fill (left.begin(), left.end(), 0.0f);
        std::fill (right.begin(), right.end(), 0.0f);
        for (int pos = 0; pos < total; pos += block)
            mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
    };
    runAll();
    float gateTail = 0.0f;
    for (int i = total - 2000; i < total; ++i)
        gateTail = std::max (gateTail, std::fabs (left[i]));
    CHECK (gateTail < 0.00316f * kCenter * 0.2f); // closed far below the open level

    // Tilt EQ: +12 dB tilt lifts DC, cuts 8 kHz
    Project tiltProject = makePlaybackProject();
    Track tt;
    tt.name = "tilt";
    PluginSlot tiltSlot;
    tiltSlot.type = "tilt"; tiltSlot.param0 = 12.0;
    tt.inserts.push_back (tiltSlot);
    Clip tc; tc.source = "low"; tc.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
    tt.clips.push_back (tc);
    tiltProject.tracks.push_back (tt);
    mixer.setSource ("low", std::make_shared<const AudioBuffer> (makeConst (1, 24000, 0.1f)));
    mixer.setProject (tiltProject);
    runAll();
    CHECK_NEAR (left[total - 1], 0.1 * std::pow (10.0, 12.0 / 20.0) * kCenter, 5e-3);

    // Delay: 1/2 mix at 100 ms rings after a short burst
    Project delayProject = makePlaybackProject();
    Track dt;
    dt.name = "delay";
    PluginSlot delaySlot;
    delaySlot.type = "delay"; delaySlot.param0 = 100.0; delaySlot.param1 = 0.0; delaySlot.param2 = 1.0;
    dt.inserts.push_back (delaySlot);
    Clip dc; dc.source = "burst"; dc.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
    dt.clips.push_back (dc);
    delayProject.tracks.push_back (dt);
    AudioBuffer burst (1, 48000);
    for (int i = 0; i < 4800; ++i)
        burst.channel (0)[i] = 0.25f;
    mixer.setSource ("burst", std::make_shared<const AudioBuffer> (burst));
    mixer.setProject (delayProject);
    std::vector<float> dl (48000, 0.0f), dr (48000, 0.0f);
    for (int pos = 0; pos < 48000; pos += block)
        mixer.processBlock (pos, std::min (block, 48000 - pos), dl.data() + pos, dr.data() + pos);
    CHECK (std::fabs (dl[1000]) < 1e-4f);                                  // dry burst is muted (mix 100%)
    CHECK_NEAR (dl[4800 + 200], 0.25 * kCenter, 1e-3);                      // echo arrives 100 ms later
}


TEST (realtime_mixer_distortion_and_bitcrusher_inserts)
{
    const int block = 512;
    const int total = 24000;
    std::vector<float> left (total, 0.0f), right (total, 0.0f);

    // Bit crusher: 4 bits quantizes a 0.3 DC to 0.25
    Project crushProject = makePlaybackProject();
    Track ct;
    ct.name = "drone";
    PluginSlot crushSlot;
    crushSlot.type = "bitcrusher"; crushSlot.param0 = 4.0; crushSlot.param1 = 1.0; crushSlot.param2 = 1.0;
    ct.inserts.push_back (crushSlot);
    Clip cc; cc.source = "dc"; cc.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
    ct.clips.push_back (cc);
    crushProject.tracks.push_back (ct);

    RealtimeMixer mixer;
    mixer.prepare (crushProject.sampleRate);
    mixer.setSource ("dc", std::make_shared<const AudioBuffer> (makeConst (1, 24000, 0.3f)));
    mixer.setProject (crushProject);
    for (int pos = 0; pos < total; pos += block)
        mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
    CHECK_NEAR (left[total - 1], 0.25 * kCenter, 1e-3);

    // Distortion: +24 dB drive saturates a small 0.02 DC toward tanh(0.317) ≈ 0.306
    Project distProject = makePlaybackProject();
    Track dt;
    dt.name = "quiet";
    PluginSlot distSlot;
    distSlot.type = "distortion"; distSlot.param0 = 24.0; distSlot.param1 = 1.0; distSlot.param2 = 1.0;
    dt.inserts.push_back (distSlot);
    dt.clips.push_back (cc);
    distProject.tracks.push_back (dt);
    mixer.setSource ("quiet2", std::make_shared<const AudioBuffer> (makeConst (1, 24000, 0.02f)));
    distProject.tracks[0].clips[0].source = "quiet2";
    mixer.setProject (distProject);
    std::fill (left.begin(), left.end(), 0.0f);
    std::fill (right.begin(), right.end(), 0.0f);
    for (int pos = 0; pos < total; pos += block)
        mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
    CHECK_NEAR (left[total - 1], std::tanh (0.02 * 15.8489) * kCenter, 5e-3);
}

TEST (realtime_mixer_phaser_deesser_transient_and_expander_inserts)
{
    const int block = 512;
    const int total = 48000;
    const double twoPi = 6.283185307179586;

    AudioBuffer sine440 (1, total), sine8k (1, total), stepDC (1, total), quietDC (1, total);
    for (int i = 0; i < total; ++i)
    {
        sine440.channel (0)[i] = 0.5f * static_cast<float> (std::sin (twoPi * 440.0 * i / 48000.0));
        sine8k.channel (0)[i] = 0.5f * static_cast<float> (std::sin (twoPi * 8000.0 * i / 48000.0));
        stepDC.channel (0)[i] = 0.2f;
        quietDC.channel (0)[i] = 0.00316f; // −50 dB
    }

    auto makeProject = [] (const char* source, const PluginSlot& slot)
    {
        Project p = makePlaybackProject();
        Track t;
        t.name = source;
        t.inserts.push_back (slot);
        Clip clip;
        clip.source = source;
        clip.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
        t.clips.push_back (clip);
        p.tracks.push_back (t);
        return p;
    };

    std::vector<float> left (total, 0.0f), right (total, 0.0f);
    auto render = [&] (const Project& p, const char* source, const AudioBuffer& buffer)
    {
        RealtimeMixer mixer;
        mixer.prepare (p.sampleRate);
        mixer.setSource (source, std::make_shared<const AudioBuffer> (buffer));
        mixer.setProject (p);
        std::fill (left.begin(), left.end(), 0.0f);
        std::fill (right.begin(), right.end(), 0.0f);
        for (int pos = 0; pos < total; pos += block)
            mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
    };

    // Phaser: modulated all-pass notches colour the sine while staying bounded
    {
        PluginSlot slot;
        slot.type = "phaser"; slot.param0 = 0.5; slot.param1 = 0.7; slot.param2 = 0.5;
        render (makeProject ("s440", slot), "s440", sine440);
        double diff = 0.0, peak = 0.0;
        for (int i = total - 4096; i < total; ++i)
        {
            const double dry = 0.5 * kCenter * std::sin (twoPi * 440.0 * i / 48000.0);
            const double d = left[i] - dry;
            diff += d * d;
            peak = std::max (peak, static_cast<double> (std::fabs (left[i])));
        }
        const double diffRms = std::sqrt (diff / 4096.0);
        CHECK (diffRms > 0.01);
        CHECK (peak < 0.6);
    }

    // De-esser: an 8 kHz tone above the threshold is pulled down
    {
        PluginSlot slot;
        slot.type = "deesser"; slot.param0 = 6000.0; slot.param1 = -18.0; slot.param2 = 10.0;
        render (makeProject ("s8k", slot), "s8k", sine8k);
        double tail = 0.0;
        for (int i = total - 4096; i < total; ++i)
            tail += left[i] * left[i];
        const double rms = std::sqrt (tail / 4096.0);
        CHECK (rms < 0.25 * 0.5);
        CHECK (rms > 0.04);
    }

    // Transient: +12 dB attack lifts the onset of a step and leaves the tail alone
    {
        PluginSlot slot;
        slot.type = "transient"; slot.param0 = 12.0; slot.param1 = 0.0;
        render (makeProject ("step", slot), "step", stepDC);
        float onset = 0.0f;
        for (int i = 0; i < 500; ++i)
            onset = std::max (onset, left[i]);
        CHECK (onset > 0.3f);
        CHECK_NEAR (left[total - 1], 0.2 * kCenter, 0.01);
    }

    // Expander: −50 dB DC with a −30 dB / 3:1 threshold falls to −40 dB
    {
        PluginSlot slot;
        slot.type = "expander"; slot.param0 = -30.0; slot.param1 = 3.0; slot.param2 = 50.0;
        render (makeProject ("quiet", slot), "quiet", quietDC);
        float tail = 0.0f;
        for (int i = total - 2000; i < total; ++i)
            tail = std::max (tail, std::fabs (left[i]));
        CHECK (tail < 0.00316f * kCenter * 0.05f);
    }
}

TEST (realtime_mixer_multiband_stereodelay_plate_and_pitchshifter_inserts)
{
    const int block = 512;
    const int total = 96000;
    const double twoPi = 6.283185307179586;

    AudioBuffer sine440 (1, total), dcHalf (1, total), burst (1, total);
    for (int i = 0; i < total; ++i)
    {
        sine440.channel (0)[i] = 0.5f * static_cast<float> (std::sin (twoPi * 440.0 * i / 48000.0));
        dcHalf.channel (0)[i] = 0.5f;
        burst.channel (0)[i] = i < 4800 ? 0.25f : 0.0f;
    }

    auto makeProject = [] (const char* source, const PluginSlot& slot)
    {
        Project p = makePlaybackProject();
        Track t;
        t.name = source;
        t.inserts.push_back (slot);
        Clip clip;
        clip.source = source;
        clip.lengthTicks = 8 * static_cast<Tick> (kTicksPerQuarter);
        t.clips.push_back (clip);
        p.tracks.push_back (t);
        return p;
    };

    std::vector<float> left (total, 0.0f), right (total, 0.0f);
    auto render = [&] (const Project& p, const char* source, const AudioBuffer& buffer)
    {
        RealtimeMixer mixer;
        mixer.prepare (p.sampleRate);
        mixer.setSource (source, std::make_shared<const AudioBuffer> (buffer));
        mixer.setProject (p);
        std::fill (left.begin(), left.end(), 0.0f);
        std::fill (right.begin(), right.end(), 0.0f);
        for (int pos = 0; pos < total; pos += block)
            mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
    };

    // Multiband: DC 0.5 above a −18 dB / 4:1 threshold is pulled down by 8.98 dB
    {
        PluginSlot slot;
        slot.type = "multiband"; slot.param0 = -18.0; slot.param1 = 4.0; slot.param2 = 0.0;
        render (makeProject ("dc", slot), "dc", dcHalf);
        const double gain = std::pow (10.0, ((20.0 * std::log10 (0.5) + 18.0) * (0.25 - 1.0)) / 20.0);
        CHECK_NEAR (left[total - 1], 0.5 * gain * kCenter, 5e-3);
    }

    // Stereo delay: ping-pong echoes swap channels (left at 100 ms, right at 300 ms)
    {
        PluginSlot slot;
        slot.type = "stereodelay"; slot.param0 = 100.0; slot.param1 = 200.0; slot.param2 = 0.5; slot.param3 = 1.0;
        render (makeProject ("burst", slot), "burst", burst);
        CHECK (std::fabs (left[1000]) < 1e-4f);
        CHECK_NEAR (left[5000], 0.25 * kCenter, 1e-3);
        CHECK (std::fabs (right[5000]) < 1e-4f);
        CHECK_NEAR (right[14600], 0.125 * kCenter, 1e-3);
    }

    // Plate: the burst rings on after it stops and decays, always bounded
    {
        PluginSlot slot;
        slot.type = "plate"; slot.param0 = 0.5; slot.param1 = 0.4; slot.param2 = 1.0;
        render (makeProject ("burst", slot), "burst", burst);
        float peak = 0.0f, early = 0.0f, mid = 0.0f, late = 0.0f;
        bool finite = true;
        for (int i = 0; i < total; ++i)
        {
            const float v = left[i];
            if (! std::isfinite (v))
                finite = false;
            peak = std::max (peak, std::fabs (v));
            if (i >= 24000 && i < 26048) early = std::max (early, std::fabs (v));
            if (i >= 48000 && i < 50048) mid = std::max (mid, std::fabs (v));
            if (i >= 90000 && i < 92048) late = std::max (late, std::fabs (v));
        }
        CHECK (finite);
        CHECK (peak < 0.5f);
        CHECK (early > 0.01f);
        CHECK (mid > 1e-4f);
        CHECK (late < mid);
    }

    // Pitch shifter: ±12 semitones move a 440 Hz tone to 880 / 220 Hz
    {
        auto goertzel = [&] (double freq, int start, int count)
        {
            const double w = twoPi * freq / 48000.0;
            const double c = 2.0 * std::cos (w);
            double s1 = 0.0, s2 = 0.0;
            for (int i = start; i < start + count; ++i)
            {
                const double s0 = left[i] + c * s1 - s2;
                s2 = s1;
                s1 = s0;
            }
            return s1 * s1 + s2 * s2 - c * s1 * s2;
        };
        PluginSlot up;
        up.type = "pitchshifter"; up.param0 = 12.0; up.param1 = 1.0;
        render (makeProject ("sine", up), "sine", sine440);
        CHECK (goertzel (880.0, total - 16384, 8192) > 10.0 * goertzel (440.0, total - 16384, 8192));
        PluginSlot down;
        down.type = "pitchshifter"; down.param0 = -12.0; down.param1 = 1.0;
        render (makeProject ("sine", down), "sine", sine440);
        CHECK (goertzel (220.0, total - 16384, 8192) > 10.0 * goertzel (440.0, total - 16384, 8192));
    }
}

TEST (realtime_mixer_dyneq_lineareq_spring_and_insert_automation)
{
    const int block = 512;
    const int total = 96000;
    const double twoPi = 6.283185307179586;

    AudioBuffer sine1k (1, total), dcQuarter (1, total), burst (1, total);
    for (int i = 0; i < total; ++i)
    {
        sine1k.channel (0)[i] = 0.5f * static_cast<float> (std::sin (twoPi * 1000.0 * i / 48000.0));
        dcQuarter.channel (0)[i] = 0.25f;
        burst.channel (0)[i] = i < 4800 ? 0.25f : 0.0f;
    }

    auto makeProject = [] (const char* source, const PluginSlot& slot)
    {
        Project p = makePlaybackProject();
        Track t;
        t.name = source;
        t.inserts.push_back (slot);
        Clip clip;
        clip.source = source;
        clip.lengthTicks = 8 * static_cast<Tick> (kTicksPerQuarter);
        t.clips.push_back (clip);
        p.tracks.push_back (t);
        return p;
    };

    std::vector<float> left (total, 0.0f), right (total, 0.0f);
    auto render = [&] (const Project& p, const char* source, const AudioBuffer& buffer)
    {
        RealtimeMixer mixer;
        mixer.prepare (p.sampleRate);
        mixer.setSource (source, std::make_shared<const AudioBuffer> (buffer));
        mixer.setProject (p);
        std::fill (left.begin(), left.end(), 0.0f);
        std::fill (right.begin(), right.end(), 0.0f);
        for (int pos = 0; pos < total; pos += block)
            mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
    };

    // Dynamic EQ: a 1 kHz tone 14 dB over the threshold is cut by the 12 dB range
    {
        PluginSlot slot;
        slot.type = "dyneq"; slot.param0 = 1000.0; slot.param1 = -20.0; slot.param2 = 12.0; slot.param3 = 1.4;
        render (makeProject ("sine", slot), "sine", sine1k);
        double tail = 0.0;
        for (int i = total - 4096; i < total; ++i)
            tail += left[i] * left[i];
        const double rms = std::sqrt (tail / 4096.0);
        CHECK (rms > 0.04);
        CHECK (rms < 0.09);
    }

    // Linear-phase EQ: +6 dB low shelf lifts DC by 1.995, flat leaves it at unity
    {
        PluginSlot slot;
        slot.type = "lineareq"; slot.param0 = 6.0; slot.param1 = 0.0; slot.param2 = 0.0;
        render (makeProject ("dc", slot), "dc", dcQuarter);
        CHECK_NEAR (left[total - 1], 0.25 * std::pow (10.0, 6.0 / 20.0) * kCenter, 5e-3);
        PluginSlot flat;
        flat.type = "lineareq"; flat.param0 = 0.0; flat.param1 = 0.0; flat.param2 = 0.0;
        render (makeProject ("dc", flat), "dc", dcQuarter);
        CHECK_NEAR (left[total - 1], 0.25 * kCenter, 5e-3);
    }

    // Spring reverb: rings after the burst and decays, bounded and finite
    {
        PluginSlot slot;
        slot.type = "spring"; slot.param0 = 0.5; slot.param1 = 0.5; slot.param2 = 1.0;
        render (makeProject ("burst", slot), "burst", burst);
        float peak = 0.0f, early = 0.0f, late = 0.0f;
        bool finite = true;
        for (int i = 0; i < total; ++i)
        {
            const float v = left[i];
            if (! std::isfinite (v))
                finite = false;
            peak = std::max (peak, std::fabs (v));
            if (i >= 12000 && i < 14048) early = std::max (early, std::fabs (v));
            if (i >= 80000 && i < 82048) late = std::max (late, std::fabs (v));
        }
        CHECK (finite);
        CHECK (peak < 1.5f);
        CHECK (early > 1e-4f);
        CHECK (late < early);
    }

    // Insert automation: a tilt lane ramps DC from 0 dB to +12 dB over two beats
    {
        PluginSlot slot;
        slot.type = "tilt"; slot.param0 = 0.0;
        slot.automation.emplace_back (0, AutomationLane { "read", { { 0, 0.0 }, { 1920, 12.0 } } });
        render (makeProject ("dc", slot), "dc", dcQuarter);
        CHECK_NEAR (left[512], 0.25 * kCenter, 0.01);
        CHECK_NEAR (left[total - 1], 0.25 * std::pow (10.0, 12.0 / 20.0) * kCenter, 5e-3);
    }
}

TEST (realtime_mixer_microtonal_tuning)
{
    const int block = 512;
    const int total = 48000;
    const double twoPi = 6.283185307179586;

    auto renderNoteAt = [&] (double referenceHz, double aOffset, double noteCents)
    {
        Project project = makePlaybackProject();
        project.tuning.referenceHz = referenceHz;
        for (int i = 0; i < 12; ++i)
            project.tuning.offsets[i] = 0.0;
        project.tuning.offsets[9] = aOffset; // A (pitch class 9)
        Track track;
        track.kind = TrackKind::Instrument;
        track.instrument.wave = "sine";
        track.instrument.level = 0.5;
        track.instrument.detune = 0.001;
        Note note;
        note.pitch = 69; // A4
        note.cents = noteCents;
        note.velocity = 1.0;
        note.tick = 0;
        note.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
        track.notes.push_back (note);
        project.tracks.push_back (track);

        RealtimeMixer mixer;
        mixer.prepare (project.sampleRate);
        mixer.setProject (project);
        std::vector<float> left (total, 0.0f), right (total, 0.0f);
        for (int pos = 0; pos < total; pos += block)
            mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
        return left;
    };

    auto energyAt = [&] (const std::vector<float>& data, double freq)
    {
        const double w = twoPi * freq / 48000.0;
        const double c = 2.0 * std::cos (w);
        double s1 = 0.0, s2 = 0.0;
        for (int i = 8000; i < 16384; ++i)
        {
            const double s0 = data[static_cast<size_t> (i)] + c * s1 - s2;
            s2 = s1;
            s1 = s0;
        }
        return s1 * s1 + s2 * s2 - c * s1 * s2;
    };

    // standard 12-TET A4 = 440 Hz
    const auto plain = renderNoteAt (440.0, 0.0, 0.0);
    CHECK (energyAt (plain, 440.0) > 10.0 * energyAt (plain, 452.89));

    // sori +50 cents on A: 440 * 2^(50/1200) = 452.89 Hz
    const double sharp = 440.0 * std::pow (2.0, 50.0 / 1200.0);
    const auto sori = renderNoteAt (440.0, 50.0, 0.0);
    CHECK (energyAt (sori, sharp) > 10.0 * energyAt (sori, 440.0));

    // per-note bend −50 cents: 427.47 Hz even in 12-TET
    const double flat = 440.0 * std::pow (2.0, -50.0 / 1200.0);
    const auto bent = renderNoteAt (440.0, 0.0, -50.0);
    CHECK (energyAt (bent, flat) > 10.0 * energyAt (bent, 440.0));

    // baroque reference pitch A4 = 432 Hz
    const auto baroque = renderNoteAt (432.0, 0.0, 0.0);
    CHECK (energyAt (baroque, 432.0) > 10.0 * energyAt (baroque, 440.0));
}

TEST (realtime_mixer_bus_vca_and_track_delay)
{
    const int block = 512;
    const int total = 24000;

    auto makeTrack = [] (const char* id, const char* name, const char* source)
    {
        Track t;
        t.id = id;
        t.name = name;
        Clip clip;
        clip.source = source;
        clip.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
        t.clips.push_back (clip);
        return t;
    };

    const AudioBuffer dc = makeConst (1, 48000, 0.25f);
    AudioBuffer burst (1, 48000);
    for (int i = 0; i < 4800; ++i)
        burst.channel (0)[i] = 0.25f;

    auto renderMix = [&] (const Project& p, const AudioBuffer& buffer, const char* source,
                          std::vector<float>& left)
    {
        RealtimeMixer mixer;
        mixer.prepare (p.sampleRate);
        mixer.setSource (source, std::make_shared<const AudioBuffer> (buffer));
        mixer.setProject (p);
        left.assign (static_cast<size_t> (total), 0.0f);
        std::vector<float> right (static_cast<size_t> (total), 0.0f);
        for (int pos = 0; pos < total; pos += block)
            mixer.processBlock (pos, std::min (block, total - pos), left.data() + pos, right.data() + pos);
    };

    std::vector<float> left;

    // Bus routing: track A feeds bus B (−6 dB) which feeds the master
    {
        Project project = makePlaybackProject();
        Track bus;
        bus.id = "bus1";
        bus.name = "Drum Bus";
        bus.kind = TrackKind::Bus;
        bus.volumeDb = -6.0;
        project.tracks.push_back (bus);
        Track a = makeTrack ("a1", "Kick", "dc");
        a.outputBus = "bus1";
        project.tracks.push_back (a);
        renderMix (project, dc, "dc", left);
        CHECK_NEAR (left[total - 1], 0.25 * kCenter * std::pow (10.0, -6.0 / 20.0) * kCenter, 1e-3);
    }

    // VCA: a VCA track at −6 dB scales every track assigned to it
    {
        Project project = makePlaybackProject();
        Track vca;
        vca.id = "vca1";
        vca.name = "Group VCA";
        vca.kind = TrackKind::Vca;
        vca.volumeDb = -6.0;
        project.tracks.push_back (vca);
        Track a = makeTrack ("a1", "Vocal", "dc");
        a.vcaId = "vca1";
        project.tracks.push_back (a);
        renderMix (project, dc, "dc", left);
        CHECK_NEAR (left[total - 1], 0.25 * kCenter * std::pow (10.0, -6.0 / 20.0), 1e-3);
    }

    // Track delay: 10 ms pushes the burst (4800 samples long) back by 480 samples
    {
        Project project = makePlaybackProject();
        Track a = makeTrack ("a1", "Delay", "burst");
        a.trackDelayMs = 10.0;
        project.tracks.push_back (a);
        renderMix (project, burst, "burst", left);
        CHECK (std::fabs (left[400]) < 1e-4f);
        CHECK_NEAR (left[580], 0.25 * kCenter, 1e-3);
        CHECK_NEAR (left[5279], 0.25 * kCenter, 1e-3);
        CHECK (std::fabs (left[5300]) < 1e-4f);
    }
}

TEST (realtime_mixer_compressor_knee_and_gate_hold)
{
    const int block = 512;
    const int total = 24000;

    auto makeProject = [] (const char* source, const PluginSlot& slot)
    {
        Project p = makePlaybackProject();
        Track t;
        t.name = source;
        t.inserts.push_back (slot);
        Clip clip;
        clip.source = source;
        clip.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
        t.clips.push_back (clip);
        p.tracks.push_back (t);
        return p;
    };
    std::vector<float> left, right;
    auto render = [&] (const Project& p, const char* source, const AudioBuffer& buffer, int frames)
    {
        RealtimeMixer mixer;
        mixer.prepare (p.sampleRate);
        mixer.setSource (source, std::make_shared<const AudioBuffer> (buffer));
        mixer.setProject (p);
        left.assign (static_cast<size_t> (frames), 0.0f);
        right.assign (static_cast<size_t> (frames), 0.0f);
        for (int pos = 0; pos < frames; pos += block)
            mixer.processBlock (pos, std::min (block, frames - pos), left.data() + pos, right.data() + pos);
    };

    // Compressor above the knee: 0.5 DC (−6.02 dB) with threshold −20 dB and 4:1
    {
        PluginSlot slot;
        slot.type = "comp"; slot.param0 = -20.0; slot.param1 = 4.0; slot.param2 = 0.0; slot.param3 = 5.0;
        const AudioBuffer dc = makeConst (1, total, 0.5f);
        render (makeProject ("dc", slot), "dc", dc, total);
        const double gainDb = (20.0 * std::log10 (0.5) + 20.0) * (1.0 / 4.0 - 1.0);
        CHECK_NEAR (left[total - 1], 0.5 * std::pow (10.0, gainDb / 20.0) * kCenter, 5e-3);
    }

    // Compressor inside the 6 dB soft knee: exactly at threshold the gain is
    // reduced by slope·(knee/2)²/(2·knee) = −0.5625 dB, not 0 dB.
    {
        PluginSlot slot;
        slot.type = "comp"; slot.param0 = -20.0; slot.param1 = 4.0; slot.param2 = 0.0; slot.param3 = 2.0;
        const AudioBuffer dc = makeConst (1, total, 0.1f); // −20 dB
        render (makeProject ("knee", slot), "knee", dc, total);
        const double expected = 0.1 * std::pow (10.0, -0.5625 / 20.0) * kCenter;
        CHECK_NEAR (left[total - 1], expected, 2e-3);
    }

    // Gate hold: 100 ms hold keeps the gate open over a quiet tail after the burst
    {
        PluginSlot slot;
        slot.type = "gate"; slot.param0 = -30.0; slot.param1 = 20.0; slot.param2 = 100.0;
        AudioBuffer burst (1, total);
        for (int i = 0; i < total; ++i)
            burst.channel (0)[i] = i < 4800 ? 0.25f : 0.01f; // −12 dB burst, then −40 dB tail
        render (makeProject ("burst", slot), "burst", burst, total);
        CHECK_NEAR (left[7000], 0.01 * kCenter, 2e-3);      // still open inside the hold window
        CHECK (std::fabs (left[total - 1]) < 1e-3f);        // closed after hold + 20 ms release
    }
}

TEST (realtime_mixer_analog_plugins)
{
    const int block = 512;
    const int total = 24000;

    auto makeProject = [] (const char* source, const PluginSlot& slot)
    {
        Project p = makePlaybackProject();
        Track t;
        t.name = source;
        t.inserts.push_back (slot);
        Clip clip;
        clip.source = source;
        clip.lengthTicks = 4 * static_cast<Tick> (kTicksPerQuarter);
        t.clips.push_back (clip);
        p.tracks.push_back (t);
        return p;
    };
    std::vector<float> left;
    auto render = [&] (const Project& p, const char* source, const AudioBuffer& buffer, int frames)
    {
        RealtimeMixer mixer;
        mixer.prepare (p.sampleRate);
        mixer.setSource (source, std::make_shared<const AudioBuffer> (buffer));
        mixer.setProject (p);
        left.assign (static_cast<size_t> (frames), 0.0f);
        std::vector<float> right (static_cast<size_t> (frames), 0.0f);
        for (int pos = 0; pos < frames; pos += block)
            mixer.processBlock (pos, std::min (block, frames - pos), left.data() + pos, right.data() + pos);
    };

    // Analog opto compressor: 4:1 above −20 dB, then the tube stage saturates
    {
        PluginSlot slot;
        slot.type = "compo"; slot.param0 = -20.0; slot.param1 = 4.0; slot.param2 = 0.0; slot.param3 = 5.0;
        const AudioBuffer dc = makeConst (1, total, 0.5f);
        render (makeProject ("dc", slot), "dc", dc, total);
        const double gainDb = (20.0 * std::log10 (0.5) + 20.0) * (1.0 / 4.0 - 1.0);
        const double u = 0.5 * std::pow (10.0, gainDb / 20.0);
        CHECK_NEAR (left[total - 1], std::tanh (1.1 * u) / 1.1 * kCenter, 2e-3);
    }

    // Analog FET compressor: faster/harder with stronger output saturation
    {
        PluginSlot slot;
        slot.type = "compf"; slot.param0 = -20.0; slot.param1 = 4.0; slot.param2 = 0.0; slot.param3 = 0.5;
        const AudioBuffer dc = makeConst (1, total, 0.5f);
        render (makeProject ("dc", slot), "dc", dc, total);
        const double gainDb = (20.0 * std::log10 (0.5) + 20.0) * (1.0 / 4.0 - 1.0);
        const double u = 0.5 * std::pow (10.0, gainDb / 20.0);
        CHECK_NEAR (left[total - 1], std::tanh (1.6 * u) / 1.6 * kCenter, 2e-3);
    }

    // Vintage tube EQ: drive 0 is the flat digital response, drive adds saturation
    {
        PluginSlot slot;
        slot.type = "eqa"; slot.param0 = 6.0; slot.param1 = 0.0; slot.param2 = 0.0; slot.param3 = 0.0;
        const AudioBuffer dc = makeConst (1, total, 0.25f);
        render (makeProject ("dc", slot), "dc", dc, total);
        CHECK_NEAR (left[total - 1], 0.25 * std::pow (10.0, 6.0 / 20.0) * kCenter, 5e-3);

        PluginSlot driven;
        driven.type = "eqa"; driven.param0 = 6.0; driven.param1 = 0.0; driven.param2 = 0.0; driven.param3 = 0.5;
        render (makeProject ("dc", driven), "dc", dc, total);
        const double u = 0.25 * std::pow (10.0, 6.0 / 20.0);
        CHECK_NEAR (left[total - 1], std::tanh (2.0 * u) / 2.0 * kCenter, 5e-3);
    }

    // Tape delay: first echo is exact, the loop adds tape saturation
    {
        PluginSlot slot;
        slot.type = "tapedelay"; slot.param0 = 100.0; slot.param1 = 0.5; slot.param2 = 1.0; slot.param3 = 0.0;
        AudioBuffer burst (1, 48000);
        for (int i = 0; i < 4800; ++i)
            burst.channel (0)[i] = 0.25f;
        render (makeProject ("burst", slot), "burst", burst, 48000);
        CHECK (std::fabs (left[1000]) < 1e-4f);
        CHECK_NEAR (left[4800 + 200], 0.25 * kCenter, 1e-3);
    }

    // Tube overdrive: asymmetric soft clip + level, then tone low-pass
    {
        PluginSlot slot;
        slot.type = "overdrive"; slot.param0 = 24.0; slot.param1 = 1.0; slot.param2 = 0.7; slot.param3 = 1.0;
        const AudioBuffer dc = makeConst (1, total, 0.02f);
        render (makeProject ("dc", slot), "dc", dc, total);
        const double u = 0.02 * 15.8489;
        const double outGain = 0.2 + 1.3 * 0.7;
        CHECK_NEAR (left[total - 1], std::tanh (u) * outGain * kCenter, 5e-3);
    }

    // Digital reverb and BBD chorus stay bounded and produce their tails / wet signal
    {
        PluginSlot reverbSlot;
        reverbSlot.type = "chroma"; reverbSlot.param0 = 0.6; reverbSlot.param1 = 0.3; reverbSlot.param2 = 1.0; reverbSlot.param3 = 20.0;
        AudioBuffer burst (1, 48000);
        for (int i = 0; i < 4800; ++i)
            burst.channel (0)[i] = 0.25f;
        render (makeProject ("burst", reverbSlot), "burst", burst, total);
        float peak = 0.0f, tail = 0.0f;
        bool finite = true;
        for (int i = 0; i < total; ++i)
        {
            if (! std::isfinite (left[static_cast<size_t> (i)]))
                finite = false;
            peak = std::max (peak, std::fabs (left[static_cast<size_t> (i)]));
            if (i >= 12000 && i < 14048)
                tail = std::max (tail, std::fabs (left[static_cast<size_t> (i)]));
        }
        CHECK (finite);
        CHECK (peak < 0.8f);
        CHECK (tail > 1e-4f);

        PluginSlot chorusSlot;
        chorusSlot.type = "bbdchorus"; chorusSlot.param0 = 0.8; chorusSlot.param1 = 3.0; chorusSlot.param2 = 1.0;
        AudioBuffer sine (1, total);
        for (int i = 0; i < total; ++i)
            sine.channel (0)[i] = 0.4f * static_cast<float> (std::sin (2.0 * 3.14159265358979323846 * 440.0 * i / 48000.0));
        render (makeProject ("sine", chorusSlot), "sine", sine, total);
        double energy = 0.0;
        float chorusPeak = 0.0f;
        for (int i = 4000; i < total; ++i)
        {
            energy += static_cast<double> (left[static_cast<size_t> (i)]) * left[static_cast<size_t> (i)];
            chorusPeak = std::max (chorusPeak, std::fabs (left[static_cast<size_t> (i)]));
        }
        CHECK (std::sqrt (energy / (total - 4000)) > 0.02);
        CHECK (chorusPeak < 0.8f);
    }
}
