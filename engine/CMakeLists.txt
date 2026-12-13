cmake_minimum_required(VERSION 3.20)
project(editgo_engine VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(EDITGO_BUILD_TESTS "Build EditGo engine tests" ON)
option(EDITGO_ENABLE_SIMD "Enable platform SIMD optimizations" ON)

add_library(editgo_core STATIC
    core/src/timeline.cpp
    core/src/evaluator.cpp
    core/src/vfr_clock.cpp
    core/src/history.cpp
    serialization/src/json_value.cpp
    serialization/src/timeline_json.cpp
    dsl/src/dsl_executor.cpp
    bindings/c_api/editgo_c_api.cpp
)

target_include_directories(editgo_core
    PUBLIC
        ${CMAKE_CURRENT_SOURCE_DIR}/core/include
        ${CMAKE_CURRENT_SOURCE_DIR}/serialization/include
        ${CMAKE_CURRENT_SOURCE_DIR}/dsl/include
        ${CMAKE_CURRENT_SOURCE_DIR}/bindings/c_api
)

if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
    target_compile_options(editgo_core PRIVATE -Wall -Wextra -Wpedantic -Werror=return-type)
endif()

if(ANDROID)
    add_library(editgo_jni SHARED
        bindings/jni/editgo_jni.cpp
        bindings/jsi/EditGoJsiHostObject.cpp
    )
    target_link_libraries(editgo_jni PRIVATE editgo_core log android)
endif()

if(EDITGO_BUILD_TESTS)
    enable_testing()
    add_executable(editgo_tests
        tests/test_main.cpp
        tests/test_core.cpp
        tests/test_serialization.cpp
        tests/test_dsl.cpp
    )
    target_link_libraries(editgo_tests PRIVATE editgo_core)
    add_test(NAME editgo_engine_tests COMMAND editgo_tests)
endif()
