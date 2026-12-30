add_library(tune_core STATIC
  src/core/Types.cpp
  src/json/Json.cpp
  src/model/Project.cpp
  src/model/UndoHistory.cpp
  src/audio/OfflineRenderer.cpp
  src/audio/RealtimeMixer.cpp
  src/audio/WavFile.cpp
)

target_include_directories(tune_core PUBLIC include)
target_compile_features(tune_core PUBLIC cxx_std_20)
