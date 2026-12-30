#include <juce_gui_extra/juce_gui_extra.h>

#include "NativeHost.h"

namespace
{
class TuneMainComponent final : public juce::Component
{
public:
    TuneMainComponent()
        : web (makeOptions ([this] (const juce::var& message) { if (host != nullptr) host->handleUiEvent (message); }))
    {
        addAndMakeVisible (web);
        host = std::make_unique<NativeHost> (web);
        web.goToURL (juce::WebBrowserComponent::getResourceProviderRoot());
    }

    void resized() override
    {
        web.setBounds (getLocalBounds());
    }

private:
    static juce::WebBrowserComponent::Options makeOptions (std::function<void (const juce::var&)> onUiEvent)
    {
        return juce::WebBrowserComponent::Options{}
            .withBackend (juce::WebBrowserComponent::Options::Backend::webview2)
            .withNativeIntegrationEnabled()
            .withKeepPageLoadedWhenBrowserIsHidden()
            .withResourceProvider ([] (const juce::String& url) { return NativeHost::serveResource (url); })
            .withEventListener ("ui", [onUiEvent] (const juce::var& message) { onUiEvent (message); });
    }

    juce::WebBrowserComponent web;
    std::unique_ptr<NativeHost> host;
};

class TuneMainWindow final : public juce::DocumentWindow
{
public:
    TuneMainWindow()
        : juce::DocumentWindow ("Tune Studio Pro", juce::Colour (0xff0d0e10), juce::DocumentWindow::allButtons)
    {
        setUsingNativeTitleBar (true);
        setContentOwned (new TuneMainComponent(), true);
        setResizable (true, false);
        setResizeLimits (960, 620, 4096, 2560);

        if (auto* display = juce::Desktop::getInstance().getDisplays().getPrimaryDisplay())
        {
            const auto area = display->userArea;
            setBounds (area.getWidth() >= 1400 ? area.withSizeKeepingCentre (1360, 860) : area);
        }
        else
        {
            centreWithSize (1280, 800);
        }

        setVisible (true);
    }

    void closeButtonPressed() override
    {
        juce::JUCEApplication::getInstance()->systemRequestedQuit();
    }

private:
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (TuneMainWindow)
};

class TuneStudioApplication final : public juce::JUCEApplication
{
public:
    TuneStudioApplication() = default;

    const juce::String getApplicationName() override    { return "Tune Studio Pro"; }
    const juce::String getApplicationVersion() override { return "0.2.0"; }
    bool moreThanOneInstanceAllowed() override          { return true; }

    void initialise (const juce::String&) override
    {
        mainWindow = std::make_unique<TuneMainWindow>();
    }

    void shutdown() override
    {
        mainWindow = nullptr;
    }

    void systemRequestedQuit() override
    {
        quit();
    }

private:
    std::unique_ptr<TuneMainWindow> mainWindow;
};
} // namespace

START_JUCE_APPLICATION (TuneStudioApplication)
