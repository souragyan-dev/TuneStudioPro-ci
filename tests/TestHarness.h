#pragma once

#include <cmath>
#include <cstdio>
#include <string>
#include <utility>
#include <vector>

namespace tunetest
{
struct TestCase
{
    std::string name;
    void (*fn)();
};

inline std::vector<TestCase>& registry()
{
    static std::vector<TestCase> tests;
    return tests;
}

inline int& failureCount()
{
    static int failures = 0;
    return failures;
}

struct Registrar
{
    Registrar (std::string name, void (*fn)())
    {
        registry().push_back (TestCase { std::move (name), fn });
    }
};
} // namespace tunetest

#define TEST(name)                                                         \
    static void tune_test_##name();                                        \
    static ::tunetest::Registrar tune_registrar_##name (#name, tune_test_##name); \
    static void tune_test_##name()

#define CHECK(cond)                                                        \
    do                                                                     \
    {                                                                      \
        if (! (cond))                                                      \
        {                                                                  \
            std::printf ("  FAIL %s:%d  %s\n", __FILE__, __LINE__, #cond); \
            ++::tunetest::failureCount();                                  \
        }                                                                  \
    } while (false)

#define CHECK_NEAR(actual, expected, tolerance)                                        \
    do                                                                                 \
    {                                                                                  \
        const double a_ = static_cast<double> (actual);                                \
        const double e_ = static_cast<double> (expected);                              \
        if (! (std::fabs (a_ - e_) <= (tolerance)))                                    \
        {                                                                              \
            std::printf ("  FAIL %s:%d  %s = %.9f, expected %.9f\n", __FILE__,         \
                         __LINE__, #actual, a_, e_);                                   \
            ++::tunetest::failureCount();                                              \
        }                                                                              \
    } while (false)
