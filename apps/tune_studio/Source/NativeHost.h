#pragma once

#include <atomic>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_gui_extra/juce_gui_extra.h>

#include "tune/audio/RealtimeMixer.h"
#include "tune/model/Project.h"

/**
    The native side of Tune Studio Pro (macOS / Windows).

    Owns the audio device through JUCE (CoreAudio, WASAPI, ASIO), runs the realtime
    C++ mixer inside the device callback, hosts VST3 / AU plugins, records takes and
    talks to the interface (embedded WebView) through a small event bridge:

        JS -> C++ : window.__JUCE__.backend.emitEvent ("ui", { type, ... })
        C++ -> JS : emitEventIfBrowserIsVisible ("host", { type, ... })
*/
class NativeHost final : private juce::AudioIODeviceCallback,
                         private juce::Timer
{
public:
    explicit NativeHost (juce::WebBrowserComponent& browserComponent);
    ~NativeHost() override;

    void handleUiEvent (const juce::var& message);

    static std::optional<juce::WebBrowserComponent::Resource> serveResource (const juce::String& urlPath);
    static juce::File findUiRoot();

private:
    // juce::AudioIODeviceCallback
    void audioDeviceIOCallbackWithContext (const float* const* inputChannelData, int numInputChannels,
                                           float* const* outputChannelData, int numOutputChannels,
                                           int numSamples, const juce::AudioIODeviceCallbackContext& context) override;
    void audioDeviceAboutToStart (juce::AudioIODevice* device) override;
    void audioDeviceStopped() override;
    void audioDeviceError (const juce::String& errorMessage) override;

    // juce::Timer: meters and transport reports to the interface
    void timerCallback() override;

    void handleProject (juce::DynamicObject& message);
    void handleSource (juce::DynamicObject& message);
    void handlePlay (juce::DynamicObject& message);
    void handleLive (juce::DynamicObject& message);
    void handleNote (juce::DynamicObject& message, bool on);
    void handlePreview (juce::DynamicObject& message);
    void handleAudioInfo();
    void handleSetAudioDevice (juce::DynamicObject& message);
    void handleScanPlugins();
    void handlePluginEditor (juce::DynamicObject& message);
    void handlePluginState (juce::DynamicObject& message);
    void handleSaveFile (juce::DynamicObject& message);
    void handleOpenFile();
    void handleRecordStart (juce::DynamicObject& message);
    void handleRecordStop();
    void handleOpenMixerWindow();
    void handleCloseMixerWindow();

    void rebuildPluginChain (const juce::var& projectRoot);
    void trackProcess (int trackIndex, float* left, float* right, int numFrames);
    void postEvent (juce::var message);
    void postTransport();
    void playOneShot (std::shared_ptr<const tune::AudioBuffer> buffer);
    void playClick();

    struct PluginInstance
    {
        juce::String insertId;
        juce::String trackId;
        std::unique_ptr<juce::AudioPluginInstance> plugin;
        bool bypassed = false;
    };

    juce::WebBrowserComponent& web;
    juce::AudioDeviceManager deviceManager;

    juce::String projectJson;
    tune::RealtimeMixer mixer;
    juce::CriticalSection mixerLock;

    std::map<std::string, tune::LivePatch> liveOverrides;
    double projectSampleRate = 48000.0;
    double projectBpm = 120.0;
    bool loopEnabled = false;
    std::int64_t loopStartSample = 0;
    std::int64_t loopEndSample = 0;

    std::atomic<bool> playing { false };
    std::atomic<std::int64_t> position { 0 };
    std::atomic<float> masterGain { 1.0f };

    // one-shot playback: library preview and metronome clicks
    juce::CriticalSection oneShotLock;
    std::shared_ptr<const tune::AudioBuffer> oneShot;
    std::atomic<std::int64_t> oneShotPosition { 0 };
    juce::String previewId;
    std::map<std::string, std::shared_ptr<const tune::AudioBuffer>> previewSources;

    // plugins (message thread owns the instances; the callback uses pluginLock)
    juce::AudioPluginFormatManager formatManager;
    juce::CriticalSection pluginLock;
    std::vector<std::unique_ptr<PluginInstance>> plugins;
    std::vector<std::vector<juce::String>> trackPluginInserts; // track index -> insert ids
    std::vector<std::unique_ptr<juce::DocumentWindow>> pluginWindows;
    std::unique_ptr<juce::DocumentWindow> mixerWindow;
    std::atomic<bool> scanning { false };

    // recording
    std::atomic<bool> recording { false };
    std::unique_ptr<tune::AudioBuffer> recordBuffer;
    std::atomic<int> recordChannels { 1 };
    std::atomic<int> recordFill { 0 };
    std::int64_t recordStartSample = 0;
    double recordSampleRate = 48000.0;

    std::unique_ptr<juce::FileChooser> fileChooser;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (NativeHost)
};
