#include "NativeHost.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <thread>

#include "tune/audio/WavFile.h"

namespace
{
constexpr double kTicksPerQuarter = 960.0;

double ticksToSamples (double ticks, double bpm, double sampleRate)
{
    return ticks * sampleRate * 60.0 / ((bpm > 0.0 ? bpm : 120.0) * kTicksPerQuarter);
}

juce::String mimeForPath (const juce::String& path)
{
    if (path.endsWith (".html")) return "text/html";
    if (path.endsWith (".css"))  return "text/css";
    if (path.endsWith (".js"))   return "text/javascript";
    if (path.endsWith (".svg"))  return "image/svg+xml";
    if (path.endsWith (".json")) return "application/json";
    if (path.endsWith (".png"))  return "image/png";
    return "application/octet-stream";
}

/** Decodes base64 text into a memory block (works across JUCE versions). */
juce::MemoryBlock decodeBase64 (const juce::String& text)
{
    juce::MemoryBlock block;
    juce::MemoryOutputStream stream (block, false);
    juce::Base64::convertFromBase64 (stream, text);
    return block;
}
} // namespace

class MixerContent final : public juce::Component
{
public:
    MixerContent()
        : web (makeOptions())
    {
        addAndMakeVisible (web);
        auto root = juce::WebBrowserComponent::getResourceProviderRoot();
        if (! root.endsWithChar ('/'))
            root << '/';
        web.goToURL (root + "index.html?mixer=1");
    }

    void resized() override { web.setBounds (getLocalBounds()); }

private:
    static juce::WebBrowserComponent::Options makeOptions()
    {
        return juce::WebBrowserComponent::Options{}
            .withBackend (juce::WebBrowserComponent::Options::Backend::webview2)
            .withNativeIntegrationEnabled()
            .withKeepPageLoadedWhenBrowserIsHidden()
            .withResourceProvider ([] (const juce::String& url) { return NativeHost::serveResource (url); });
    }

    juce::WebBrowserComponent web;
};

class MixerWindow final : public juce::DocumentWindow
{
public:
    explicit MixerWindow (juce::Rectangle<int> bounds)
        : juce::DocumentWindow ("Tune Mixer", juce::Colour (0xff0d0e10), juce::DocumentWindow::allButtons)
    {
        setUsingNativeTitleBar (true);
        setContentOwned (new MixerContent(), true);
        setResizable (true, true);
        setBounds (bounds);
        setVisible (true);
    }

    void closeButtonPressed() override { setVisible (false); }

private:
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (MixerWindow)
};

//==============================================================================
juce::File NativeHost::findUiRoot()
{
    const auto exeDir = juce::File::getSpecialLocation (juce::File::currentExecutableFile).getParentDirectory();

   #if JUCE_MAC
    const auto resources = juce::File::getSpecialLocation (juce::File::currentApplicationFile)
                               .getChildFile ("Contents").getChildFile ("Resources");
    if (resources.getChildFile ("index.html").existsAsFile())
        return resources;
   #endif

    if (exeDir.getChildFile ("index.html").existsAsFile() && exeDir.getChildFile ("ui").isDirectory())
        return exeDir;

    auto dir = exeDir;
    for (int i = 0; i < 10; ++i)
    {
        if (dir.getChildFile ("index.html").existsAsFile() && dir.getChildFile ("ui").getChildFile ("js").isDirectory())
            return dir;
        const auto parent = dir.getParentDirectory();
        if (parent == dir)
            break;
        dir = parent;
    }
    return exeDir;
}

std::optional<juce::WebBrowserComponent::Resource> NativeHost::serveResource (const juce::String& urlPath)
{
    static const juce::File uiRoot = findUiRoot();

    juce::String path = urlPath;
    if (path.isEmpty() || path == "/")
        path = "/index.html";
    if (path.startsWithChar ('/'))
        path = path.substring (1);
    if (path.contains ("?"))
        path = path.upToFirstOccurrenceOf ("?", false, false);
    if (path.isEmpty() || path.contains (".."))
        return std::nullopt;

    const auto file = uiRoot.getChildFile (path);
    if (! file.existsAsFile())
        return std::nullopt;

    juce::MemoryBlock block;
    if (! file.loadFileAsData (block))
        return std::nullopt;

    juce::WebBrowserComponent::Resource resource;
    const auto* bytes = static_cast<const std::byte*> (block.getData());
    resource.data.assign (bytes, bytes + block.getSize());
    resource.mimeType = mimeForPath (path);
    return resource;
}

