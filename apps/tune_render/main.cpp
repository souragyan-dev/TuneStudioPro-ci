#include <algorithm>
#include <cmath>
#include <cstdio>
#include <string>

#include "tune/audio/OfflineRenderer.h"
#include "tune/audio/WavFile.h"
#include "tune/model/Project.h"

using namespace tune;

namespace
{
/** A sine tone with short linear fades so that clips do not click. */
AudioBuffer makeTone (double frequency, double sampleRate, double seconds, double level)
{
    const int samples = static_cast<int> (sampleRate * seconds);
    AudioBuffer buffer (1, samples);
    auto* data = buffer.channel (0);

    const int fade = std::min (samples / 4, static_cast<int> (sampleRate * 0.005));
    for (int i = 0; i < samples; ++i)
    {
        double envelope = 1.0;
        if (i < fade)
        {
            envelope = static_cast<double> (i) / fade;
        }
        else if (i >= samples - fade)
        {
            envelope = static_cast<double> (samples - 1 - i) / fade;
        }
        data[i] = static_cast<float> (level * envelope * std::sin (2.0 * kPi * frequency * i / sampleRate));
    }
    return buffer;
}
} // namespace

int main (int argc, char** argv)
{
    std::string outPath = "tune_demo.wav";
    for (int i = 1; i + 1 < argc; ++i)
    {
        if (std::string (argv[i]) == "--out")
        {
            outPath = argv[i + 1];
        }
    }

    const double sampleRate = 48000.0;

    Project project;
    project.name = "Demo";
    project.sampleRate = sampleRate;
    project.tempo.bpm = 120.0;

    Track keys;
    keys.id = generateId();
    keys.name = "Keys";
    keys.volumeDb = -6.0;
    keys.pan = -0.25;
    Clip keysClip;
    keysClip.id = generateId();
    keysClip.name = "A2";
    keysClip.source = "keys_a2";
    keysClip.startTicks = 0;
    keysClip.lengthTicks = 8 * static_cast<Tick> (kTicksPerQuarter);
    keys.clips.push_back (keysClip);

    Track bass;
    bass.id = generateId();
    bass.name = "Bass";
    bass.volumeDb = -3.0;
    bass.pan = 0.15;
    Clip bassClip;
    bassClip.id = generateId();
    bassClip.name = "A1";
    bassClip.source = "bass_a1";
    bassClip.startTicks = 2 * static_cast<Tick> (kTicksPerQuarter);
    bassClip.lengthTicks = 6 * static_cast<Tick> (kTicksPerQuarter);
    bass.clips.push_back (bassClip);

    project.tracks = { keys, bass };

    MemorySourceProvider sources;
    sources.add ("keys_a2", makeTone (110.0, sampleRate, 4.0, 0.5));
    sources.add ("bass_a1", makeTone (55.0, sampleRate, 4.0, 0.6));

    RenderSettings settings;
    settings.sampleRate = sampleRate;
    const RenderResult result = renderOffline (project, sources, settings);

    if (! writeWavFloat32 (outPath, result.mix, sampleRate))
    {
        std::printf ("failed to write %s\n", outPath.c_str());
        return 1;
    }

    std::printf ("rendered %d frames (%.2f s) at %.0f Hz -> %s\n",
                 result.mix.numSamples(),
                 result.mix.numSamples() / sampleRate,
                 sampleRate,
                 outPath.c_str());
    return 0;
}
