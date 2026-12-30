add_executable(tune_tests
  main.cpp
  TestHarness.h
  TestTime.cpp
  TestJson.cpp
  TestProject.cpp
  TestUndo.cpp
  TestWav.cpp
  TestRender.cpp
  TestRealtimeMixer.cpp
)

target_link_libraries(tune_tests PRIVATE tune_core)

add_test(NAME tune_tests COMMAND tune_tests)
add_test(NAME tune_render_demo COMMAND tune_render --out "${CMAKE_BINARY_DIR}/tune_demo.wav")