//==============================================================================
NativeHost::NativeHost (juce::WebBrowserComponent& browserComponent)
    : web (browserComponent)
{
    mixer.prepare (48000.0);
    mixer.trackProcessor = [this] (int index, float* left, float* right, int frames)
    {
        trackProcess (index, left, right, frames);
    };

    juce::addHeadlessDefaultFormatsToManager (formatManager);

    const auto error = deviceManager.initialiseWithDefaultDevices (0, 2);
    if (error.isNotEmpty())
        DBG ("Audio device: " << error);

    deviceManager.addAudioCallback (this);
    startTimerHz (20);
}

NativeHost::~NativeHost()
{
    stopTimer();
    recording.store (false);
    deviceManager.removeAudioCallback (this);
    deviceManager.closeAudioDevice();
    pluginWindows.clear();
    mixerWindow = nullptr;
    plugins.clear();
}

//==============================================================================
void NativeHost::handleUiEvent (const juce::var& message)
{
    auto* object = message.getDynamicObject();
    if (object == nullptr)
        return;

    const auto type = object->getProperty ("type").toString();

    if (type == "project")        handleProject (*object);
    else if (type == "source")    handleSource (*object);
    else if (type == "play")      handlePlay (*object);
    else if (type == "pause")     { playing.store (false); postTransport(); }
    else if (type == "stop")
    {
        playing.store (false);
        position.store (static_cast<juce::int64> (object->getProperty ("position")));
        { const juce::ScopedLock lock (mixerLock); mixer.clearLiveNotes(); }
        postTransport();
    }
    else if (type == "seek")
    {
        position.store (static_cast<juce::int64> (object->getProperty ("position")));
        { const juce::ScopedLock lock (mixerLock); mixer.clearLiveNotes(); }
    }
    else if (type == "live")      handleLive (*object);
    else if (type == "liveMaster")
    {
        const juce::ScopedLock lock (mixerLock);
        mixer.setLiveParameters (static_cast<double> (object->getProperty ("volumeDb")), 0.0);
    }
    else if (type == "noteOn")    handleNote (*object, true);
    else if (type == "noteOff")   handleNote (*object, false);
    else if (type == "preview")   handlePreview (*object);
    else if (type == "click")     playClick();
    else if (type == "audioInfo") handleAudioInfo();
    else if (type == "setAudioDevice") handleSetAudioDevice (*object);
    else if (type == "scanPlugins")    handleScanPlugins();
    else if (type == "pluginEditor")   handlePluginEditor (*object);
    else if (type == "pluginState")    handlePluginState (*object);
    else if (type == "saveFile")       handleSaveFile (*object);
    else if (type == "openFile")       handleOpenFile();
    else if (type == "recordStart")    handleRecordStart (*object);
    else if (type == "recordStop")     handleRecordStop();
    else if (type == "openMixerWindow") handleOpenMixerWindow();
    else if (type == "closeMixerWindow") handleCloseMixerWindow();
}

void NativeHost::handleOpenMixerWindow()
{
    if (mixerWindow != nullptr)
    {
        mixerWindow->setVisible (true);
        mixerWindow->toFront (true);
        return;
    }

    juce::Rectangle<int> target;
    const auto mainBounds = web.getScreenBounds();
    const auto& displays = juce::Desktop::getInstance().getDisplays().displays;
    for (const auto& display : displays)
    {
        if (! display.userArea.intersects (mainBounds))
        {
            target = display.userArea;
            break;
        }
    }
    if (target.isEmpty())
    {
        if (displays.size() > 1)
            target = displays.getReference (displays.size() - 1).userArea;
        else if (! displays.isEmpty())
            target = displays.getReference (0).userArea.withSizeKeepingCentre (1100, 760);
        else
            target = juce::Rectangle<int> (120, 80, 1100, 760);
    }
    mixerWindow = std::make_unique<MixerWindow> (target);
}

void NativeHost::handleCloseMixerWindow()
{
    if (mixerWindow != nullptr)
        mixerWindow->setVisible (false);
}

void NativeHost::handlePlay (juce::DynamicObject& message)
{
    position.store (static_cast<juce::int64> (message.getProperty ("position")));
    { const juce::ScopedLock lock (mixerLock); mixer.clearLiveNotes(); }
    playing.store (true);
    postTransport();
}

