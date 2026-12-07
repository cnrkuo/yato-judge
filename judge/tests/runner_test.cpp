#include <doctest.h>

#include <fstream>
#include <sstream>

#include "api_client.hpp"
#include "config.hpp"
#include "runner.hpp"
#include "support.hpp"

namespace fs = std::filesystem;
using judge::Report;
using judge::Task;
using judge::Verdict;

namespace {

/**
 * A runner whose testdata is already in the cache, so it never needs the
 * API: the client points at a port nothing listens on.
 */
struct Bench {
  judge::Config config;
  judge::ApiClient api{"http://127.0.0.1:9", "unused"};
  judge::Runner runner{config, api};
  int next_hash = 0;

  explicit Bench(const std::string& name) {
    const fs::path root = judge::testing::fresh_dir(name);
    config.languages = judge::default_languages();
    config.work_dir = (root / "work").string();
    config.cache_dir = (root / "cache").string();
    config.testlib_path = judge::testing::testlib_path();
    fs::create_directories(config.work_dir);
    fs::create_directories(config.cache_dir);
    fs::permissions(config.work_dir, fs::perms::owner_all | fs::perms::group_exec | fs::perms::others_exec);
    // As private as the judge keeps it (main.cpp).
    fs::permissions(config.cache_dir, fs::perms::owner_all);
  }

  /** Puts `content` into the cache under a made-up content hash and returns that hash. */
  std::string cached(const std::string& content) {
    const std::string hash = judge::format("%064x", ++next_hash);
    judge::testing::write_file(fs::path(config.cache_dir) / hash, content);
    return hash;
  }

  Task task(const std::string& language, const std::string& code,
            const std::vector<std::pair<std::string, std::string>>& cases) {
    Task task{.submission_id = 1,
              .problem_id = 1,
              .language = language,
              .code = code,
              .time_limit_ms = 1000,
              .memory_limit_kb = 262144,
              .testcases = {},
              .checker = {}};
    for (const auto& [input, output] : cases) {
      task.testcases.push_back({.id = static_cast<int>(task.testcases.size()) + 1,
                                .ordinal = static_cast<int>(task.testcases.size()),
                                .input_sha256 = cached(input),
                                .output_sha256 = cached(output)});
    }
    return task;
  }
};

const std::vector<std::pair<std::string, std::string>> kSums = {{"1 2\n", "3\n"}, {"5 -5\n", "0\n"}};

/** Made-up content hashes for checkers; the runner only uses them as cache keys. */
judge::CheckerSource checker(int id, const std::string& source) {
  return {.sha256 = judge::format("%064x", 0xc0de00 + id), .source = source};
}

/**
 * The input is N; any two positive integers that add up to N are right, so
 * no single expected output exists. Scores half for a right sum with a zero.
 */
const char* const kSplitChecker = R"(#include "testlib.h"
int main(int argc, char* argv[]) {
  registerTestlibCmd(argc, argv);
  const int n = inf.readInt();
  const int a = ouf.readInt(0, n, "a");
  const int b = ouf.readInt(0, n, "b");
  if (a + b != n) quitf(_wa, "%d + %d is not %d", a, b, n);
  if (a == 0 || b == 0) quitp(0.5, "a part is zero");
  if (ans.readInt() != n) quitf(_fail, "the answer file is wrong");
  quitf(_ok, "%d = %d + %d", n, a, b);
}
)";

}  // namespace

TEST_CASE("the runner judges every testcase of a correct solution as accepted") {
  Bench bench("runner-ac");
  const Report report = bench.runner.judge(bench.task("py3", "print(sum(map(int, input().split())))", kSums));
  CHECK_FALSE(report.verdict.has_value());
  REQUIRE(report.results.size() == 2);
  for (const auto& result : report.results) {
    CHECK(result.verdict == Verdict::Accepted);
    CHECK(result.score == 1.0);
  }
  CHECK(report.results[1].testcase_id == 2);
}

