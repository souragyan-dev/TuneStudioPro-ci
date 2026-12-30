#include "TestHarness.h"
#include "tune/audio/OfflineRenderer.h"

using namespace tune;

namespace
{
AudioBuffer makeConstant (int channels, int samples, float value)
{
    AudioBuffer buffer (channels, samples);
    for (int c = 0; c < channels; ++c)
    {
        for (int i = 0; i < samples; ++i)
        {
            buffer.channel (c)[i] = value;
        }
    }
    return buffer;
}

// Equal-power pan law: a centred track sits at cos(pi/4) on both sides.
constexpr double kCenter = 0.7071067811865476;

constexpr Tick kBeat = static_cast<Tick> (kTicksPerQuarter);
} // namespace

TEST (render_clip_starts_on_the_exact_sample)
{
    Project project;
    project.sampleRate = 48000.0;
    project.tempo.bpm = 120.0;

    Track track;
    track.name = "tone";
    Clip clip;
    clip.source = "dc";
    clip.startTicks = 4 * kBeat;      // 2.0 s -> sample 96000
    clip.lengthTicks = 2 * kBeat;     // 1.0 s -> 48000 samples
    track.clips.push_back (clip);
    project.tracks.push_back (track);

    MemorySourceProvider sources;
    sources.add ("dc", makeConstant (1, 48000, 0.5f));

    RenderSettings settings;
    settings.sampleRate = 48000.0;
    const RenderResult result = renderOffline (project, sources, settings);

    CHECK (result.mix.numSamples() == 144000);
    CHECK (result.latencySamples == 0);

    const auto* left = result.mix.channel (0);
    const auto* right = result.mix.channel (1);

    CHECK_NEAR (left[0], 0.0, 1e-9);
    CHECK_NEAR (left[95999], 0.0, 1e-9);
    CHECK_NEAR (left[96000], 0.5 * kCenter, 1e-6);
    CHECK_NEAR (left[143999], 0.5 * kCenter, 1e-6);
    CHECK_NEAR (right[96000], left[96000], 1e-9);
}

TEST (render_pdc_aligns_paths_with_different_latency)
{
    Project project;
    project.sampleRate = 48000.0;
    project.tempo.bpm = 120.0;

    Track a;
    a.name = "A";
    Clip clip;
    clip.source = "dc";
    clip.startTicks = 4 * kBeat;
    clip.lengthTicks = 2 * kBeat;
    a.clips.push_back (clip);

    Track b = a;
    b.name = "B";
    PluginSlot slot;
    slot.id = "slot";
    slot.name = "Test delay";
    slot.format = "CLAP";
    slot.latencySamples = 128;
    b.inserts.push_back (slot);

    project.tracks = { a, b };

    MemorySourceProvider sources;
    sources.add ("dc", makeConstant (1, 48000, 0.5f));

    RenderSettings settings;
    settings.sampleRate = 48000.0;
    const RenderResult result = renderOffline (project, sources, settings);

    CHECK (result.latencySamples == 128);
    CHECK (result.mix.numSamples() == 144000);

    const auto* left = result.mix.channel (0);
    // Both paths are compensated to the same sample: the sum is twice one path.
    CHECK_NEAR (left[95999], 0.0, 1e-9);
    CHECK_NEAR (left[96000], 2.0 * 0.5 * kCenter, 1e-6);
    CHECK_NEAR (left[143999], 2.0 * 0.5 * kCenter, 1e-6);
}

TEST (render_volume_pan_and_solo)
{
    Project project;
    project.sampleRate = 48000.0;
    project.tempo.bpm = 120.0;

    Track left;
    left.name = "L";
    left.pan = -1.0;
    left.volumeDb = -6.0;
    Clip clip;
    clip.source = "dc";
    clip.startTicks = 0;
    clip.lengthTicks = 2 * kBeat;
    left.clips.push_back (clip);

    Track muted = left;
    muted.name = "M";
    muted.pan = 1.0;
    muted.volumeDb = 0.0;
    muted.mute = true;

    Track soloed = left;
    soloed.name = "S";
    soloed.pan = 1.0;
    soloed.volumeDb = -6.0;
    soloed.solo = true;

    project.tracks = { left, muted, soloed };

    MemorySourceProvider sources;
    sources.add ("dc", makeConstant (1, 48000, 0.5f));

    RenderSettings settings;
    settings.sampleRate = 48000.0;
    const RenderResult result = renderOffline (project, sources, settings);

    CHECK (result.mix.numSamples() == 48000);

    const double expected = 0.5 * dbToGain (-6.0);
    // Only the soloed track sounds, and a hard right pan silences the left side.
    CHECK_NEAR (result.mix.channel (0)[100], 0.0, 1e-6);
    CHECK_NEAR (result.mix.channel (1)[100], expected, 1e-5);
}

TEST (render_mute_silences_only_that_track)
{
    Project project;
    project.sampleRate = 48000.0;
    project.tempo.bpm = 120.0;

    Track audible;
    audible.name = "audible";
    audible.pan = -1.0;
    Clip clip;
    clip.source = "dc";
    clip.lengthTicks = 2 * kBeat;
    audible.clips.push_back (clip);

    Track muted = audible;
    muted.name = "muted";
    muted.pan = -1.0;
    muted.mute = true;

    project.tracks = { audible, muted };

    MemorySourceProvider sources;
    sources.add ("dc", makeConstant (1, 48000, 0.5f));

    RenderSettings settings;
    settings.sampleRate = 48000.0;
    const RenderResult result = renderOffline (project, sources, settings);

    CHECK_NEAR (result.mix.channel (0)[100], 0.5, 1e-6);
    CHECK_NEAR (result.mix.channel (1)[100], 0.0, 1e-6);
}

TEST (render_sub_range_keeps_the_timeline_grid)
{
    Project project;
    project.sampleRate = 48000.0;
    project.tempo.bpm = 120.0;

    Track track;
    track.name = "tone";
    Clip clip;
    clip.source = "dc";
    clip.startTicks = 0;
    clip.lengthTicks = 4 * kBeat;   // 2.0 s
    track.clips.push_back (clip);
    project.tracks.push_back (track);

    MemorySourceProvider sources;
    sources.add ("dc", makeConstant (1, 96000, 0.5f));

    RenderSettings settings;
    settings.sampleRate = 48000.0;
    settings.rangeStart = 1 * kBeat;   // 0.5 s -> sample 24000
    settings.rangeEnd = 3 * kBeat;     // 1.5 s -> sample 72000
    const RenderResult result = renderOffline (project, sources, settings);

    CHECK (result.startSample == 24000);
    CHECK (result.mix.numSamples() == 48000);
    CHECK_NEAR (result.mix.channel (0)[0], 0.5 * kCenter, 1e-6);
    CHECK_NEAR (result.mix.channel (0)[47999], 0.5 * kCenter, 1e-6);
}
