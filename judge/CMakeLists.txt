cmake_minimum_required(VERSION 3.20)
project(yato_judge LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
option(JUDGE_COVERAGE "Instrument the judge for line and branch coverage (gcov)" OFF)

function(yato_fetch repo commit path dest)
  if(EXISTS ${dest})
    return()
  endif()
  file(DOWNLOAD https://raw.githubusercontent.com/${repo}/${commit}/${path} ${dest}
    TLS_VERIFY ON STATUS status)
  list(GET status 0 code)
  if(NOT code EQUAL 0)
    file(REMOVE ${dest})
    message(FATAL_ERROR "Downloading ${path} from ${repo} at ${commit} failed: ${status}")
  endif()
endfunction()

# renovate: datasource=github-tags depName=nlohmann/json
set(JSON_COMMIT 55f93686c01528224f448c19128836e7df245f72) # v3.12.0
set(JSON_DIR ${CMAKE_BINARY_DIR}/_deps/json-${JSON_COMMIT})
yato_fetch(nlohmann/json ${JSON_COMMIT} single_include/nlohmann/json.hpp ${JSON_DIR}/nlohmann/json.hpp)
add_library(nlohmann_json INTERFACE)
target_include_directories(nlohmann_json SYSTEM INTERFACE ${JSON_DIR})

# renovate: datasource=github-tags depName=yhirose/cpp-httplib
set(HTTPLIB_COMMIT 1f59c57662156cc07bd7638b68534d90b430dff1) # v0.70.0
set(HTTPLIB_DIR ${CMAKE_BINARY_DIR}/_deps/httplib-${HTTPLIB_COMMIT})
yato_fetch(yhirose/cpp-httplib ${HTTPLIB_COMMIT} httplib.h ${HTTPLIB_DIR}/httplib.h)
add_library(httplib INTERFACE)
target_include_directories(httplib SYSTEM INTERFACE ${HTTPLIB_DIR})
find_package(Threads REQUIRED)
target_link_libraries(httplib INTERFACE Threads::Threads)
find_package(OpenSSL QUIET)
if(OpenSSL_FOUND)
  target_compile_definitions(httplib INTERFACE CPPHTTPLIB_OPENSSL_SUPPORT)
  target_link_libraries(httplib INTERFACE OpenSSL::SSL OpenSSL::Crypto)
endif()

# renovate: datasource=github-tags depName=MikeMirzayanov/testlib
set(TESTLIB_COMMIT 68f9f300b6abebec82d2a68d8ca04394f2664fb6) # 0.9.41
set(TESTLIB_DIR ${CMAKE_BINARY_DIR}/_deps/testlib-${TESTLIB_COMMIT})
yato_fetch(MikeMirzayanov/testlib ${TESTLIB_COMMIT} testlib.h ${TESTLIB_DIR}/testlib.h)
configure_file(${TESTLIB_DIR}/testlib.h ${CMAKE_BINARY_DIR}/testlib.h COPYONLY)

add_library(judge_core STATIC
  src/api_client.cpp
  src/cgroup.cpp
  src/checker.cpp
  src/config.cpp
  src/runner.cpp
  src/sandbox.cpp)
target_include_directories(judge_core PUBLIC src)
target_link_libraries(judge_core PUBLIC nlohmann_json httplib)
target_compile_options(judge_core PUBLIC -Wall -Wextra -Wpedantic)
if(JUDGE_COVERAGE)
  # Unoptimised, every line keeps its own code, so counts map back to the source.
  target_compile_options(judge_core PUBLIC --coverage -O0)
  target_link_options(judge_core PUBLIC --coverage)
endif()

add_executable(yato-judge src/main.cpp)
target_link_libraries(yato-judge PRIVATE judge_core)

# renovate: datasource=github-tags depName=doctest/doctest
set(DOCTEST_COMMIT 2d0a9359a60c51affe2a9bebb1be1dca47868151) # v2.5.3
set(DOCTEST_DIR ${CMAKE_BINARY_DIR}/_deps/doctest-${DOCTEST_COMMIT})
yato_fetch(doctest/doctest ${DOCTEST_COMMIT} doctest/doctest.h ${DOCTEST_DIR}/doctest.h)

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
target_compile_definitions(judge_tests PRIVATE YATO_TESTLIB_DEFAULT="${CMAKE_BINARY_DIR}/testlib.h")
add_test(NAME judge_tests COMMAND judge_tests)

install(TARGETS yato-judge RUNTIME DESTINATION bin)
install(FILES ${CMAKE_BINARY_DIR}/testlib.h DESTINATION share/yato-judge)
