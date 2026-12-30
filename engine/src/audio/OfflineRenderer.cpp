#include "tune/audio/OfflineRenderer.h"

#include <algorithm>
#include <cmath>
#include <limits>
#include <utility>
#include <vector>

#include "tune/audio/DelayLine.h"

namespace tune
{
void MemorySourceProvider::add (std::string key, AudioBuffer buffer)
{
    sources_[std::move (key)] = std::make_shared<const AudioBuffer> (std::move (buffer));
}

std::shared_ptr<const AudioBuffer> MemorySourceProvider::find (const std::string& sourceKey)
{
    const auto it = sources_.find (sourceKey);
    return it != sources_.end() ? it->second : nullptr;
}

int computeTrackLatencySamples (const Track& track) noexcept
{
    int latency = 0;
    for (const auto& slot : track.inserts)
    {
        if (! slot.bypassed)
        {
            latency += std::max (0, slot.latencySamples);
        }
    }
    return latency;
}

namespace
{
struct PreparedClip
{
    const Clip* clip = nullptr;
    std::shared_ptr<const AudioBuffer> source;
    std::int64_t startSample = 0;   ///< absolute timeline sample
    std::int64_t lengthSamples = 0;
    std::int64_t offsetSamples = 0; ///< read offset into the source
};
} // namespace

RenderResult renderOffline (const Project& project, ClipSourceProvider& sources, const RenderSettings& settings)
{
    RenderResult result;

    const double sampleRate = settings.sampleRate > 0.0 ? settings.sampleRate : project.sampleRate;
    const int blockSize = std::max (1, settings.blockSize);
    const TempoMap& tempo = project.tempo;

    const Tick rangeStart = std::max<Tick> (0, settings.rangeStart);
    const Tick rangeEnd = settings.rangeEnd >= 0 ? settings.rangeEnd : project.endTicks();

    const std::int64_t startSample = tempo.ticksToSamples (rangeStart, sampleRate);
    const std::int64_t endSample = tempo.ticksToSamples (rangeEnd, sampleRate);
    const std::int64_t total64 = std::max<std::int64_t> (0, endSample - startSample);
    const int totalSamples = static_cast<int> (std::min<std::int64_t> (total64, std::numeric_limits<int>::max()));

    result.startSample = startSample;
    result.mix.setSize (2, totalSamples);

    // --- latency and solo state ------------------------------------------------
    int maxLatency = 0;
    bool anySolo = false;
    for (const auto& track : project.tracks)
    {
        anySolo = anySolo || track.solo;
        maxLatency = std::max (maxLatency, computeTrackLatencySamples (track));
    }
    result.latencySamples = maxLatency;

    // --- resolve clip sources and convert their times to samples ---------------
    std::vector<std::vector<PreparedClip>> prepared (project.tracks.size());
    for (size_t ti = 0; ti < project.tracks.size(); ++ti)
    {
        const Track& track = project.tracks[ti];
        prepared[ti].reserve (track.clips.size());
        for (const auto& clip : track.clips)
        {
            PreparedClip pc;
            pc.clip = &clip;
            pc.source = sources.find (clip.source);
            if (pc.source == nullptr)
            {
                continue;
            }
            pc.startSample = tempo.ticksToSamples (clip.startTicks, sampleRate);
            pc.lengthSamples = tempo.ticksToSamples (clip.lengthTicks, sampleRate);
            pc.offsetSamples = tempo.ticksToSamples (clip.offsetTicks, sampleRate);
            prepared[ti].push_back (std::move (pc));
        }
    }

    std::vector<DelayLine> delays (project.tracks.size());
    for (size_t ti = 0; ti < project.tracks.size(); ++ti)
    {
        // Phase 0 does not run insert processing yet, so a track's insert latency is
        // simulated here alongside its compensation: every path is delayed by
        // maxLatency (plugin latency + compensation) and the read position is advanced
        // by maxLatency, which puts the mix back on the timeline grid.
        delays[ti].setDelaySamples (maxLatency);
    }

    MixBuffer master (2, blockSize);
    MixBuffer trackBuffer (2, blockSize);

    const std::int64_t totalRender = static_cast<std::int64_t> (totalSamples) + maxLatency;
    Sample* outL = result.mix.channel (0);
    Sample* outR = result.mix.channel (1);

    for (std::int64_t position = 0; position < totalRender; position += blockSize)
    {
        const int n = static_cast<int> (std::min<std::int64_t> (blockSize, totalRender - position));
        const std::int64_t blockStart = startSample + position;
        master.clear();

        for (size_t ti = 0; ti < project.tracks.size(); ++ti)
        {
            const Track& track = project.tracks[ti];
            const bool audible = ! track.mute && (! anySolo || track.solo);
            if (! audible)
            {
                continue;
            }

            trackBuffer.clear();

            // Clips -> track buffer (mono sources feed both sides, stereo sources keep their sides)
            for (const auto& pc : prepared[ti])
            {
                const std::int64_t clipStart = pc.startSample;
                const std::int64_t clipEnd = pc.startSample + pc.lengthSamples;
                const std::int64_t from = std::max (blockStart, clipStart);
                const std::int64_t to = std::min (blockStart + n, clipEnd);
                if (to <= from || pc.source == nullptr)
                {
                    continue;
                }

                const AudioBuffer& source = *pc.source;
                const int sourceChannels = std::min (2, source.numChannels());
                const int sourceLength = source.numSamples();
                const Real clipGain = static_cast<Real> (pc.clip->gain);
                const int destOffset = static_cast<int> (from - blockStart);
                const int count = static_cast<int> (to - from);

                Real* left = trackBuffer.channel (0);
                Real* right = trackBuffer.channel (1);

                if (sourceChannels == 1)
                {
                    const auto* src = source.channel (0);
                    for (int i = 0; i < count; ++i)
                    {
                        const std::int64_t sourceIndex = pc.offsetSamples + (from - clipStart) + i;
                        if (sourceIndex < 0 || sourceIndex >= sourceLength)
                        {
                            continue;
                        }
                        const Real value = static_cast<Real> (src[sourceIndex]) * clipGain;
                        left[destOffset + i] += value;
                        right[destOffset + i] += value;
                    }
                }
                else
                {
                    const auto* srcL = source.channel (0);
                    const auto* srcR = source.channel (1);
                    for (int i = 0; i < count; ++i)
                    {
                        const std::int64_t sourceIndex = pc.offsetSamples + (from - clipStart) + i;
                        if (sourceIndex < 0 || sourceIndex >= sourceLength)
                        {
                            continue;
                        }
                        left[destOffset + i] += static_cast<Real> (srcL[sourceIndex]) * clipGain;
                        right[destOffset + i] += static_cast<Real> (srcR[sourceIndex]) * clipGain;
                    }
                }
            }

            // Track volume and equal-power pan
            const Real gain = dbToGain (track.volumeDb);
            const Real angle = (std::clamp (track.pan, -1.0, 1.0) + 1.0) * 0.25 * kPi;
            const Real gainLeft = gain * std::cos (angle);
            const Real gainRight = gain * std::sin (angle);

            Real* left = trackBuffer.channel (0);
            Real* right = trackBuffer.channel (1);
            for (int i = 0; i < n; ++i)
            {
                left[i] *= gainLeft;
                right[i] *= gainRight;
            }

            // Plugin delay compensation: shorter paths wait for the longest one
            delays[ti].process (left, n);
            delays[ti].process (right, n);

            Real* masterLeft = master.channel (0);
            Real* masterRight = master.channel (1);
            for (int i = 0; i < n; ++i)
            {
                masterLeft[i] += left[i];
                masterRight[i] += right[i];
            }
        }

        for (int i = 0; i < n; ++i)
        {
            const std::int64_t outIndex = position + i - maxLatency;
            if (outIndex >= 0 && outIndex < totalSamples)
            {
                outL[outIndex] = static_cast<Sample> (master.channel (0)[i]);
                outR[outIndex] = static_cast<Sample> (master.channel (1)[i]);
            }
        }
    }

    return result;
}
} // namespace tune
