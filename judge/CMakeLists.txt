cmake_minimum_required(VERSION 3.20)
project(yato_judge LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
# compile_commands.json for clang-tidy (`pnpm lint:judge`) and editors.
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# Third-party code is fetched at configure time; both libraries are
# header-only and pinned to a release.
include(FetchContent)
FetchContent_Declare(nlohmann_json
  URL https://github.com/nlohmann/json/releases/download/v3.11.3/json.tar.xz
  URL_HASH SHA256=d6c65aca6b1ed68e7a182f4757257b107ae403032760ed6ef121c9d55e81757d
  DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
FetchContent_MakeAvailable(nlohmann_json)

set(HTTPLIB_VERSION v0.18.3)
set(HTTPLIB_DIR ${CMAKE_BINARY_DIR}/_deps/httplib-${HTTPLIB_VERSION})
if(NOT EXISTS ${HTTPLIB_DIR}/httplib.h)
  file(DOWNLOAD
    https://raw.githubusercontent.com/yhirose/cpp-httplib/${HTTPLIB_VERSION}/httplib.h
    ${HTTPLIB_DIR}/httplib.h
    EXPECTED_HASH SHA256=a0a0c13dc086663863dbe6730a19716f7d3744904b6205496e8301750814dbd5
    TLS_VERIFY ON)
endif()
add_library(httplib INTERFACE)
target_include_directories(httplib SYSTEM INTERFACE ${HTTPLIB_DIR})
find_package(Threads REQUIRED)
target_link_libraries(httplib INTERFACE Threads::Threads)
# HTTPS towards the API is available when OpenSSL development files are installed.
find_package(OpenSSL QUIET)
if(OpenSSL_FOUND)
  target_compile_definitions(httplib INTERFACE CPPHTTPLIB_OPENSSL_SUPPORT)
  target_link_libraries(httplib INTERFACE OpenSSL::SSL OpenSSL::Crypto)
endif()

# testlib.h is not compiled into the judge: it is installed next to it and
# handed to the checkers problems come with (`testlib_path` in the config).
set(TESTLIB_VERSION 0.9.41)
set(TESTLIB_DIR ${CMAKE_BINARY_DIR}/_deps/testlib-${TESTLIB_VERSION})
if(NOT EXISTS ${TESTLIB_DIR}/testlib.h)
  file(DOWNLOAD
    https://raw.githubusercontent.com/MikeMirzayanov/testlib/${TESTLIB_VERSION}/testlib.h
    ${TESTLIB_DIR}/testlib.h
    EXPECTED_HASH SHA256=70f74c570f2b45d63086ae6e4c41bbb5c5ffd4428cba9914bbc0396d29be10d8
    TLS_VERIFY ON)
endif()
# A stable path for packaging (judge/Dockerfile).
configure_file(${TESTLIB_DIR}/testlib.h ${CMAKE_BINARY_DIR}/testlib.h COPYONLY)

# Everything except main() lives in a library so the tests can link it.
add_library(judge_core STATIC
  src/api_client.cpp
  src/cgroup.cpp
  src/checker.cpp
  src/config.cpp
  src/runner.cpp
  src/sandbox.cpp)
target_include_directories(judge_core PUBLIC src)
target_link_libraries(judge_core PUBLIC nlohmann_json::nlohmann_json httplib)
target_compile_options(judge_core PUBLIC -Wall -Wextra -Wpedantic)

add_executable(yato-judge src/main.cpp)
target_link_libraries(yato-judge PRIVATE judge_core)

# Tests use doctest, a single header, fetched and pinned like cpp-httplib.
set(DOCTEST_VERSION v2.4.11)
set(DOCTEST_DIR ${CMAKE_BINARY_DIR}/_deps/doctest-${DOCTEST_VERSION})
if(NOT EXISTS ${DOCTEST_DIR}/doctest.h)
  file(DOWNLOAD
    https://raw.githubusercontent.com/doctest/doctest/${DOCTEST_VERSION}/doctest/doctest.h
    ${DOCTEST_DIR}/doctest.h
    EXPECTED_HASH SHA256=44faa038e9c3f9728efbda143748d01124ea0a27f4bf78f35a15d8fab2e039fb
    TLS_VERIFY ON)
endif()

enable_testing()
add_executable(judge_tests
  tests/main.cpp
  tests/api_client_test.cpp
  tests/cgroup_test.cpp
  tests/checker_test.cpp
  tests/config_test.cpp
  tests/runner_test.cpp
  tests/sandbox_test.cpp
  tests/toolchain_test.cpp)
target_include_directories(judge_tests SYSTEM PRIVATE ${DOCTEST_DIR})
target_link_libraries(judge_tests PRIVATE judge_core)
# Used when YATO_TESTLIB is not set, i.e. when run from the build tree.
target_compile_definitions(judge_tests PRIVATE YATO_TESTLIB_DEFAULT="${CMAKE_BINARY_DIR}/testlib.h")
add_test(NAME judge_tests COMMAND judge_tests)

install(TARGETS yato-judge RUNTIME DESTINATION bin)
install(FILES ${CMAKE_BINARY_DIR}/testlib.h DESTINATION share/yato-judge)
