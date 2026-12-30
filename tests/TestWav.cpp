#include <string>

#include "TestHarness.h"
#include "tune/audio/WavFile.h"

TEST (wav_float32_roundtrip)
{
    const std::string path = "tune_test_roundtrip.wav";

    tune::AudioBuffer buffer (2, 1000);
    for (int i = 0; i < 1000; ++i)
    {
        buffer.channel (0)[i] = static_cast<float> (i) / 1000.0f;
        buffer.channel (1)[i] = -static_cast<float> (i) / 2000.0f;
    }

    CHECK (tune::writeWavFloat32 (path, buffer, 48000.0));

    const auto read = tune::readWav (path);
    CHECK (read.has_value());
    if (read.has_value())
    {
        CHECK_NEAR (read->sampleRate, 48000.0, 1e-9);
        CHECK (read->buffer.numChannels() == 2);
        CHECK (read->buffer.numSamples() == 1000);

        if (read->buffer.numChannels() == 2 && read->buffer.numSamples() == 1000)
        {
            for (int i = 0; i < 1000; ++i)
            {
                CHECK_NEAR (read->buffer.channel (0)[i], buffer.channel (0)[i], 1e-7);
                CHECK_NEAR (read->buffer.channel (1)[i], buffer.channel (1)[i], 1e-7);
            }
        }
    }
}

TEST (wav_mono_and_missing_file)
{
    const std::string path = "tune_test_mono.wav";

    tune::AudioBuffer buffer (1, 64);
    for (int i = 0; i < 64; ++i)
    {
        buffer.channel (0)[i] = 0.25f;
    }

    CHECK (tune::writeWavFloat32 (path, buffer, 44100.0));

    const auto read = tune::readWav (path);
    CHECK (read.has_value());
    if (read.has_value())
    {
        CHECK (read->buffer.numChannels() == 1);
        CHECK (read->buffer.numSamples() == 64);
        CHECK_NEAR (read->buffer.channel (0)[10], 0.25, 1e-7);
    }

    CHECK (! tune::readWav ("this_file_does_not_exist_tune.wav").has_value());
}
