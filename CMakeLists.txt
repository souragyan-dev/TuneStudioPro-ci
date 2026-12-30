cmake_minimum_required(VERSION 3.20)
project(TuneStudioPro VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(MSVC)
  add_compile_options(/W4 /utf-8 /permissive-)
  add_compile_definitions(_CRT_SECURE_NO_WARNINGS NOMINMAX)
else()
  add_compile_options(-Wall -Wextra -Wpedantic)
endif()

# All executables land in build/bin (also for multi-config generators such as Visual Studio).
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")
foreach(cfg DEBUG RELEASE RELWITHDEBINFO MINSIZEREL)
  set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_${cfg} "${CMAKE_BINARY_DIR}/bin")
endforeach()

enable_testing()

add_subdirectory(engine)
add_subdirectory(apps/tune_render)
add_subdirectory(tests)

# Native desktop app for macOS and Windows (fetches JUCE and WebView2).
option(TUNE_BUILD_DESKTOP "Build the native desktop app" OFF)
if(TUNE_BUILD_DESKTOP)
  add_subdirectory(apps/tune_studio)
endif()