void NativeHost::handleSource (juce::DynamicObject& message)
{
    const auto id = message.getProperty ("id").toString();
    const auto channels = message.getProperty ("channels");
    if (id.isEmpty() || ! channels.isArray())
        return;

    const int numChannels = channels.size();
    std::vector<juce::MemoryBlock> blocks;
    blocks.reserve (static_cast<size_t> (numChannels));

    int frames = 0;
    for (int c = 0; c < numChannels; ++c)
    {
        blocks.push_back (decodeBase64 (channels[c].toString()));
        frames = juce::jmax (frames, static_cast<int> (blocks.back().getSize() / sizeof (float)));
    }
    if (frames <= 0)
        return;

    auto buffer = std::make_shared<tune::AudioBuffer> (numChannels, frames);
    for (int c = 0; c < numChannels; ++c)
    {
        const auto available = static_cast<int> (blocks[static_cast<size_t> (c)].getSize() / sizeof (float));
        const int copied = juce::jmin (frames, available);
        std::memcpy (buffer->channel (c), blocks[static_cast<size_t> (c)].getData(), static_cast<size_t> (copied) * sizeof (float));
    }

    const juce::ScopedLock lock (mixerLock);
    mixer.setSource (id.toStdString(), buffer);
    previewSources[id.toStdString()] = buffer;
}

void NativeHost::handleProject (juce::DynamicObject& message)
{
    projectJson = message.getProperty ("json").toString();
    liveOverrides.clear();

    auto parsedProject = tune::projectFromJson (projectJson.toStdString());
    if (! parsedProject.has_value())
        return;

    projectSampleRate = parsedProject->sampleRate > 0.0 ? parsedProject->sampleRate : 48000.0;
    projectBpm = parsedProject->tempo.bpm > 0.0 ? parsedProject->tempo.bpm : 120.0;

    const auto root = juce::JSON::parse (projectJson);
    if (root.isObject())
    {
        const auto loop = root.getProperty (juce::Identifier ("loop"), juce::var());
        loopEnabled = static_cast<bool> (loop.getProperty (juce::Identifier ("enabled"), false));
        loopStartSample = static_cast<std::int64_t> (std::llround (ticksToSamples (static_cast<double> (loop.getProperty (juce::Identifier ("startTicks"), 0.0)), projectBpm, projectSampleRate)));
        loopEndSample = static_cast<std::int64_t> (std::llround (ticksToSamples (static_cast<double> (loop.getProperty (juce::Identifier ("endTicks"), 0.0)), projectBpm, projectSampleRate)));
    }

    {
        const juce::ScopedLock lock (mixerLock);
        mixer.setProject (*parsedProject);
    }
    rebuildPluginChain (root);
}

void NativeHost::handleLive (juce::DynamicObject& message)
{
    const auto trackId = message.getProperty ("trackId").toString();
    const auto patch = message.getProperty ("patch");
    auto* patchObject = patch.getDynamicObject();
    if (trackId.isEmpty() || patchObject == nullptr)
        return;

    auto& live = liveOverrides[trackId.toStdString()];
    for (const auto& property : patchObject->getProperties())
    {
        if (property.name == juce::Identifier ("volumeDb")) { live.hasVolume = true; live.volumeDb = static_cast<double> (property.value); }
        else if (property.name == juce::Identifier ("pan")) { live.hasPan = true; live.pan = static_cast<double> (property.value); }
        else if (property.name == juce::Identifier ("mute")) { live.hasMute = true; live.mute = static_cast<bool> (property.value); }
        else if (property.name == juce::Identifier ("solo")) { live.hasSolo = true; live.solo = static_cast<bool> (property.value); }
    }

    const juce::ScopedLock lock (mixerLock);
    mixer.applyLive (trackId.toStdString(), live);
}

void NativeHost::handleNote (juce::DynamicObject& message, bool on)
{
    const auto trackId = message.getProperty ("trackId").toString();
    const int pitch = static_cast<int> (message.getProperty ("pitch"));
    const double velocity = static_cast<double> (message.getProperty ("velocity"));
    const juce::ScopedLock lock (mixerLock);
    if (on)
        mixer.noteOn (trackId.toStdString(), pitch, velocity > 0.0 ? velocity : 0.8, position.load());
    else
        mixer.noteOff (trackId.toStdString(), pitch, position.load());
}

void NativeHost::handlePreview (juce::DynamicObject& message)
{
    const auto id = message.getProperty ("id").toString();
    if (previewId == id)
    {
        previewId.clear();
        return;
    }

    previewId = id;
    const auto it = previewSources.find (id.toStdString());
    if (it != previewSources.end())
        playOneShot (it->second);
}