TEST_CASE("solutions using threads, the clock, randomness and much memory are accepted in every language") {
  const char* const c = R"(#define _POSIX_C_SOURCE 200809L
#include <math.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
static long long parts[2];
static void* work(void* arg) {
  for (long k = 0; k < 1000; ++k) parts[(long)arg] += k;
  return NULL;
}
int main(void) {
  long long a, b;
  if (scanf("%lld %lld", &a, &b) != 2) return 1;
  char* big = malloc(64 << 20);
  memset(big, 1, 64 << 20);
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  srand((unsigned)now.tv_nsec);
  pthread_t thread;
  pthread_create(&thread, NULL, work, (void*)1);
  work((void*)0);
  pthread_join(thread, NULL);
  if (parts[0] != parts[1] || big[12345] != 1 || sqrt(4.0) != 2.0) return 2;
  printf("%lld\n", a + b);
}
)";
  const char* const cpp = R"(#include <chrono>
#include <iostream>
#include <random>
#include <stdexcept>
#include <thread>
#include <unordered_map>
#include <vector>
int main() {
  std::ios::sync_with_stdio(false);
  std::cin.tie(nullptr);
  long long a, b;
  std::cin >> a >> b;
  std::vector<int> big(16 << 20, 1);
  std::mt19937 rng(std::random_device{}());
  const auto start = std::chrono::steady_clock::now();
  long long parts[2] = {};
  const auto work = [&parts](int i) {
    for (int k = 0; k < 1000; ++k) parts[i] += k;
  };
  std::thread thread(work, 1);
  work(0);
  thread.join();
  std::unordered_map<int, int> seen{{static_cast<int>(rng() % 10), 1}};
  try {
    throw std::runtime_error("caught");
  } catch (const std::exception&) {
  }
  if (parts[0] != parts[1] || big[12345] != 1 || std::chrono::steady_clock::now() < start) return 2;
  std::cout << a + b << '\n';
}
)";
  const char* const python = R"(import decimal, fractions, random, sys, threading, time
sys.setrecursionlimit(10**6)
threading.stack_size(64 << 20)
def depth(n):
    return 0 if n == 0 else depth(n - 1) + 1
found = []
thread = threading.Thread(target=lambda: found.append(depth(20000)))
thread.start()
thread.join()
a, b = map(int, sys.stdin.readline().split())
big = bytearray(64 << 20)
random.seed()
time.perf_counter()
decimal.Decimal(1) / 3
fractions.Fraction(1, 3)
assert found == [20000]
print(a + b)
)";
  std::vector<std::pair<std::string, const char*>> solutions = {
      {"c", c}, {"cpp", cpp}, {"cpp23", cpp}, {"py3", python}};
  if (fs::exists("/usr/bin/clang++") && fs::exists("/usr/lib/x86_64-linux-gnu/libc++.so")) {
    solutions.emplace_back("clang-cpp17", cpp);
  }

  Bench bench("runner-busy");
  for (const auto& [language, code] : solutions) {
    CAPTURE(language);
    const Report report = bench.runner.judge(bench.task(language, code, kSums));
    CHECK_FALSE(report.verdict.has_value());
    REQUIRE(report.results.size() == 2);
    for (const auto& result : report.results) {
      CAPTURE(result.message);
      CHECK(result.verdict == Verdict::Accepted);
    }
  }
}

TEST_CASE("the main thread may recurse as deep as the memory limit allows") {
  // About 100 MiB of stack, well past the usual 8 MiB.
  const char* const deep = R"(#include <stdio.h>
static long depth(long n) {
  volatile char pad[64];
  pad[0] = (char)n;
  return n == 0 ? 0 : depth(n - 1) + (pad[0] & 1);
}
int main(void) {
  long long a, b;
  if (scanf("%lld %lld", &a, &b) != 2) return 1;
  if (depth(1000000) != 500000) return 2;
  printf("%lld\n", a + b);
  return 0;
}
)";
  const char* const endless = R"(#include <stdio.h>
