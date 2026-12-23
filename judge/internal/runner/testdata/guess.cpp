#include "testlib.h"
#include <iostream>
#include <string>

// The interactive guessing game: the program asks `? x` and is told `<`, `>`
// or `=`, and answers with `! x`. Twenty questions cover 1..1,000,000.
int main(int argc, char* argv[]) {
  registerInteraction(argc, argv);
  const int n = inf.readInt(1, 1000000, "n");
  for (int questions = 0;; ++questions) {
    const std::string kind = ouf.readWord();
    if (kind == "!") {
      const int answer = ouf.readInt(1, 1000000, "answer");
      if (answer == n) quitf(_ok, "found %d in %d questions", n, questions);
      quitf(_wa, "%d is not the number", answer);
    }
    if (kind != "?") quitf(_pe, "unexpected token %s", kind.c_str());
    if (questions == 20) quitf(_wa, "too many questions");
    const int guess = ouf.readInt(1, 1000000, "guess");
    if (guess == n) {
      std::cout << "=" << std::endl;
    } else if (guess < n) {
      std::cout << ">" << std::endl;
    } else {
      std::cout << "<" << std::endl;
    }
  }
}