//==============================================================================
void NativeHost::handleAudioInfo()
{
    auto* object = new juce::DynamicObject();
    object->setProperty ("type", "audioInfo");

    juce::Array<juce::var> outputs, inputs, rates, buffers;
    juce::String currentOutput, currentInput;
    double latencyMs = 0.0;

    const auto setup = deviceManager.getAudioDeviceSetup();
    currentOutput = setup.outputDeviceName;
    currentInput = setup.inputDeviceName;

    if (auto* device = deviceManager.getCurrentAudioDevice())
    {
        const double sr = device->getCurrentSampleRate() > 0.0 ? device->getCurrentSampleRate() : 48000.0;
        latencyMs = (static_cast<double> (device->getOutputLatencyInSamples()) + static_cast<double> (device->getInputLatencyInSamples())) * 1000.0 / sr;
        for (auto rate : device->getAvailableSampleRates())
            rates.add (rate);
        for (auto size : device->getAvailableBufferSizes())
            buffers.add (size);
        object->setProperty ("sampleRate", sr);
        object->setProperty ("bufferSize", device->getCurrentBufferSizeSamples());
    }

    for (int i = 0; i < deviceManager.getAvailableDeviceTypes().size(); ++i)
    {
        auto* type = deviceManager.getAvailableDeviceTypes().getUnchecked (i);
        if (type == nullptr)
            continue;
        type->scanForDevices();
        for (const auto& name : type->getDeviceNames (false))
        {
            auto* d = new juce::DynamicObject();
            d->setProperty ("name", name);
            d->setProperty ("type", type->getTypeName());
            outputs.add (juce::var (d));
        }
        for (const auto& name : type->getDeviceNames (true))
        {
            auto* d = new juce::DynamicObject();
            d->setProperty ("name", name);
            d->setProperty ("type", type->getTypeName());
            inputs.add (juce::var (d));
        }
    }

    object->setProperty ("outputDevices", juce::var (outputs));
    object->setProperty ("inputDevices", juce::var (inputs));
    object->setProperty ("availableSampleRates", juce::var (rates));
    object->setProperty ("availableBufferSizes", juce::var (buffers));
    object->setProperty ("currentOutput", currentOutput);
    object->setProperty ("currentInput", currentInput);
    object->setProperty ("latencyMs", latencyMs);
    postEvent (juce::var (object));
}

void NativeHost::handleSetAudioDevice (juce::DynamicObject& message)
{
    auto setup = deviceManager.getAudioDeviceSetup();
    const auto outputName = message.getProperty ("outputDevice").toString();
    if (outputName.isNotEmpty())
        setup.outputDeviceName = outputName;
    if (message.hasProperty (juce::Identifier ("inputDevice")))
        setup.inputDeviceName = message.getProperty ("inputDevice").toString();
    const double sr = static_cast<double> (message.getProperty ("sampleRate"));
    if (sr > 0.0)
        setup.sampleRate = sr;
    const int buffer = static_cast<int> (message.getProperty ("bufferSize"));
    if (buffer > 0)
        setup.bufferSize = buffer;
    if (setup.outputDeviceName.isNotEmpty())
    {
        const auto error = deviceManager.setAudioDeviceSetup (setup, true);
        if (error.isNotEmpty())
            DBG ("Audio device setup: " << error);
    }
    handleAudioInfo();
}

//==============================================================================
void NativeHost::handleScanPlugins()
{
    if (scanning.exchange (true))
        return;

    std::thread ([this]
    {
        juce::Array<juce::PluginDescription> found;
        for (int i = 0; i < formatManager.getNumFormats(); ++i)
        {
            auto* format = formatManager.getFormat (i);
            if (format == nullptr || ! format->canScanForPlugins())
                continue;
            const auto formatName = format->getName();
            juce::String wildcard = "*";
            if (formatName.containsIgnoreCase ("VST3")) wildcard = "*.vst3";
            else if (formatName.containsIgnoreCase ("AudioUnit") || formatName.contains ("AU")) wildcard = "*.component";
            else if (formatName.containsIgnoreCase ("VST")) wildcard = "*.dll;*.so;*.dylib";
            const auto searchPath = format->getDefaultLocationsToSearch();
            for (int p = 0; p < searchPath.getNumPaths(); ++p)
            {
                const auto directory = searchPath[p];
                if (! directory.isDirectory())
                    continue;
                juce::Array<juce::File> files;
                directory.findChildFiles (files, juce::File::findFilesAndDirectories, true, wildcard);
                for (const auto& file : files)
                {
                    juce::OwnedArray<juce::PluginDescription> types;
                    format->findAllTypesForFile (types, file.getFullPathName());
                    for (auto* description : types)
                        if (description != nullptr)
                            found.add (*description);
                }
            }
        }

        juce::MessageManager::callAsync ([this, found]
        {
            juce::Array<juce::var> list;
            for (const auto& description : found)
            {
                auto* item = new juce::DynamicObject();
                item->setProperty ("pluginId", description.createIdentifierString());
                item->setProperty ("name", description.name);
                item->setProperty ("manufacturer", description.manufacturerName);
                item->setProperty ("format", description.pluginFormatName);
                if (const auto xml = description.createXml())
                    item->setProperty ("descriptor", xml->toString());
                list.add (juce::var (item));
            }
            auto* message = new juce::DynamicObject();
            message->setProperty ("type", "plugins");
            message->setProperty ("list", juce::var (list));
            postEvent (juce::var (message));
            scanning.store (false);
        });
    }).detach();
}

