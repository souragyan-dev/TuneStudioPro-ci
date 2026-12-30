#include "TestHarness.h"
#include "tune/model/Project.h"

using namespace tune;

TEST (project_json_roundtrip)
{
    Project project;
    project.name = "Session 1";
    project.sampleRate = 44100.0;
    project.tempo.bpm = 96.0;

    Track track;
    track.id = generateId();
    track.name = "Vox";
    track.kind = TrackKind::Audio;
    track.volumeDb = -3.0;
    track.pan = 0.2;
    track.solo = true;

    Clip clip;
    clip.id = generateId();
    clip.name = "take 3";
    clip.source = "media/vox_take3.wav";
    clip.startTicks = 1920;
    clip.lengthTicks = 7680;
    clip.offsetTicks = 480;
    clip.gain = 0.75;
    track.clips.push_back (clip);

    PluginSlot slot;
    slot.id = generateId();
    slot.name = "Tune EQ";
    slot.format = "CLAP";
    slot.bypassed = true;
    slot.latencySamples = 64;
    track.inserts.push_back (slot);

    project.tracks.push_back (track);

    const std::string text = projectToJson (project);
    const auto restored = projectFromJson (text);

    CHECK (restored.has_value());
    if (restored.has_value())
    {
        CHECK (restored->name == "Session 1");
        CHECK_NEAR (restored->sampleRate, 44100.0, 1e-9);
        CHECK_NEAR (restored->tempo.bpm, 96.0, 1e-12);
        CHECK (restored->tracks.size() == 1);

        if (restored->tracks.size() == 1)
        {
            const auto& t = restored->tracks[0];
            CHECK (t.name == "Vox");
            CHECK (t.kind == TrackKind::Audio);
            CHECK_NEAR (t.volumeDb, -3.0, 1e-12);
            CHECK_NEAR (t.pan, 0.2, 1e-12);
            CHECK (t.solo == true);
            CHECK (t.mute == false);
            CHECK (t.clips.size() == 1);
            if (t.clips.size() == 1)
            {
                CHECK (t.clips[0].source == "media/vox_take3.wav");
                CHECK (t.clips[0].startTicks == 1920);
                CHECK (t.clips[0].lengthTicks == 7680);
                CHECK (t.clips[0].offsetTicks == 480);
                CHECK_NEAR (t.clips[0].gain, 0.75, 1e-12);
            }
            CHECK (t.inserts.size() == 1);
            if (t.inserts.size() == 1)
            {
                CHECK (t.inserts[0].format == "CLAP");
                CHECK (t.inserts[0].bypassed == true);
                CHECK (t.inserts[0].latencySamples == 64);
            }
        }

        // Saving a restored project must produce the same file.
        CHECK (projectToJson (*restored) == text);
    }
}

TEST (project_end_ticks_and_invalid_input)
{
    Project project;
    CHECK (project.endTicks() == 0);

    Track track;
    Clip a;
    a.startTicks = 960;
    a.lengthTicks = 960;
    Clip b;
    b.startTicks = 5760;
    b.lengthTicks = 1920;
    track.clips = { a, b };
    project.tracks = { track };

    CHECK (project.endTicks() == 7680);

    CHECK (! projectFromJson ("{ not json").has_value());
    CHECK (! projectFromJson ("{\"schemaVersion\": 999}").has_value());
    CHECK (! projectFromJson ("{\"schemaVersion\": 0}").has_value());
    CHECK (projectFromJson ("{\"schemaVersion\": 1}").has_value());
}
