// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "MayorlySmall",
    platforms: [.macOS(.v14)],
    products: [.library(name: "MayorlySmall", targets: ["MayorlySmall"])],
    targets: [
        .target(name: "MayorlySmall", path: "Shared", exclude: ["SmallClient.swift", "SmallStore.swift", "SmallViews.swift"], sources: ["SmallModel.swift"]),
        .testTarget(name: "MayorlySmallTests", dependencies: ["MayorlySmall"], path: "Tests")
    ]
)
