#pragma once

#include <algorithm>
#include <vector>

#include "tune/core/Types.h"

namespace tune
{
/**
    Fixed-length delay line used for plugin delay compensation (PDC).

    The delay is set once before rendering (or before a realtime run starts) and
    must be smaller than or equal to the max delay the line was prepared with.
*/
class DelayLine
{
public:
    void setDelaySamples (int delay)
    {
        delay_ = std::max (0, delay);
        const auto required = static_cast<size_t> (delay_ * 2);
        if (ring_.size() < required)
        {
            ring_.assign (required, 0.0);
        }
        std::fill (ring_.begin(), ring_.end(), 0.0);
        writePos_ = 0;
    }

    int delaySamples() const noexcept { return delay_; }

    /** Processes a block in place: every sample is delayed by delaySamples(). */
    void process (Real* data, int numSamples)
    {
        if (delay_ == 0 || ring_.empty())
        {
            return;
        }

        const int size = static_cast<int> (ring_.size());
        for (int i = 0; i < numSamples; ++i)
        {
            int readPos = writePos_ - delay_;
            if (readPos < 0)
            {
                readPos += size;
            }
            const Real delayed = ring_[(size_t) readPos];
            ring_[(size_t) writePos_] = data[i];
            writePos_ = (writePos_ + 1) % size;
            data[i] = delayed;
        }
    }

private:
    int delay_ = 0;
    int writePos_ = 0;
    std::vector<Real> ring_;
};
} // namespace tune
