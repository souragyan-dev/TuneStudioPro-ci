#pragma once

#include <cmath>
#include <cstdint>
#include <string>

namespace tune
{
/** Audio as stored in memory and on disk (32-bit float). */
using Sample = float;

/** Internal processing precision: everything is mixed and processed in 64-bit float. */
using Real = double;

/** Musical time in ticks (960 per quarter note). */
using Tick = std::int64_t;

inline constexpr double kTicksPerQuarter  = 960.0;
inline constexpr double kDefaultTempo     = 120.0;
inline constexpr double kDefaultSampleRate = 48000.0;
inline constexpr int    kDefaultBlockSize = 512;
inline constexpr double kPi               = 3.14159265358979323846;

/** A stable random identifier (128-bit, hex) used for project entities. */
std::string generateId();

/** Converts a decibel value to a linear gain factor. */
inline Real dbToGain (double db) noexcept
{
    return db <= -120.0 ? 0.0 : std::pow (10.0, db / 20.0);
}
} // namespace tune
