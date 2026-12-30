#pragma once

#include <cmath>

#include "tune/core/Types.h"

namespace tune
{
struct TimeSignature
{
    int numerator = 4;
    int denominator = 4;
};

/**
    Maps musical time (ticks) to audio time (samples).

    Phase 0 supports a single constant tempo. The public surface is kept
    deliberately small so that a full tempo map (tempo points, time signature
    changes) can replace the internals without touching callers.
*/
struct TempoMap
{
    double bpm = kDefaultTempo;
    TimeSignature signature {};

    Real ticksPerSecond() const noexcept
    {
        return bpm * kTicksPerQuarter / 60.0;
    }

    Real secondsPerTick() const noexcept
    {
        return 1.0 / ticksPerSecond();
    }

    std::int64_t ticksToSamples (Tick ticks, double sampleRate) const noexcept
    {
        return static_cast<std::int64_t> (std::llround (static_cast<Real> (ticks) * sampleRate * 60.0
                                                         / (bpm * kTicksPerQuarter)));
    }

    Tick samplesToTicks (std::int64_t samples, double sampleRate) const noexcept
    {
        return static_cast<Tick> (std::llround (static_cast<Real> (samples) * bpm * kTicksPerQuarter
                                                / (sampleRate * 60.0)));
    }

    Real ticksToSeconds (Tick ticks) const noexcept
    {
        return static_cast<Real> (ticks) * secondsPerTick();
    }

    Tick secondsToTicks (double seconds) const noexcept
    {
        return static_cast<Tick> (std::llround (seconds * ticksPerSecond()));
    }
};
} // namespace tune