void NativeHost::rebuildPluginChain (const juce::var& projectRoot)
{
    const juce::ScopedLock lock (pluginLock);
    pluginWindows.clear();
    plugins.clear();
    trackPluginInserts.clear();

    const auto tracks = projectRoot.getProperty (juce::Identifier ("tracks"), juce::var());
    auto* trackArray = tracks.getArray();
    if (trackArray == nullptr)
        return;

    const double sr = projectSampleRate > 0.0 ? projectSampleRate : 48000.0;
    const int blockSize = 512;

    for (int ti = 0; ti < trackArray->size(); ++ti)
    {
        const auto& track = (*trackArray)[ti];
        std::vector<juce::String> ids;
        const auto insertsVar = track.getProperty (juce::Identifier ("inserts"), juce::var());
        if (auto* inserts = insertsVar.getArray())
        {
            for (int ii = 0; ii < inserts->size(); ++ii)
            {
                const auto& insert = (*inserts)[ii];
                if (insert.getProperty (juce::Identifier ("type"), juce::var()).toString() != "plugin")
                    continue;
                const auto insertId = insert.getProperty (juce::Identifier ("id"), juce::var()).toString();
                ids.push_back (insertId);

                const auto descriptorText = insert.getProperty (juce::Identifier ("descriptor"), juce::var()).toString();
                if (descriptorText.isEmpty())
                    continue;
                const auto xml = juce::parseXML (descriptorText);
                if (xml == nullptr)
                    continue;
                juce::PluginDescription description;
                description.loadFromXml (*xml);

                juce::String error;
                auto instance = formatManager.createPluginInstance (description, sr, blockSize, error);
                if (instance == nullptr)
                {
                    DBG ("Plugin: " << error);
                    continue;
                }
                instance->enableAllBuses();
                const auto stateText = insert.getProperty (juce::Identifier ("state"), juce::var()).toString();
                if (stateText.isNotEmpty())
                {
                    const juce::MemoryBlock state = decodeBase64 (stateText);
                    instance->setStateInformation (state.getData(), static_cast<int> (state.getSize()));
                }
                instance->prepareToPlay (sr, blockSize);

                auto plugin = std::make_unique<PluginInstance>();
                plugin->insertId = insertId;
                plugin->trackId = track.getProperty (juce::Identifier ("id"), juce::var()).toString();
                plugin->bypassed = static_cast<bool> (insert.getProperty (juce::Identifier ("bypassed"), false));
                plugin->plugin = std::move (instance);
                plugins.push_back (std::move (plugin));
            }
        }
        trackPluginInserts.push_back (std::move (ids));
    }
}

void NativeHost::trackProcess (int trackIndex, float* left, float* right, int numFrames)
{
    if (trackIndex < 0 || trackIndex >= static_cast<int> (trackPluginInserts.size()))
        return;

    const juce::ScopedTryLock lock (pluginLock);
    if (! lock.isLocked() || plugins.empty())
        return;

    const auto& ids = trackPluginInserts[static_cast<size_t> (trackIndex)];
    if (ids.empty())
        return;

    float* channels[2] = { left, right };
    juce::AudioBuffer<float> buffer;
    buffer.setDataToReferTo (channels, 2, numFrames);
    juce::MidiBuffer midi;

    for (const auto& id : ids)
    {
        for (auto& instance : plugins)
        {
            if (instance == nullptr || instance->insertId != id || instance->plugin == nullptr || instance->bypassed)
                continue;
            instance->plugin->processBlock (buffer, midi);
        }
    }
}

