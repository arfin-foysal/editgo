Pod::Spec.new do |s|
  s.name             = 'EditGoMobile'
  s.version          = '0.1.0'
  s.summary          = 'EditGo Phase 0 C++20 Core, Obj-C++ Bridge, Metal & AVFoundation PoC'
  s.homepage         = 'https://editgo.app'
  s.license          = { :type => 'Proprietary' }
  s.author           = 'EditGo'
  s.platform         = :ios, '15.0'
  s.source           = { :path => '.' }

  s.source_files = [
    '../../../engine/core/src/**/*.cpp',
    '../../../engine/serialization/src/**/*.cpp',
    '../../../engine/dsl/src/**/*.cpp',
    '../../../engine/bindings/c_api/*.{h,cpp}',
    '../../../engine/bindings/objc/*.{h,mm}',
    '../../../engine/bindings/jsi/*.{hpp,cpp}',
    'Render/**/*.{swift,metal}',
    'Export/**/*.swift'
  ]

  s.public_header_files = [
    '../../../engine/bindings/c_api/editgo_c_api.h',
    '../../../engine/bindings/objc/EditGoEngineBridge.h'
  ]

  s.pod_target_xcconfig = {
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'CLANG_CXX_LIBRARY' => 'libc++',
    'HEADER_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/../../../engine/core/include" "$(PODS_TARGET_SRCROOT)/../../../engine/serialization/include" "$(PODS_TARGET_SRCROOT)/../../../engine/dsl/include" "$(PODS_TARGET_SRCROOT)/../../../engine/bindings/c_api"'
  }

  s.frameworks = 'Metal', 'MetalKit', 'AVFoundation', 'CoreMedia', 'CoreVideo', 'UIKit'
end

