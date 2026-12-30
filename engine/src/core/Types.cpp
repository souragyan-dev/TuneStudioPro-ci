#include "tune/core/Types.h"

#include <cmath>
#include <random>
#include <sstream>

namespace tune
{
std::string generateId()
{
    static thread_local std::mt19937_64 rng { std::random_device{}() };
    const auto hi = static_cast<std::uint64_t> (rng());
    const auto lo = static_cast<std::uint64_t> (rng());

    static constexpr const char* digits = "0123456789abcdef";
    std::string out (32, '0');
    int i = 0;
    for (int shift = 60; shift >= 0; shift -= 4)
    {
        out[(size_t) i++] = digits[(hi >> shift) & 0xF];
    }
    for (int shift = 60; shift >= 0; shift -= 4)
    {
        out[(size_t) i++] = digits[(lo >> shift) & 0xF];
    }
    return out;
}
} // namespace tune
