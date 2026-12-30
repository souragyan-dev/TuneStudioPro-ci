#include "tune/audio/WavFile.h"

#include <algorithm>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <iterator>
#include <vector>

namespace tune
{
namespace
{
void putU16 (std::vector<std::uint8_t>& out, std::uint16_t value)
{
    out.push_back (static_cast<std::uint8_t> (value & 0xFF));
    out.push_back (static_cast<std::uint8_t> ((value >> 8) & 0xFF));
}

void putU32 (std::vector<std::uint8_t>& out, std::uint32_t value)
{
    out.push_back (static_cast<std::uint8_t> (value & 0xFF));
    out.push_back (static_cast<std::uint8_t> ((value >> 8) & 0xFF));
    out.push_back (static_cast<std::uint8_t> ((value >> 16) & 0xFF));
    out.push_back (static_cast<std::uint8_t> ((value >> 24) & 0xFF));
}

void putTag (std::vector<std::uint8_t>& out, const char* tag)
{
    out.push_back (static_cast<std::uint8_t> (tag[0]));
    out.push_back (static_cast<std::uint8_t> (tag[1]));
    out.push_back (static_cast<std::uint8_t> (tag[2]));
    out.push_back (static_cast<std::uint8_t> (tag[3]));
}

std::uint16_t getU16 (const std::uint8_t* p)
{
    return static_cast<std::uint16_t> (p[0] | (p[1] << 8));
}

std::uint32_t getU32 (const std::uint8_t* p)
{
    return static_cast<std::uint32_t> (p[0]) | (static_cast<std::uint32_t> (p[1]) << 8)
         | (static_cast<std::uint32_t> (p[2]) << 16) | (static_cast<std::uint32_t> (p[3]) << 24);
}
} // namespace

bool writeWavFloat32 (const std::string& path, const AudioBuffer& buffer, double sampleRate)
{
    const int channels = buffer.numChannels();
    const int frames = buffer.numSamples();
    if (channels != 1 && channels != 2)
    {
        return false;
    }

    const std::uint32_t dataBytes = static_cast<std::uint32_t> (frames) * static_cast<std::uint32_t> (channels) * 4u;

    std::vector<std::uint8_t> bytes;
    bytes.reserve (44u + dataBytes);

    putTag (bytes, "RIFF");
    putU32 (bytes, 36u + dataBytes);
    putTag (bytes, "WAVE");

    putTag (bytes, "fmt ");
    putU32 (bytes, 16u);                                  // PCM/float fmt chunk size
    putU16 (bytes, 3u);                                   // format 3 = IEEE float
    putU16 (bytes, static_cast<std::uint16_t> (channels));
    putU32 (bytes, static_cast<std::uint32_t> (sampleRate));
    putU32 (bytes, static_cast<std::uint32_t> (sampleRate) * static_cast<std::uint32_t> (channels) * 4u);
    putU16 (bytes, static_cast<std::uint16_t> (channels * 4));
    putU16 (bytes, 32u);                                  // bits per sample

    putTag (bytes, "data");
    putU32 (bytes, dataBytes);

    for (int frame = 0; frame < frames; ++frame)
    {
        for (int channel = 0; channel < channels; ++channel)
        {
            const Sample value = buffer.channel (channel)[frame];
            std::uint8_t raw[4];
            std::memcpy (raw, &value, 4);
            bytes.insert (bytes.end(), raw, raw + 4);
        }
    }

    std::ofstream out (path, std::ios::binary | std::ios::trunc);
    if (! out)
    {
        return false;
    }
    out.write (reinterpret_cast<const char*> (bytes.data()), static_cast<std::streamsize> (bytes.size()));
    return out.good();
}

std::optional<WavData> readWav (const std::string& path)
{
    std::ifstream in (path, std::ios::binary);
    if (! in)
    {
        return std::nullopt;
    }

    const std::vector<std::uint8_t> bytes ((std::istreambuf_iterator<char> (in)), (std::istreambuf_iterator<char>()));
    if (bytes.size() < 12u || std::memcmp (bytes.data(), "RIFF", 4) != 0 || std::memcmp (bytes.data() + 8, "WAVE", 4) != 0)
    {
        return std::nullopt;
    }

    std::uint16_t audioFormat = 0;
    std::uint16_t numChannels = 0;
    std::uint16_t bitsPerSample = 0;
    std::uint32_t sampleRate = 0;
    const std::uint8_t* data = nullptr;
    std::size_t dataSize = 0;

    std::size_t pos = 12;
    while (pos + 8u <= bytes.size())
    {
        const std::uint8_t* id = bytes.data() + pos;
        const std::uint32_t chunkSize = getU32 (bytes.data() + pos + 4);
        const std::size_t body = pos + 8u;

        if (std::memcmp (id, "fmt ", 4) == 0 && body + 16u <= bytes.size())
        {
            audioFormat = getU16 (bytes.data() + body);
            numChannels = getU16 (bytes.data() + body + 2);
            sampleRate = getU32 (bytes.data() + body + 4);
            bitsPerSample = getU16 (bytes.data() + body + 14);
        }
        else if (std::memcmp (id, "data", 4) == 0)
        {
            data = bytes.data() + body;
            dataSize = std::min<std::size_t> (chunkSize, bytes.size() - body);
        }

        pos = body + chunkSize + (chunkSize & 1u);
        if (chunkSize == 0)
        {
            break;
        }
    }

    if (data == nullptr || numChannels == 0 || bitsPerSample == 0)
    {
        return std::nullopt;
    }

    const int bytesPerSample = bitsPerSample / 8;
    const std::size_t frameCount = dataSize / (static_cast<std::size_t> (bytesPerSample) * numChannels);

    WavData out;
    out.sampleRate = static_cast<double> (sampleRate);
    out.buffer.setSize (numChannels, static_cast<int> (frameCount));

    for (std::size_t frame = 0; frame < frameCount; ++frame)
    {
        for (std::uint16_t channel = 0; channel < numChannels; ++channel)
        {
            const std::uint8_t* p = data + (frame * numChannels + channel) * static_cast<std::size_t> (bytesPerSample);
            float value = 0.0f;

            if (audioFormat == 3 && bitsPerSample == 32)
            {
                std::memcpy (&value, p, 4);
            }
            else if (audioFormat == 3 && bitsPerSample == 64)
            {
                double d = 0.0;
                std::memcpy (&d, p, 8);
                value = static_cast<float> (d);
            }
            else if (audioFormat == 1 && bitsPerSample == 16)
            {
                std::int16_t v = 0;
                std::memcpy (&v, p, 2);
                value = static_cast<float> (v) / 32768.0f;
            }
            else if (audioFormat == 1 && bitsPerSample == 24)
            {
                const std::int32_t v = static_cast<std::int32_t> (p[0])
                                     | (static_cast<std::int32_t> (p[1]) << 8)
                                     | (static_cast<std::int32_t> (static_cast<std::int8_t> (p[2])) << 16);
                value = static_cast<float> (v) / 8388608.0f;
            }
            else if (audioFormat == 1 && bitsPerSample == 32)
            {
                std::int32_t v = 0;
                std::memcpy (&v, p, 4);
                value = static_cast<float> (static_cast<double> (v) / 2147483648.0);
            }
            else
            {
                return std::nullopt;
            }

            out.buffer.channel (channel)[frame] = value;
        }
    }

    return out;
}
} // namespace tune
