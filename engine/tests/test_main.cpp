#include "test_harness.hpp"

#include <iostream>

int main() {
    const auto& tests = editgo::test::registry();
    int failed = 0;

    std::cout << "[EditGo C++20 Engine] Running " << tests.size() << " tests...\n";
    for (const auto& tc : tests) {
        try {
            tc.fn();
            std::cout << "  [PASS] " << tc.name << "\n";
        } catch (const std::exception& ex) {
            ++failed;
            std::cerr << "  [FAIL] " << tc.name << ": " << ex.what() << "\n";
        }
    }

    if (failed > 0) {
        std::cerr << failed << " of " << tests.size() << " tests failed.\n";
        return 1;
    }
    std::cout << "All " << tests.size() << " tests passed.\n";
    return 0;
}
