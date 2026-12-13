cmake_minimum_required(VERSION 3.20)
project(editgo_android_native LANGUAGES CXX)

set(EDITGO_BUILD_TESTS OFF CACHE BOOL "" FORCE)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/../../../engine ${CMAKE_CURRENT_BINARY_DIR}/engine)

