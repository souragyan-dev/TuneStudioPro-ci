#pragma once

#include <optional>
#include <string>

#include "tune/audio/Buffer.h"

namespace tune
{
struct WavData
{
    double sampleRate = kDefaultSampleRate;
    AudioBuffer buffer;
};

/** Writes a 32-bit IEEE float WAV (mono or stereo). */
bool writeWavFloat32 (const std::string& path, const AudioBuffer& buffer, double sampleRate);

/** Reads a WAV file: PCM 16/24/32-bit and IEEE float 32/64-bit. */
std::optional<WavData> readWav (const std::string& path);
} // namespace tune