void NativeHost::handlePluginEditor (juce::DynamicObject& message)
{
    const auto insertId = message.getProperty ("insertId").toString();
    juce::AudioPluginInstance* instance = nullptr;
    {
        const juce::ScopedLock lock (pluginLock);
        for (auto& plugin : plugins)
            if (plugin != nullptr && plugin->insertId == insertId)
                instance = plugin->plugin.get();
    }
    if (instance == nullptr)
        return;

    auto* editor = instance->createEditorIfNeeded();
    if (editor == nullptr)
        return;

    class PluginWindow final : public juce::DocumentWindow
    {
    public:
        PluginWindow (juce::AudioProcessorEditor* editorToOwn, const juce::String& name)
            : juce::DocumentWindow (name, juce::Colour (0xff15171a), juce::DocumentWindow::closeButton)
        {
            setUsingNativeTitleBar (true);
            setContentOwned (editorToOwn, true);
            setResizable (true, true);
            centreWithSize (juce::jmax (getWidth(), 300), juce::jmax (getHeight(), 200));
            setVisible (true);
        }
        void closeButtonPressed() override { setVisible (false); }
    };

    pluginWindows.push_back (std::make_unique<PluginWindow> (editor, instance->getName()));
}

void NativeHost::handlePluginState (juce::DynamicObject& message)
{
    const auto insertId = message.getProperty ("insertId").toString();
    const juce::ScopedLock lock (pluginLock);
    for (auto& plugin : plugins)
    {
        if (plugin == nullptr || plugin->insertId != insertId || plugin->plugin == nullptr)
            continue;
        juce::MemoryBlock state;
        plugin->plugin->getStateInformation (state);
        auto* object = new juce::DynamicObject();
        object->setProperty ("type", "pluginState");
        object->setProperty ("insertId", insertId);
        object->setProperty ("state", juce::Base64::toBase64 (state.getData(), state.getSize()));
        postEvent (juce::var (object));
        return;
    }
}

//==============================================================================
void NativeHost::handleSaveFile (juce::DynamicObject& message)
{
    const auto name = message.getProperty ("name").toString();
    const auto base64 = message.getProperty ("data").toString();
    const juce::MemoryBlock decoded = decodeBase64 (base64);
    auto block = std::make_shared<juce::MemoryBlock> (decoded);

    const auto suggested = juce::File::getSpecialLocation (juce::File::userDocumentsDirectory)
                               .getChildFile (name.isNotEmpty() ? name : juce::String ("mixdown.wav"));

    fileChooser = std::make_unique<juce::FileChooser> ("Save", suggested);
    fileChooser->launchAsync (juce::FileBrowserComponent::saveMode
                                | juce::FileBrowserComponent::canSelectFiles
                                | juce::FileBrowserComponent::warnAboutOverwriting,
                              [block] (const juce::FileChooser& chooser)
                              {
                                  const auto file = chooser.getResult();
                                  if (file != juce::File())
                                      file.replaceWithData (block->getData(), block->getSize());
                              });
}

void NativeHost::handleOpenFile()
{
    const auto start = juce::File::getSpecialLocation (juce::File::userDocumentsDirectory);
    fileChooser = std::make_unique<juce::FileChooser> ("Open project", start, "*");
    fileChooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                              [this] (const juce::FileChooser& chooser)
                              {
                                  const auto file = chooser.getResult();
                                  if (file == juce::File())
                                      return;
                                  juce::MemoryBlock block;
                                  if (! file.loadFileAsData (block))
                                      return;
                                  auto* object = new juce::DynamicObject();
                                  object->setProperty ("type", "fileContent");
                                  object->setProperty ("name", file.getFileName());
                                  object->setProperty ("data", juce::Base64::toBase64 (block.getData(), block.getSize()));
                                  postEvent (juce::var (object));
                              });
}

