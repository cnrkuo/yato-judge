#include <iostream>

// A correct solution: binary-search 1..1,000,000, flushing every question.
int main() {
  int low = 1, high = 1000000;
  while (low <= high) {
    const int mid = (low + high) / 2;
    std::cout << "? " << mid << std::endl;
    char answer = '?';
    std::cin >> answer;
    if (answer == '=') {
      std::cout << "! " << mid << std::endl;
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
