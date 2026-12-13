CXX ?= g++
AR ?= ar
CXXFLAGS ?= -std=c++20 -O2 -Wall -Wextra -Wpedantic -Werror=return-type
DEPFLAGS := -MMD -MP
INCLUDES := -Icore/include -Iserialization/include -Idsl/include -Ibindings/c_api
BUILD_DIR := build

CORE_SRCS := \
	core/src/timeline.cpp \
	core/src/evaluator.cpp \
	core/src/vfr_clock.cpp \
	core/src/history.cpp \
	serialization/src/json_value.cpp \
	serialization/src/timeline_json.cpp \
	dsl/src/dsl_executor.cpp \
	bindings/c_api/editgo_c_api.cpp

TEST_SRCS := \
	tests/test_main.cpp \
	tests/test_core.cpp \
	tests/test_serialization.cpp \
	tests/test_dsl.cpp

CORE_OBJS := $(patsubst %.cpp,$(BUILD_DIR)/%.o,$(CORE_SRCS))
TEST_OBJS := $(patsubst %.cpp,$(BUILD_DIR)/%.o,$(TEST_SRCS))
DEPS := $(CORE_OBJS:.o=.d) $(TEST_OBJS:.o=.d)

LIB := $(BUILD_DIR)/libeditgo_core.a
TEST_BIN := $(BUILD_DIR)/editgo_tests

.PHONY: all test clean

all: $(LIB)

$(LIB): $(CORE_OBJS)
	@mkdir -p $(dir $@)
	$(AR) rcs $@ $^

$(TEST_BIN): $(TEST_OBJS) $(LIB)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) $^ -o $@

$(BUILD_DIR)/%.o: %.cpp
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) $(DEPFLAGS) $(INCLUDES) -c $< -o $@

-include $(DEPS)

test: $(TEST_BIN)
	./$(TEST_BIN)

clean:
	rm -rf $(BUILD_DIR)
