#include <cstdlib>

#include "TestHarness.h"
#include "tune/core/Time.h"

TEST (tempo_ticks_to_samples)
{
    tune::TempoMap tempo;
    tempo.bpm = 120.0;
    const double sr = 48000.0;

    // One beat at 120 bpm is half a second = 24000 samples at 48 kHz.
    CHECK (tempo.ticksToSamples (static_cast<tune::Tick> (tune::kTicksPerQuarter), sr) == 24000);
    CHECK (tempo.samplesToTicks (24000, sr) == static_cast<tune::Tick> (tune::kTicksPerQuarter));
    CHECK (tempo.ticksToSamples (0, sr) == 0);
}

TEST (tempo_roundtrip)
{
    tune::TempoMap tempo;
    tempo.bpm = 120.0;
    const double sr = 48000.0;

    for (tune::Tick ticks : { static_cast<tune::Tick> (0), static_cast<tune::Tick> (960),
                              static_cast<tune::Tick> (3840), static_cast<tune::Tick> (15360),
                              static_cast<tune::Tick> (96000) })
    {
        const auto samples = tempo.ticksToSamples (ticks, sr);
        const auto back = tempo.samplesToTicks (samples, sr);
        CHECK (std::llabs (back - ticks) <= 1);
    }
}

TEST (tempo_seconds)
{
    tune::TempoMap tempo;
    tempo.bpm = 90.0;

    CHECK_NEAR (tempo.ticksToSeconds (4 * static_cast<tune::Tick> (tune::kTicksPerQuarter)), 4.0 * 60.0 / 90.0, 1e-12);
    CHECK (tempo.secondsToTicks (1.0) == 1440);   // 90 bpm: 1.5 beats per second = 1440 ticks
}
