#pragma once

#include <cmath>
#include <functional>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <vector>

namespace editgo::test {

template <typename T>
inline void streamValue(std::ostringstream& oss, const T& val) {
    if constexpr (std::is_enum_v<T>) {
        oss << static_cast<std::underlying_type_t<T>>(val);
    } else {
        oss << val;
    }
}

struct TestCase {
    std::string name;
    std::function<void()> fn;
};

inline std::vector<TestCase>& registry() {
    static std::vector<TestCase> cases;
    return cases;
}

inline int registerTest(const std::string& name, std::function<void()> fn) {
    registry().push_back(TestCase{name, std::move(fn)});
    return 0;
}

#define EDITGO_CONCAT_INNER(a, b) a##b
#define EDITGO_CONCAT(a, b) EDITGO_CONCAT_INNER(a, b)

#define EDITGO_TEST(name) \
    static void EDITGO_CONCAT(editgo_test_fn_, __LINE__)(); \
    static int EDITGO_CONCAT(editgo_test_reg_, __LINE__) = \
        ::editgo::test::registerTest(name, EDITGO_CONCAT(editgo_test_fn_, __LINE__)); \
    static void EDITGO_CONCAT(editgo_test_fn_, __LINE__)()

#define EXPECT_TRUE(cond) \
    do { \
        if (!(cond)) { \
            std::ostringstream oss; \
            oss << __FILE__ << ":" << __LINE__ << " EXPECT_TRUE failed: " #cond; \
            throw std::runtime_error(oss.str()); \
        } \
    } while (false)

#define EXPECT_FALSE(cond) EXPECT_TRUE(!(cond))

#define EXPECT_EQ(a, b) \
    do { \
        const auto& _va = (a); \
        const auto& _vb = (b); \
        if (!(_va == _vb)) { \
            std::ostringstream oss; \
            oss << __FILE__ << ":" << __LINE__ << " EXPECT_EQ failed ("; \
            ::editgo::test::streamValue(oss, _va); \
            oss << " != "; \
            ::editgo::test::streamValue(oss, _vb); \
            oss << ")"; \
            throw std::runtime_error(oss.str()); \
        } \
    } while (false)

#define EXPECT_NEAR(a, b, eps) \
    do { \
        const double _da = static_cast<double>(a); \
        const double _db = static_cast<double>(b); \
        if (std::abs(_da - _db) > (eps)) { \
            std::ostringstream oss; \
            oss << __FILE__ << ":" << __LINE__ << " EXPECT_NEAR failed (" << _da << " vs " << _db << ")"; \
            throw std::runtime_error(oss.str()); \
        } \
    } while (false)

}  // namespace editgo::test