static long depth(long n) {
  volatile char pad[64];
  pad[0] = (char)n;
  return depth(n + 1) + (pad[0] & 1);
}
int main(void) { printf("%ld\n", depth(0)); }
)";
  Bench bench("runner-recursion");
  const Report report = bench.runner.judge(bench.task("c", deep, kSums));
  REQUIRE(report.results.size() == 2);
  for (const auto& result : report.results) {
    CAPTURE(result.message);
    CHECK(result.verdict == Verdict::Accepted);
  }
  const Report overflow = bench.runner.judge(bench.task("c", endless, {{"", ""}}));
  REQUIRE(overflow.results.size() == 1);
  const Verdict verdict = overflow.results[0].verdict;
  CAPTURE(overflow.results[0].message);
  CHECK((verdict == Verdict::RuntimeError || verdict == Verdict::MemoryLimitExceeded));
}

TEST_CASE("the runner gives each testcase its own verdict") {
  Bench bench("runner-mixed");
  // Right on the first testcase only.
  const Report report = bench.runner.judge(bench.task("py3", "print(3)", kSums));
  REQUIRE(report.results.size() == 2);
  CHECK(report.results[0].verdict == Verdict::Accepted);
  CHECK(report.results[1].verdict == Verdict::WrongAnswer);
  CHECK(report.results[1].message == "Line 1 differs");
}

TEST_CASE("the runner turns runtime failures into verdicts") {
  Bench bench("runner-failures");
  const Report crashed = bench.runner.judge(bench.task("py3", "raise SystemExit(3)", {{"", ""}}));
  CHECK(crashed.results.at(0).verdict == Verdict::RuntimeError);

  const Report slow = bench.runner.judge(bench.task("py3", "while True: pass", {{"", ""}}));
  CHECK(slow.results.at(0).verdict == Verdict::TimeLimitExceeded);
  CHECK(slow.results.at(0).time_ms == 1000);  // capped at the limit
}

TEST_CASE("the runner reports memory-limit kills as such") {
  if (!judge::testing::sandbox_settings().memory_cgroup) {
    MESSAGE("skipped: no memory cgroup (needs a writable cgroup v2 with the memory controller)");
    return;
  }
  Bench bench("runner-mle");
  Task task = bench.task("py3", "b = bytearray(300 * 1024 * 1024)", {{"", ""}});
  task.memory_limit_kb = 65536;
  CHECK(bench.runner.judge(task).results.at(0).verdict == Verdict::MemoryLimitExceeded);
}

TEST_CASE("the runner reports compile errors with the compiler's message") {
  Bench bench("runner-ce");
  const Report report = bench.runner.judge(bench.task("c", "int main(void) { return undefined_name; }", kSums));
  CHECK(report.verdict == Verdict::CompileError);
  CHECK(report.compile_message.find("undefined_name") != std::string::npos);
  CHECK(report.results.empty());
}

TEST_CASE("the runner refuses languages this judge does not have") {
  Bench bench("runner-language");
  const Report report = bench.runner.judge(bench.task("cobol", "DISPLAY 'HI'.", kSums));
  CHECK(report.verdict == Verdict::JudgeError);
  CHECK(report.compile_message.find("cobol") != std::string::npos);
}

TEST_CASE("the runner only trusts content hashes as cache file names") {
  Bench bench("runner-hash");
  Task task = bench.task("py3", "print(3)", kSums);
  task.testcases[0].input_sha256 = "../../etc/passwd";
  CHECK_THROWS_AS(bench.runner.judge(task), judge::ApiError);
}

TEST_CASE("the toolchain check finds working and broken languages") {
  Bench bench("runner-toolchain");
  CHECK_FALSE(bench.runner.check_toolchain("py3").has_value());
  CHECK_FALSE(bench.runner.check_toolchain("c").has_value());
  CHECK(bench.runner.check_toolchain("cobol") == "not configured");

  bench.config.languages["broken"] = {
      "main.cpp", {"/usr/bin/g++", "-nostdinc++", "-o", "main", "main.cpp"}, {"./main"}};
  const auto problem = bench.runner.check_toolchain("broken");
  CHECK(problem.value_or("").find("iostream") != std::string::npos);
}

