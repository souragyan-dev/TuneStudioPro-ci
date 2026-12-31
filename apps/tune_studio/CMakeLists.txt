# Native desktop app (macOS + Windows).

include(FetchContent)

FetchContent_Declare(JUCE
  GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
  GIT_TAG 9.0.7
  GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(JUCE)

juce_add_gui_app(TuneStudioPro
  PRODUCT_NAME "Tune Studio Pro"
  COMPANY_NAME "Tune Studio"
  BUNDLE_ID "app.tunestudio.pro"
  NEEDS_WEB_BROWSER TRUE
  NEEDS_WEBVIEW2 TRUE
  MICROPHONE_PERMISSION_ENABLED TRUE
  MICROPHONE_PERMISSION_TEXT "Tune Studio Pro needs microphone access to record audio takes."
)

target_sources(TuneStudioPro PRIVATE
  Source/Main.cpp
  Source/NativeHost.cpp
  Source/NativeHost.h
)

target_include_directories(TuneStudioPro PRIVATE Source)

target_compile_definitions(TuneStudioPro PRIVATE
  JUCE_WEB_BROWSER=1
  JUCE_USE_WIN_WEBVIEW2=1
  JUCE_PLUGINHOST_VST3=1
  JUCE_PLUGINHOST_LADSPA=0
  JUCE_PLUGINHOST_LV2=0
  JUCE_DISPLAY_SPLASH_SCREEN=0
  JUCE_MODAL_LOOPS_PERMITTED=0
  DONT_SET_USING_JUCE_NAMESPACE=1
  $<$<PLATFORM_ID:Darwin>:JUCE_PLUGINHOST_AU=1>
)

target_link_libraries(TuneStudioPro PRIVATE
  tune_core
  juce::juce_gui_extra
  juce::juce_audio_devices
  juce::juce_audio_processors
  juce::juce_audio_basics
  juce::juce_audio_formats
  juce::juce_gui_basics
  juce::juce_data_structures
  juce::juce_events
  juce::juce_core
  juce::juce_recommended_config_flags
)

# The interface (index.html + ui/) is loaded from beside the executable, so the
# same files that the web preview uses are shipped inside the desktop app.
if(APPLE)
  # AU plug-in editors (AUGenericView) live in the AudioUnit framework.
  target_link_libraries(TuneStudioPro PRIVATE "-framework AudioUnit" "-framework CoreAudioKit" "-framework AudioToolbox")
endif()

add_custom_command(TARGET TuneStudioPro POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory
          "${CMAKE_SOURCE_DIR}/ui" "$<TARGET_FILE_DIR:TuneStudioPro>/ui"
  COMMAND ${CMAKE_COMMAND} -E copy_directory
          "${CMAKE_SOURCE_DIR}/assets" "$<TARGET_FILE_DIR:TuneStudioPro>/assets"
  COMMAND ${CMAKE_COMMAND} -E copy_if_different
          "${CMAKE_SOURCE_DIR}/index.html" "$<TARGET_FILE_DIR:TuneStudioPro>/index.html"
)