//==============================================================================
void NativeHost::handleRecordStart (juce::DynamicObject& message)
{
    const int channels = juce::jlimit (1, 2, static_cast<int> (message.getProperty ("channels")));
    auto* device = deviceManager.getCurrentAudioDevice();
    if (device == nullptr)
        return;

    auto setup = deviceManager.getAudioDeviceSetup();
    if (setup.inputDeviceName.isEmpty())
    {
        if (auto* type = deviceManager.getCurrentDeviceTypeObject())
        {
            type->scanForDevices();
            const int defaultIndex = type->getDefaultDeviceIndex (true);
            const auto names = type->getDeviceNames (true);
            if (defaultIndex >= 0 && defaultIndex < names.size())
                setup.inputDeviceName = names[defaultIndex];
        }
    }
    if (setup.inputDeviceName.isNotEmpty())
    {
        setup.useDefaultInputChannels = true;
        deviceManager.setAudioDeviceSetup (setup, true);
        device = deviceManager.getCurrentAudioDevice();
    }
    if (device == nullptr)
        return;

    const double sr = device->getCurrentSampleRate() > 0.0 ? device->getCurrentSampleRate() : 48000.0;
    recordBuffer = std::make_unique<tune::AudioBuffer> (channels, static_cast<int> (sr * 180.0));
    recordChannels.store (channels);
    recordFill.store (0);
    recordSampleRate = sr;
    recordStartSample = position.load();
    recording.store (true);
}

void NativeHost::handleRecordStop()
{
    recording.store (false);
    const int fill = recordFill.load();
    auto buffer = std::move (recordBuffer);
    if (buffer == nullptr || fill <= 0)
    {
        auto* done = new juce::DynamicObject();
        done->setProperty ("type", "recorded");
        postEvent (juce::var (done));
        return;
    }

    const int channels = recordChannels.load();
    tune::AudioBuffer trimmed (channels, fill);
    for (int c = 0; c < channels; ++c)
        std::memcpy (trimmed.channel (c), buffer->channel (c), static_cast<size_t> (fill) * sizeof (float));

    const auto file = juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("tune_take.wav");
    file.deleteFile();
    tune::writeWavFloat32 (file.getFullPathName().toStdString(), trimmed, recordSampleRate);

    juce::MemoryBlock bytes;
    if (! file.loadFileAsData (bytes))
        return;

    auto* object = new juce::DynamicObject();
    object->setProperty ("type", "recordedTake");
    object->setProperty ("data", juce::Base64::toBase64 (bytes.getData(), bytes.getSize()));
    object->setProperty ("startSample", static_cast<juce::int64> (recordStartSample));
    postEvent (juce::var (object));
}

//==============================================================================
void NativeHost::playOneShot (std::shared_ptr<const tune::AudioBuffer> buffer)
{
    const juce::ScopedLock lock (oneShotLock);
    oneShot = std::move (buffer);
    oneShotPosition.store (0);
}

void NativeHost::playClick()
{
    const double sr = deviceManager.getCurrentAudioDevice() != nullptr ? deviceManager.getCurrentAudioDevice()->getCurrentSampleRate() : 48000.0;
    const int frames = static_cast<int> (sr * 0.05);
    auto click = std::make_shared<tune::AudioBuffer> (1, frames);
    auto* data = click->channel (0);
    for (int i = 0; i < frames; ++i)
    {
        const double t = static_cast<double> (i) / (sr > 0.0 ? sr : 48000.0);
        data[i] = static_cast<float> (std::sin (2.0 * juce::MathConstants<double>::pi * 1500.0 * t) * std::exp (-t * 90.0) * 0.5);
    }
    playOneShot (click);
}

void NativeHost::postEvent (juce::var message)
{
    web.emitEventIfBrowserIsVisible ("host", message);
}

void NativeHost::postTransport()
{
    auto* object = new juce::DynamicObject();
    object->setProperty ("type", "transport");
    object->setProperty ("position", static_cast<juce::int64> (position.load()));
    object->setProperty ("playing", playing.load());
    postEvent (juce::var (object));
}

void NativeHost::timerCallback()
{
    auto* object = new juce::DynamicObject();
    object->setProperty ("type", "meters");
    object->setProperty ("position", static_cast<juce::int64> (position.load()));
    object->setProperty ("playing", playing.load());

    float peakL = 0.0f, peakR = 0.0f;
    juce::Array<juce::var> trackPeaks;
    double lufsM = -1000.0, lufsS = -1000.0, lufsI = -1000.0;

    {
        const juce::ScopedTryLock lock (mixerLock);
        if (lock.isLocked())
        {
            peakL = mixer.takeMasterPeakL();
            peakR = mixer.takeMasterPeakR();
            for (float peak : mixer.takeTrackPeaks())
                trackPeaks.add (static_cast<double> (peak));
            lufsM = mixer.loudness().momentary();
            lufsS = mixer.loudness().shortTerm();
            lufsI = mixer.loudness().integrated();
        }
    }

    object->setProperty ("masterPeakL", static_cast<double> (peakL));
    object->setProperty ("masterPeakR", static_cast<double> (peakR));
    object->setProperty ("truePeak", static_cast<double> (juce::jmax (peakL, peakR)));
    object->setProperty ("trackPeaks", juce::var (trackPeaks));
    if (lufsM > -200.0) object->setProperty ("lufsM", lufsM);
    if (lufsS > -200.0) object->setProperty ("lufsS", lufsS);
    if (lufsI > -200.0) object->setProperty ("lufsI", lufsI);
    object->setProperty ("cpu", 0.0);
    postEvent (juce::var (object));
}