TEST_CASE("a testlib checker accepts any right answer and explains wrong ones") {
  Bench bench("runner-checker");
  // Expected outputs hold N, which a plain comparison would never accept.
  Task task =
      bench.task("py3", "n = int(input())\nprint(3, n - 3)", {{"10\n", "10\n"}, {"3\n", "3\n"}, {"2\n", "2\n"}});
  task.checker = checker(1, kSplitChecker);
  const Report report = bench.runner.judge(task);
  CHECK_FALSE(report.verdict.has_value());
  REQUIRE(report.results.size() == 3);

  CHECK(report.results[0].verdict == Verdict::Accepted);
  CHECK(report.results[0].score == 1.0);
  CHECK(report.results[0].message == "10 = 3 + 7");

  CHECK(report.results[1].verdict == Verdict::WrongAnswer);
  CHECK(report.results[1].score == 0.5);
  CHECK(report.results[1].message == "a part is zero");

  // -1 is outside the range the checker reads.
  CHECK(report.results[2].verdict == Verdict::WrongAnswer);
  CHECK(report.results[2].score == 0.0);
  CHECK(report.results[2].message.find("violates the range") != std::string::npos);
}

TEST_CASE("a checker is not consulted for runs that failed") {
  Bench bench("runner-checker-re");
  Task task = bench.task("py3", "print(1, 1)\nraise SystemExit(3)", {{"2\n", "2\n"}});
  task.checker = checker(1, kSplitChecker);
  CHECK(bench.runner.judge(task).results.at(0).verdict == Verdict::RuntimeError);
}

TEST_CASE("a compiled checker is cached under its content hash") {
  Bench bench("runner-checker-cache");
  Task task = bench.task("py3", "print(1, 1)", {{"2\n", "2\n"}});
  task.checker = checker(1, kSplitChecker);
  CHECK(bench.runner.judge(task).results.at(0).verdict == Verdict::Accepted);

  int cached = 0;
  for (const auto& entry : fs::directory_iterator(bench.config.cache_dir)) {
    cached += entry.path().filename().string().starts_with("checker-" + task.checker->sha256) ? 1 : 0;
  }
  CHECK(cached == 1);

  // Same hash: the binary is reused, and nothing even looks at the source.
  task.checker->source = "this does not compile";
  CHECK(bench.runner.judge(task).results.at(0).verdict == Verdict::Accepted);

  // Another compiler command is another cache entry.
  bench.config.checker_compile.insert(bench.config.checker_compile.begin() + 1, "-DNDEBUG");
  CHECK(bench.runner.judge(task).verdict == Verdict::JudgeError);
}

TEST_CASE("a checker that does not compile is a judge error, with the compiler's message") {
  Bench bench("runner-checker-ce");
  Task task = bench.task("py3", "print(1, 1)", {{"2\n", "2\n"}});
  task.checker = checker(2, "#include \"testlib.h\"\nint main() { return undefined_name; }\n");
  const Report report = bench.runner.judge(task);
  CHECK(report.verdict == Verdict::JudgeError);
  CHECK(report.compile_message.find("checker does not compile") != std::string::npos);
  CHECK(report.compile_message.find("undefined_name") != std::string::npos);
  CHECK(report.results.empty());

  // Without testlib.h the message says what this judge is missing.
  bench.config.testlib_path = "/nonexistent/testlib.h";
  CHECK(bench.runner.judge(task).compile_message.find("no testlib.h") != std::string::npos);
}

TEST_CASE("a checker that fails, crashes or hangs is a judge error for that testcase") {
  Bench bench("runner-checker-je");
  Task task = bench.task("py3", "print(1, 1)", {{"2\n", "3\n"}});
  // The answer file disagrees with the input, which the checker reports with _fail.
  task.checker = checker(1, kSplitChecker);
  const Report failed = bench.runner.judge(task);
  CHECK(failed.results.at(0).verdict == Verdict::JudgeError);
  CHECK(failed.results.at(0).message == "The checker failed: the answer file is wrong");

  task.checker = checker(3, "#include <cstdlib>\nint main() { std::abort(); }\n");
  const Report crashed = bench.runner.judge(task);
  CHECK(crashed.results.at(0).verdict == Verdict::JudgeError);
  CHECK(crashed.results.at(0).message.find("killed by signal") != std::string::npos);

  bench.config.checker_time_ms = 500;
  task.checker = checker(4, "int main() { for (;;) {} }\n");
  const Report hung = bench.runner.judge(task);
  CHECK(hung.results.at(0).verdict == Verdict::JudgeError);
  CHECK(hung.results.at(0).message == "The checker ran out of time");
}

