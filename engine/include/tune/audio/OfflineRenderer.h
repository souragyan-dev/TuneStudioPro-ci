#pragma once

#include <cstdint>
#include <map>
#include <memory>
#include <string>

#include "tune/audio/Buffer.h"
#include "tune/model/Project.h"

namespace tune
{
/** Supplies the audio for clip sources by key. */
class ClipSourceProvider
{
public:
    virtual ~ClipSourceProvider() = default;
    virtual std::shared_ptr<const AudioBuffer> find (const std::string& sourceKey) = 0;
};

/** In-memory sources, used by tests, offline tools and preview rendering. */
class MemorySourceProvider : public ClipSourceProvider
{
public:
    void add (std::string key, AudioBuffer buffer);
    std::shared_ptr<const AudioBuffer> find (const std::string& sourceKey) override;

private:
    std::map<std::string, std::shared_ptr<const AudioBuffer>> sources_;
};

struct RenderSettings
{
    double sampleRate = kDefaultSampleRate;
    int blockSize = kDefaultBlockSize;
    Tick rangeStart = 0;   ///< musical start of the render
    Tick rangeEnd = -1;    ///< musical end; negative means the end of the project
};

struct RenderResult
{
    AudioBuffer mix;             ///< stereo, 32-bit float; never clipped by the engine
    std::int64_t startSample = 0;///< timeline sample position of mix[0]
    int latencySamples = 0;      ///< latency of the longest path; the mix is shifted by this
};

/**
    Renders a project offline, faster than realtime.

    Phase 0 renders the arrangement: clips with sample-accurate start, clip gain,
    track volume and equal-power pan, mute/solo, and plugin delay compensation for
    the summing paths. Automation, fades and insert processing come with the mixer.
*/
RenderResult renderOffline (const Project& project, ClipSourceProvider& sources,
                            const RenderSettings& settings = {});

/** Sum of the configured insert latencies on a track. */
int computeTrackLatencySamples (const Track& track) noexcept;
} // namespace tune
