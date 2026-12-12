// swift-tools-version: 5.9
import PackageDescription

// Gauntlet's own iPhone plugins. Capacitor adds this package to the app (ios/App/CapApp-SPM) on
// `cap sync`, because apps/web depends on @gauntlet/ios-native.
let package = Package(
    name: "GauntletIosNative",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "GauntletIosNative",
            targets: ["GauntletIosNative"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0"),
        .package(url: "https://github.com/google/GoogleSignIn-iOS.git", from: "8.0.0")
    ],
    targets: [
        .target(
            name: "GauntletIosNative",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "GoogleSignIn", package: "GoogleSignIn-iOS")
            ],
            path: "ios/Sources/GauntletIosNative",
            linkerSettings: [
                .linkedFramework("AuthenticationServices")
            ])
    ]
)
