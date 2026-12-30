#include <cstdio>

#include "TestHarness.h"

int main()
{
    auto& tests = tunetest::registry();
    int failedTests = 0;

    for (const auto& test : tests)
    {
        const int before = tunetest::failureCount();
        test.fn();
        const bool passed = tunetest::failureCount() == before;
        std::printf ("%s %s\n", passed ? "[ ok ]" : "[FAIL]", test.name.c_str());
        if (! passed)
        {
            ++failedTests;
        }
    }

    std::printf ("\n%d tests, %d failed\n", static_cast<int> (tests.size()), failedTests);
    return failedTests == 0 ? 0 : 1;
}
