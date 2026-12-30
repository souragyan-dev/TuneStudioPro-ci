#pragma once

#include <algorithm>
#include <vector>

#include "tune/core/Types.h"

namespace tune
{
/**
    Planar audio buffer.

    AudioBuffer (float) holds audio the way it is stored: clips, sources, rendered files.
    MixBuffer (double) holds the engine's internal processing buffers.
*/
template <typename T>
class BasicBuffer
{
public:
    BasicBuffer() = default;

    BasicBuffer (int numChannels, int numSamples)
    {
        setSize (numChannels, numSamples);
    }

    void setSize (int numChannels, int numSamples)
    {
        channels_ = std::max (0, numChannels);
        samples_  = std::max (0, numSamples);
        data_.assign (static_cast<size_t> (channels_), std::vector<T> (static_cast<size_t> (samples_), T {}));
    }

    void clear()
    {
        for (auto& channel : data_)
        {
            std::fill (channel.begin(), channel.end(), T {});
        }
    }

    int numChannels() const noexcept { return channels_; }
    int numSamples()  const noexcept { return samples_; }

    T*       channel (int index)       noexcept { return data_[(size_t) index].data(); }
    const T* channel (int index) const noexcept { return data_[(size_t) index].data(); }

private:
    int channels_ = 0;
    int samples_  = 0;
    std::vector<std::vector<T>> data_;
};

/** Stored audio: clips and file contents are 32-bit float. */
using AudioBuffer = BasicBuffer<Sample>;

/** Engine-internal processing buffer: 64-bit float. */
using MixBuffer = BasicBuffer<Real>;
} // namespace tune
