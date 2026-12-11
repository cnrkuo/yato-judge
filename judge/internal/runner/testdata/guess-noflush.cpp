#include <iostream>

// The same search, but stdout is a pipe and nothing flushes it: reading a
// char no longer flushes cout (cin is untied), so the program and the
// interactor wait for each other until the program's wall limit.
int main() {
  std::ios::sync_with_stdio(false);
  std::cin.tie(nullptr);
  int low = 1, high = 1000000;
  while (low <= high) {
    const int mid = (low + high) / 2;
    std::cout << "? " << mid << '\n';
    char answer = '?';
    std::cin >> answer;
    if (answer == '=') {
      std::cout << "! " << mid << '\n';
      return 0;
    }
    if (answer == '>') {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return 1;
}
