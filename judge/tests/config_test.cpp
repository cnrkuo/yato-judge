#include <doctest.h>

#include <cstdlib>
#include <optional>
#include <stdexcept>
#include <string>

#include "config.hpp"
#include "support.hpp"

using judge::load_config;

namespace {

/** Sets (or, with nullptr, removes) an environment variable, restoring it afterwards. */
class ScopedEnv {
 public:
  ScopedEnv(const char* name, const char* value) : name_(name) {
    if (const char* previous = std::getenv(name)) previous_ = previous;
    if (value != nullptr) {
      ::setenv(name, value, 1);
    } else {
      ::unsetenv(name);
    }
  }
  ScopedEnv(const ScopedEnv&) = delete;
  ScopedEnv& operator=(const ScopedEnv&) = delete;
  ~ScopedEnv() {
    if (previous_) {
      ::setenv(name_, previous_->c_str(), 1);
    } else {
      ::unsetenv(name_);
    }
  }

 private:
  const char* name_;
  std::optional<std::string> previous_;
};

/** The judge's own environment (e.g. in its container) must not leak into these tests. */
struct CleanEnv {
  ScopedEnv url{"YATO_API_URL", nullptr};
  ScopedEnv token{"YATO_JUDGE_TOKEN", nullptr};
  ScopedEnv cgroup_root{"YATO_CGROUP_ROOT", nullptr};
};

std::string config_file(const std::string& name, const std::string& json) {
  const auto path = judge::testing::fresh_dir("config") / name;
  judge::testing::write_file(path, json);
  return path.string();
}

}  // namespace

TEST_CASE("a config file overrides the defaults, comments allowed") {
  const CleanEnv clean;
  const auto config = load_config(config_file("full.json", R"({
    // Comments are allowed, like in the example file.
    "api_url": "https://oj.example.com/api/",
    "token": "file-token",
    "work_dir": "/srv/work",
    "max_processes": 8
  })"));
  CHECK(config.api_url == "https://oj.example.com/api");  // trailing slash dropped
  CHECK(config.token == "file-token");
  CHECK(config.work_dir == "/srv/work");
  CHECK(config.max_processes == 8);
  CHECK(config.compile_time_ms == 15000);  // untouched default
}

TEST_CASE("the environment overrides the API address and the token") {
  const CleanEnv clean;
  const ScopedEnv url("YATO_API_URL", "http://api:3001");
  const ScopedEnv token("YATO_JUDGE_TOKEN", "env-token");
  const auto config = load_config(config_file("env.json", R"({"token": "file-token"})"));
  CHECK(config.api_url == "http://api:3001");
  CHECK(config.token == "env-token");
}

TEST_CASE("without a file the judge runs on defaults and the environment") {
  const CleanEnv clean;
  const ScopedEnv token("YATO_JUDGE_TOKEN", "env-token");
  const auto config = load_config("");
  CHECK(config.token == "env-token");
  CHECK(config.languages.size() == 6);
}

TEST_CASE("every built-in language ships a compiler and a run command") {
  const CleanEnv clean;
  for (const auto& [id, spec] : judge::default_languages()) {
    CAPTURE(id);
    CHECK_FALSE(spec.source.empty());
    CHECK_FALSE(spec.run.empty());
  }
  const auto languages = judge::default_languages();
  CHECK(languages.at("clang-cpp23").compile.at(0) == "/usr/bin/clang++");
  CHECK(languages.at("py3").run == std::vector<std::string>{"/usr/bin/python3", "main.py"});
}

TEST_CASE("a config file can replace one language and add another") {
  const CleanEnv clean;
  const auto config = load_config(config_file("languages.json", R"({
    "token": "t",
    "languages": {
      "cpp": {"source": "main.cpp", "compile": ["/usr/bin/g++", "-std=c++20", "-o", "main", "main.cpp"], "run": ["./main"]},
      "lua": {"source": "main.lua", "run": ["/usr/bin/lua", "main.lua"]}
    }
  })"));
  CHECK(config.languages.at("cpp").compile.at(1) == "-std=c++20");
  CHECK(config.languages.at("lua").compile.empty());
  CHECK(config.languages.count("py3") == 1);  // the rest stay
}

TEST_CASE("the memory cgroup is on by default and can be turned off") {
  const CleanEnv clean;
  CHECK(load_config(config_file("cgroup-default.json", R"({"token": "t"})")).memory_cgroup);
  const auto off =
      load_config(config_file("cgroup-off.json", R"({"token": "t", "memory_cgroup": false, "cgroup_root": "/cg"})"));
  CHECK_FALSE(off.memory_cgroup);
  CHECK(off.cgroup_root == "/cg");
}

TEST_CASE("YATO_CGROUP_ROOT overrides cgroup_root in the file") {
  const CleanEnv clean;
  const ScopedEnv root("YATO_CGROUP_ROOT", "/b");
  const auto config = load_config(config_file("cgroup-env.json", R"({"token": "t", "cgroup_root": "/a"})"));
  CHECK(config.cgroup_root == "/b");
}

TEST_CASE("an empty YATO_CGROUP_ROOT is ignored") {
  const CleanEnv clean;
  const ScopedEnv root("YATO_CGROUP_ROOT", "");
  const auto config = load_config(config_file("cgroup-env-empty.json", R"({"token": "t", "cgroup_root": "/a"})"));
  CHECK(config.cgroup_root == "/a");
}

TEST_CASE("a broken configuration is refused with a reason") {
  const CleanEnv clean;
  CHECK_THROWS_WITH_AS(load_config("/no/such/config.json"), doctest::Contains("cannot open"), std::runtime_error);
  CHECK_THROWS_WITH_AS(load_config(config_file("bad.json", "{ nope")), doctest::Contains("invalid config"),
                       std::runtime_error);
  CHECK_THROWS_WITH_AS(load_config(config_file("type.json", R"({"token": "t", "max_processes": "many"})")),
                       doctest::Contains("invalid config"), std::runtime_error);
  CHECK_THROWS_WITH_AS(load_config(config_file("empty.json", "{}")), doctest::Contains("no judge token"),
                       std::runtime_error);
}

TEST_CASE("checkers build with g++ and testlib.h by default; a config file can change both") {
  const CleanEnv clean;
  const auto defaults = load_config(config_file("defaults.json", R"({"token": "t"})"));
  CHECK(defaults.checker_compile.front() == "/usr/bin/g++");
  CHECK(defaults.testlib_path == "/usr/local/share/yato-judge/testlib.h");
  CHECK(defaults.checker_time_ms == 10000);

  const auto custom = load_config(config_file("checker.json", R"({
    "token": "t",
    "checker_compile": ["/usr/bin/clang++", "-o", "checker", "checker.cpp"],
    "testlib_path": "/opt/testlib.h",
    "checker_time_ms": 3000,
    "checker_memory_kb": 65536
  })"));
  CHECK(custom.checker_compile.front() == "/usr/bin/clang++");
  CHECK(custom.testlib_path == "/opt/testlib.h");
  CHECK(custom.checker_time_ms == 3000);
  CHECK(custom.checker_memory_kb == 65536);
}

TEST_CASE("long polling is on by default and can be turned off") {
  const CleanEnv clean;
  CHECK(load_config(config_file("wait-default.json", R"({"token": "t"})")).fetch_wait_sec == 25);
  CHECK(load_config(config_file("wait-off.json", R"({"token": "t", "fetch_wait_sec": 0})")).fetch_wait_sec == 0);
  CHECK_THROWS_AS(load_config(config_file("wait-negative.json", R"({"token": "t", "fetch_wait_sec": -1})")),
                  std::runtime_error);
}