//==============================================================================
void NativeHost::audioDeviceAboutToStart (juce::AudioIODevice* device)
{
    if (device != nullptr && device->getCurrentSampleRate() > 0.0)
    {
        const juce::ScopedLock lock (mixerLock);
        mixer.prepare (device->getCurrentSampleRate());
    }
}

void NativeHost::audioDeviceStopped() {}

void NativeHost::audioDeviceError (const juce::String& errorMessage)
{
    DBG ("Audio device error: " << errorMessage);
}

void NativeHost::audioDeviceIOCallbackWithContext (const float* const* inputChannelData, int numInputChannels,
                                                   float* const* outputChannelData, int numOutputChannels,
                                                   int numSamples, const juce::AudioIODeviceCallbackContext&)
{
    const bool hasStereoOut = numOutputChannels >= 2 && outputChannelData[0] != nullptr && outputChannelData[1] != nullptr;

    for (int channel = 0; channel < numOutputChannels; ++channel)
        if (outputChannelData[channel] != nullptr)
            juce::FloatVectorOperations::clear (outputChannelData[channel], numSamples);

    // input capture
    if (recording.load() && inputChannelData != nullptr && recordBuffer != nullptr)
    {
        const int channels = recordChannels.load();
        const int fill = recordFill.load();
        const int capacity = recordBuffer->numSamples();
        const int toCopy = std::min (numSamples, capacity - fill);
        if (toCopy > 0)
        {
            for (int channel = 0; channel < channels; ++channel)
            {
                const float* source = inputChannelData[std::min (channel, juce::jmax (0, numInputChannels - 1))];
                if (source == nullptr)
                    continue;
                std::memcpy (recordBuffer->channel (channel) + fill, source, static_cast<size_t> (toCopy) * sizeof (float));
            }
            recordFill.store (fill + toCopy);
        }
    }

    if (hasStereoOut && playing.load())
    {
        const juce::ScopedTryLock lock (mixerLock);
        if (lock.isLocked())
        {
            auto pos = position.load();
            const bool loopValid = loopEnabled && loopEndSample > loopStartSample;
            if (loopValid && pos >= loopEndSample)
                pos = loopStartSample + (pos - loopEndSample) % (loopEndSample - loopStartSample);

            if (loopValid && pos + numSamples > loopEndSample)
            {
                const int firstPart = static_cast<int> (std::min<std::int64_t> (numSamples, loopEndSample - pos));
                if (firstPart > 0)
                    mixer.processBlock (pos, firstPart, outputChannelData[0], outputChannelData[1]);
                const int secondPart = numSamples - firstPart;
                if (secondPart > 0)
                    mixer.processBlock (loopStartSample, secondPart, outputChannelData[0] + firstPart, outputChannelData[1] + firstPart);
                pos = loopStartSample + secondPart;
            }
            else
            {
                mixer.processBlock (pos, numSamples, outputChannelData[0], outputChannelData[1]);
                pos += numSamples;
            }
            position.store (pos);
        }
    }

    // one-shot sounds (library preview, metronome)
    {
        const juce::ScopedTryLock lock (oneShotLock);
        if (lock.isLocked() && oneShot != nullptr)
        {
            const int total = oneShot->numSamples();
            const auto pos = oneShotPosition.load();
            if (pos < total)
            {
                const int n = static_cast<int> (juce::jmin<juce::int64> (numSamples, static_cast<juce::int64> (total) - pos));
                for (int channel = 0; channel < numOutputChannels; ++channel)
                {
                    if (outputChannelData[channel] == nullptr)
                        continue;
                    const auto* source = oneShot->channel (juce::jmin (channel, oneShot->numChannels() - 1)) + pos;
                    juce::FloatVectorOperations::add (outputChannelData[channel], source, n);
                }
                oneShotPosition.store (pos + n);
            }
        }
    }
}