TEST_CASE("a checker sees its three files and nothing else of the judge") {
  Bench bench("runner-checker-jail");
  Task task = bench.task("py3", "print('out')", {{"in\n", "ans\n"}});
  // No testlib: the exit status is enough. Fails unless the files hold
  // what they should, are read-only, and the submission's box is absent.
  task.checker = checker(5, R"(#include <cstdio>
#include <fstream>
#include <string>
static std::string slurp(const char* path) {
  std::ifstream file(path);
  std::string text;
  std::getline(file, text);
  return text;
}
int main(int argc, char* argv[]) {
  if (argc != 4) return 3;
  if (slurp(argv[1]) != "in" || slurp(argv[2]) != "out" || slurp(argv[3]) != "ans") return 3;
  if (std::ofstream(argv[2], std::ios::app).is_open()) return 3;
  if (std::ifstream("main.py").is_open() || std::ifstream("../box/main.py").is_open()) return 3;
  if (std::ofstream("scratch").is_open()) return 3;
  std::fputs("checked without testlib", stderr);
  return 0;
}
)");
  const Report report = bench.runner.judge(task);
  CHECK(report.results.at(0).verdict == Verdict::Accepted);
  CHECK(report.results.at(0).message == "checked without testlib");
}

TEST_CASE("a program cannot rewrite the cached input it reads as standard input") {
  Bench bench("runner-stdin");
  // Reopening its standard input through /proc for writing reaches the very
  // file the judge opened, which belongs to the judge's own uid when the
  // judge runs without root (as in Docker). Rewriting the input to 4 would
  // make the checker read 4, for which "2 2" is a right split, and every
  // later run against that input would read 4 too.
  Task task = bench.task("py3", R"(import os
try:
    fd = os.open('/proc/self/fd/0', os.O_WRONLY | os.O_TRUNC)
    os.write(fd, b'4\n')
except OSError:
    pass
print(2, 2)
)",
                         {{"10\n", "10\n"}});
  task.checker = checker(1, kSplitChecker);
  const Report report = bench.runner.judge(task);
  CHECK(report.results.at(0).verdict == Verdict::WrongAnswer);

  std::ostringstream cached;
  cached << std::ifstream(fs::path(bench.config.cache_dir) / task.testcases[0].input_sha256).rdbuf();
  CHECK(cached.str() == "10\n");
}

TEST_CASE("a checker's content hash is only trusted when it is one") {
  Bench bench("runner-checker-hash");
  Task task = bench.task("py3", "print(1, 1)", {{"2\n", "2\n"}});
  task.checker = judge::CheckerSource{.sha256 = "../../etc/passwd", .source = kSplitChecker};
  CHECK_THROWS_AS(bench.runner.judge(task), judge::ApiError);
}

TEST_CASE("the runner announces each testcase as it finishes") {
  Bench bench("runner-progress");
  std::vector<std::pair<int, Verdict>> seen;
  const Report report = bench.runner.judge(bench.task("py3", "print(3)", kSums),
                                           [&](const judge::Testcase& testcase, const judge::TestResult& result) {
                                             CHECK(result.testcase_id == testcase.id);
                                             seen.emplace_back(testcase.ordinal, result.verdict);
                                           });
  CHECK(seen == std::vector<std::pair<int, Verdict>>{{0, Verdict::Accepted}, {1, Verdict::WrongAnswer}});
  CHECK(report.results.size() == 2);

  // Nothing ran, nothing to announce.
  seen.clear();
  bench.runner.judge(
      bench.task("c", "int main(void) { return undefined_name; }", kSums),
      [&](const judge::Testcase&, const judge::TestResult&) { seen.emplace_back(0, Verdict::Accepted); });
  CHECK(seen.empty());
}
